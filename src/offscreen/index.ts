export { };
import { Output, Mp4OutputFormat, BufferTarget, MediaStreamVideoTrackSource, MediaStreamAudioTrackSource } from 'mediabunny';

const TAG = '[OFFSCREEN]';

function log(...args: any[]) {
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    console.log(TAG, ...args);
    chrome.runtime.sendMessage({ action: 'log', tag: TAG, message: msg }, () => {
        if (chrome.runtime.lastError) { /* ignore */ }
    });
}

function logError(...args: any[]) {
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    console.error(TAG, ...args);
    chrome.runtime.sendMessage({ action: 'log', tag: TAG, message: 'ERROR: ' + msg }, () => {
        if (chrome.runtime.lastError) { /* ignore */ }
    });
}

let mediaOutput: Output<Mp4OutputFormat, BufferTarget> | null = null;
let mediaVideoSource: MediaStreamVideoTrackSource | null = null;
let mediaAudioSource: MediaStreamAudioTrackSource | null = null;
let audioResampleCtx: AudioContext | null = null;
let captureCanvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let videoElement: HTMLVideoElement | null = null;
let drawIntervalId: number | null = null;
let isRecording = false;
let recordFps = 60;
let currentScale = 1.0;
let currentVideoBitrate = 15000000;
let currentLatencyMode: any = 'realtime';
let currentHwAccel: any = 'prefer-hardware';

// Will store relative ratios from Content Script
let cropRectRatios: any = null;
let cachedTargetWidth = 1920;
let cachedTargetHeight = 1080;

log('Offscreen document loaded');

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // Only log and process messages explicitly intended for Offscreen
    const relevantActions = ['startOffscreenRecording', 'setCropRect', 'stopOffscreenRecording'];
    if (!relevantActions.includes(message.action)) {
        // Silently ignore other messages (like startCapture or youtubePlayerSeekAndPause)
        return;
    }
    
    log('Received message:', message.action);

    if (message.action === 'setCropRect') {
        if (message.rect) {
            cropRectRatios = message.rect;
            if (message.rect.targetWidth && message.rect.targetHeight) {
                cachedTargetWidth = message.rect.targetWidth;
                cachedTargetHeight = message.rect.targetHeight;
                log('Set explicit physical pixel targets to prevent letterboxing:', cachedTargetWidth, cachedTargetHeight);
            }
        }
        sendResponse({ status: 'ok' });
        return true;
    }

    if (message.action === 'startOffscreenRecording' && message.streamId) {
        recordFps = message.force30fps ? 30 : 60;
        currentScale = message.scale || 1.0;
        currentVideoBitrate = message.videoBitrate || 30000000;
        currentLatencyMode = message.latencyMode || 'realtime';
        currentHwAccel = message.hwAccel || 'prefer-hardware';
        log('Will start recording, streamId length:', message.streamId.length, 'duration:', message.duration, 'fps:', recordFps, 'scale:', currentScale, 'bitrate:', currentVideoBitrate, 'latency:', currentLatencyMode, 'hwAccel:', currentHwAccel);
        startRecording(message.streamId, message.duration, sendResponse);
        return true;
    }
});

