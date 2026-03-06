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
let drawCount = 0;
let lastLogTime = 0;
let currentScale = 1.0;
let currentVideoBitrate = 30000000;
let currentLatencyMode: any = 'realtime';
let currentHwAccel: any = 'prefer-hardware';

// Will store relative ratios from Content Script
let cropRectRatios: any = null;
let cachedTargetWidth = 1920;
let cachedTargetHeight = 1080;

log('Offscreen document loaded');

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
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

        // CRUCIAL: We enforce EXACT physical pixel matching. 
        // If we hardcode minWidth/maxWidth to e.g. 1920, but the tab is 1300x400 (3.25 ratio),
        // tabCapture will forcefully inject thick black boxes (letterboxing/pillarboxing) around the video inside the stream to fake it to 1920x1080 (1.77 ratio).
        // By matching the tab physical aspect ratio identically, we get zero letterboxing added by tabCapture!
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
                    // By passing the EXACT dimensions of the inner space (or up to standard 1080p width at same aspect ratio), 
                    // tabCapture yields pure unpadded video, making our percentage ratio coordinate math 100% accurate.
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
            // Windows specific: 'quality' latency mode is often more stable for AVC encoders.
            // Also, we must handle frame rate explicitly.
            mediaVideoSource = new MediaStreamVideoTrackSource(videoTracks[0], {
                codec: 'avc',
                bitrate: currentVideoBitrate,
                latencyMode: 'quality', // Force quality mode for better stability on Windows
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

            // WebCodecs AAC encoder limits sample rate to 48kHz, but Chrome tabCapture may yield 96kHz.
            // mediabunny infers sampleRate directly from the AudioData chunks, so we must natively resample it 
            // via WebAudio API before feeding it to MediaStreamAudioTrackSource.
            audioResampleCtx = new AudioContext({ sampleRate: 48000 });
            const mediaStreamSource = audioResampleCtx.createMediaStreamSource(new MediaStream([audioTracks[0]]));
            const mediaStreamDest = audioResampleCtx.createMediaStreamDestination();
            mediaStreamSource.connect(mediaStreamDest);
            const resampledTrack = mediaStreamDest.stream.getAudioTracks()[0];

            mediaAudioSource = new MediaStreamAudioTrackSource(resampledTrack, {
                codec: 'aac',
                bitrate: 192_000
            });
            mediaOutput.addAudioTrack(mediaAudioSource);

            // Catch and log source-level errors that might cause an empty 153B mp4
            mediaAudioSource.errorPromise.catch(e => logError('AudioSource Error:', e?.message || e));
        } else {
            log('No audio tracks available');
        }

        log('Step 6: Starting mediabunny Output...');
        isRecording = true;
        await mediaOutput.start();
        log('MediaOutput STARTED. Will auto-stop in', durationMs, 'ms');

        // Notify background script that recording ACTUALLY started, so it can start video playback
        if (sendResponse) sendResponse({ status: 'ok' });

        // Duration is already precisely computed from frame counts (if available) by the background script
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
    log('Stopping recording process...');
    
    // 1. Stop the drawing loop first
    isRecording = false;

    try {
        // 2. Close media sources to stop feeding data
        log('Closing media sources...');
        mediaVideoSource?.close();
        mediaAudioSource?.close();

        // Give a small buffer for the encoder to process remaining chunks
        await new Promise(r => setTimeout(r, 100));

        if (audioResampleCtx) {
            await audioResampleCtx.close();
            audioResampleCtx = null;
        }

        // 3. Finalize the MP4 container
        log('Finalizing MP4 output...');
        if (mediaOutput) {
            await mediaOutput.finalize();
            log('MP4 Finalized successfully');
            saveBlob();
        } else {
            logError('MediaOutput was null during finalization');
        }

    } catch (e: any) {
        logError('Error during stop/finalize:', e?.message || e);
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
        
        // CRUCIAL: Append to DOM to prevent Chrome from suspending video decode in offscreen
        videoElement.style.position = 'absolute';
        videoElement.style.top = '0';
        videoElement.style.left = '0';
        videoElement.style.width = '1px';
        videoElement.style.height = '1px';
        videoElement.style.opacity = '0.01';
        videoElement.style.pointerEvents = 'none';
        document.body.appendChild(videoElement);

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

                captureCanvas.width = Math.max(16, (Math.round(croppedWidth) || 1920) >> 4 << 4);
                captureCanvas.height = Math.max(16, (Math.round(croppedHeight) || 1080) >> 4 << 4);
            } else {
                captureCanvas.width = (1920 * scale) >> 4 << 4;
                captureCanvas.height = (1080 * scale) >> 4 << 4;
            }

            log('Canvas output size set to:', captureCanvas.width, 'x', captureCanvas.height);

            // Use setInterval instead of RAF/RVFC for offscreen recording.
            // RAF is often throttled or suspended in offscreen/background tabs on Windows.
            const frameTime = Math.floor(1000 / recordFps);
            drawIntervalId = window.setInterval(drawFrame, frameTime);
            log(`Draw loop started with setInterval(${frameTime}ms) for ${recordFps}fps`);

            resolve();
        };

        videoElement.play();
    });
}

function drawFrame() {
    if (!videoElement || !ctx || !captureCanvas) return;

    if (videoElement.readyState >= videoElement.HAVE_CURRENT_DATA) {
        const streamW = videoElement.videoWidth;
        const streamH = videoElement.videoHeight;

        if (streamW === 0 || streamH === 0) return;

        // Debug logging (approx every 1s)
        drawCount++;
        const now = Date.now();
        if (now - lastLogTime > 1000) {
            log(`[DEBUG] drawFrame active. Count: ${drawCount}, Stream: ${streamW}x${streamH}, Canvas: ${captureCanvas.width}x${captureCanvas.height}, isRecording: ${isRecording}`);
            lastLogTime = now;
        }

        // If we have crop coordinates from the content script:
        if (cropRectRatios) {
            // Apply percentage ratios to actual tabCapture stream dimensions
            const sx = streamW * cropRectRatios.leftRatio;
            const sy = streamH * cropRectRatios.topRatio;
            const sw = streamW * cropRectRatios.widthRatio;
            const sh = streamH * cropRectRatios.heightRatio;

            // Draw just that cropped region (sx, sy, sw, sh) scaled onto our perfectly-sized canvas container
            ctx.drawImage(
                videoElement,
                sx, sy, sw, sh,
                0, 0, captureCanvas.width, captureCanvas.height
            );
        } else {
            // Fallback: draw whole screen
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
    if (videoElement) {
        videoElement.pause();
        videoElement.srcObject = null;
    }
    if (rawStream) {
        rawStream.getTracks().forEach(t => t.stop());
    }
}