async function startRecording(streamId: string, durationMs: number, sendResponse: any) {
    try {
        log('Step 1: Calling getUserMedia...');

        const constraints = {
            audio: {
                mandatory: {
                    chromeMediaSource: 'tab',
                    chromeMediaSourceId: streamId
                }
            } as any,
            video: {
                mandatory: {
                    chromeMediaSource: 'tab',
                    chromeMediaSourceId: streamId,
                    minFrameRate: recordFps,
                    maxFrameRate: recordFps,
                    minWidth: cachedTargetWidth,
                    maxWidth: cachedTargetWidth,
                    minHeight: cachedTargetHeight,
                    maxHeight: cachedTargetHeight,
                }
            } as any
        };

        const rawStream = await navigator.mediaDevices.getUserMedia(constraints);
        log('Step 2: getUserMedia OK. Video tracks:', rawStream.getVideoTracks().length, 'Audio tracks:', rawStream.getAudioTracks().length);

        log('Step 3: Setting up canvas cropping...');
        await setupCanvasCropping(rawStream);

        if (!captureCanvas) {
            logError('Canvas not initialized!');
            notifyFinished();
            if (sendResponse) sendResponse({ status: 'error' });
            return;
        }

        log(`Step 4: Creating canvas stream at ${recordFps}fps...`);
        const canvasStream = captureCanvas.captureStream(recordFps);

        log('Step 5: Setting up mediabunny Output...');
        mediaOutput = new Output({
            format: new Mp4OutputFormat(),
            target: new BufferTarget(),
        });

        const videoTracks = canvasStream.getVideoTracks();
        if (videoTracks.length > 0) {
            mediaVideoSource = new MediaStreamVideoTrackSource(videoTracks[0], {
                codec: 'avc',
                bitrate: currentVideoBitrate,
                latencyMode: currentLatencyMode,
                hardwareAcceleration: currentHwAccel,
                bitrateMode: 'variable'
            });
            mediaOutput.addVideoTrack(mediaVideoSource);
            mediaVideoSource.errorPromise.catch(e => logError('VideoSource Error:', e?.message || e));
        } else {
            logError('No video tracks available from canvas!');
            notifyFinished();
            if (sendResponse) sendResponse({ status: 'error' });
            return;
        }

        const audioTracks = rawStream.getAudioTracks();
        if (audioTracks.length > 0) {
            log('Step 5: Audio track added. Resampling to 48kHz for AAC encoder...');

            audioResampleCtx = new AudioContext({ 
                sampleRate: 48000,
                latencyHint: 'playback'
            });
            const mediaStreamSource = audioResampleCtx.createMediaStreamSource(new MediaStream([audioTracks[0]]));
            const mediaStreamDest = audioResampleCtx.createMediaStreamDestination();
            mediaStreamSource.connect(mediaStreamDest);
            const resampledTrack = mediaStreamDest.stream.getAudioTracks()[0];

            mediaAudioSource = new MediaStreamAudioTrackSource(resampledTrack, {
                codec: 'aac',
                bitrate: 192_000
            });
            mediaOutput.addAudioTrack(mediaAudioSource);

            mediaAudioSource.errorPromise.catch(e => logError('AudioSource Error:', e?.message || e));
        } else {
            log('No audio tracks available');
        }

        log('Step 6: Warming up video pipeline before starting encoder...');
        // Let the video and canvas pipeline run for a brief moment to stabilize and allocate buffers.
        // Since the YouTube video is currently paused on the start frame, this just draws the same frame,
        // warming up the system without losing synchronization.
        isRecording = true;
        await new Promise(r => setTimeout(r, 500));
        
        log('Starting mediabunny Output...');
        await mediaOutput.start();
        log('MediaOutput STARTED. Will auto-stop in', durationMs, 'ms');

        if (sendResponse) sendResponse({ status: 'ok' });

        // Timer starts exactly when the encoder and video playback start.
        setTimeout(() => {
            log('Auto-stop timer fired. isRecording:', isRecording);
            if (isRecording) {
                stopBunnyRecording(rawStream);
            }
        }, durationMs);

    } catch (err: any) {
        logError('startRecording FAILED:', err.message, err.stack);
        notifyFinished();
        if (sendResponse) sendResponse({ status: 'error', message: err.message });
    }
}

async function stopBunnyRecording(rawStream: MediaStream) {
    if (!isRecording) return;
    isRecording = false;
    log('Stopping mediabunny sources...');

    try {
        mediaVideoSource?.close();
        mediaAudioSource?.close();

        if (audioResampleCtx) {
            await audioResampleCtx.close();
            audioResampleCtx = null;
        }

        log('Finalizing output...');
        await mediaOutput?.finalize();
        log('Finalized output');

        saveBlob();
    } catch (e: any) {
        logError('Error finalizing mediabunny:', e?.message || e);
    } finally {
        cleanup(rawStream);
        notifyFinished();
    }
}

function notifyFinished() {
    log('Sending recordingFinished to background...');
    chrome.runtime.sendMessage({ action: 'recordingFinished' }, () => {
        if (chrome.runtime.lastError) { /* ignore */ }
    });
}

function setupCanvasCropping(rawStream: MediaStream): Promise<void> {
    return new Promise((resolve) => {
        videoElement = document.createElement('video');
        videoElement.muted = true;
        videoElement.srcObject = rawStream;

        videoElement.onloadedmetadata = () => {
            log('Internal video element playing. Stream Res:', videoElement!.videoWidth, 'x', videoElement!.videoHeight);

            captureCanvas = document.getElementById('render-canvas') as HTMLCanvasElement;
            if (!captureCanvas) {
                logError('render-canvas element NOT FOUND in DOM!');
                return resolve();
            }
            ctx = captureCanvas.getContext('2d', { alpha: false });

            const scale = currentScale;

            if (cropRectRatios && cropRectRatios.widthRatio && cropRectRatios.heightRatio) {
                const streamW = videoElement!.videoWidth;
                const streamH = videoElement!.videoHeight;

                const croppedWidth = streamW * cropRectRatios.widthRatio * scale;
                const croppedHeight = streamH * cropRectRatios.heightRatio * scale;

                captureCanvas.width = (Math.round(croppedWidth) || 1920) & ~1;
                captureCanvas.height = (Math.round(croppedHeight) || 1080) & ~1;
            } else {
                captureCanvas.width = (1920 * scale) & ~1;
                captureCanvas.height = (1080 * scale) & ~1;
            }

            log('Canvas output size set to:', captureCanvas.width, 'x', captureCanvas.height);

            const drawInterval = recordFps >= 60 ? 16 : 33;
            drawIntervalId = window.setInterval(drawFrame, drawInterval);
            log(`Draw loop started with setInterval(${drawInterval}ms) for ${recordFps}fps`);

            resolve();
        };

        videoElement.play();
    });
}

function drawFrame() {
    if (!isRecording || !videoElement || !ctx || !captureCanvas) return;

    if (videoElement.readyState >= videoElement.HAVE_CURRENT_DATA) {
        const streamW = videoElement.videoWidth;
        const streamH = videoElement.videoHeight;

        if (streamW === 0 || streamH === 0) return;

        if (cropRectRatios) {
            const sx = streamW * cropRectRatios.leftRatio;
            const sy = streamH * cropRectRatios.topRatio;
            const sw = streamW * cropRectRatios.widthRatio;
            const sh = streamH * cropRectRatios.heightRatio;

            ctx.drawImage(
                videoElement,
                sx, sy, sw, sh,
                0, 0, captureCanvas.width, captureCanvas.height
            );
        } else {
            ctx.drawImage(videoElement, 0, 0, captureCanvas.width, captureCanvas.height);
        }
    }
}

function saveBlob() {
    if (!mediaOutput) return;

    const arrayBuffer = mediaOutput.target.buffer;
    if (!arrayBuffer) {
        logError('Buffer is null! Nothing to download.');
        return;
    }
    const blob = new Blob([arrayBuffer], { type: 'video/mp4' });
    log('Saving blob, size:', blob.size);

    if (blob.size === 0) {
        logError('Blob is empty! Nothing to download.');
        return;
    }

    const url = URL.createObjectURL(blob);
    const filename = `yt-clip-${Date.now()}.mp4`;

    log('Telling background script to download:', filename);
    chrome.runtime.sendMessage({
        action: 'downloadBlob',
        url: url,
        filename: filename
    }, () => {
        if (chrome.runtime.lastError) { /* ignore */ }
    });
}

function cleanup(rawStream: MediaStream) {
    log('Cleaning up');
    if (drawIntervalId !== null) {
        clearInterval(drawIntervalId);
        drawIntervalId = null;
    }
    if (videoElement) {
        videoElement.pause();
        videoElement.srcObject = null;
    }
    if (rawStream) {
        rawStream.getTracks().forEach(t => t.stop());
    }
}
