export { };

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

let mediaRecorder: MediaRecorder | null = null;
let recordedChunks: Blob[] = [];
let captureCanvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let videoElement: HTMLVideoElement | null = null;
let drawIntervalId: number | null = null;
let isRecording = false;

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
        log('Will start recording, streamId length:', message.streamId.length, 'duration:', message.duration);
        startRecording(message.streamId, message.duration);
        sendResponse({ status: 'ok' });
        return true;
    }
});

async function startRecording(streamId: string, durationMs: number) {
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
                    minFrameRate: 60,
                    maxFrameRate: 60,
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
            return;
        }

        log('Step 4: Creating canvas stream at 60fps...');
        const canvasStream = captureCanvas.captureStream(60);

        const audioTracks = rawStream.getAudioTracks();
        if (audioTracks.length > 0) {
            canvasStream.addTrack(audioTracks[0]);
            log('Step 5: Audio track added');
        } else {
            log('Step 5: No audio tracks available');
        }

        log('Step 6: Creating MediaRecorder...');
        const options = { mimeType: 'video/webm; codecs=vp8,opus' };
        mediaRecorder = new MediaRecorder(canvasStream, options);

        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                recordedChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = () => {
            log('MediaRecorder stopped. Chunks:', recordedChunks.length);
            isRecording = false;
            saveBlob();
            cleanup(rawStream);
            notifyFinished();
        };

        mediaRecorder.onerror = (event: any) => {
            logError('MediaRecorder error:', event.error?.message || event);
            isRecording = false;
            cleanup(rawStream);
            notifyFinished();
        };

        isRecording = true;
        mediaRecorder.start(1000);
        log('Step 7: MediaRecorder STARTED. Will auto-stop in', durationMs + 500, 'ms');

        setTimeout(() => {
            log('Auto-stop timer fired. isRecording:', isRecording, 'state:', mediaRecorder?.state);
            if (isRecording && mediaRecorder && mediaRecorder.state !== 'inactive') {
                mediaRecorder.stop();
                log('MediaRecorder.stop() called');
            }
        }, durationMs + 500);

    } catch (err: any) {
        logError('startRecording FAILED:', err.message, err.stack);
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

        // Wait for metadata to load so we know the ACTUAl width/height of the tabCapture stream
        videoElement.onloadedmetadata = () => {
            log('Internal video element playing. Stream Res:', videoElement!.videoWidth, 'x', videoElement!.videoHeight);

            captureCanvas = document.getElementById('render-canvas') as HTMLCanvasElement;
            if (!captureCanvas) {
                logError('render-canvas element NOT FOUND in DOM!');
                return resolve();
            }
            ctx = captureCanvas.getContext('2d', { alpha: false });

            // Using the actual stream resolution, compute exactly how many pixels the cropped region is
            if (cropRectRatios && cropRectRatios.widthRatio && cropRectRatios.heightRatio) {
                const streamW = videoElement!.videoWidth;
                const streamH = videoElement!.videoHeight;

                // If stream resolution matches crop completely, just use that.
                // Otherwise calculate cropped dimension precisely:
                const croppedWidth = streamW * cropRectRatios.widthRatio;
                const croppedHeight = streamH * cropRectRatios.heightRatio;

                // To maintain crispness, set output canvas size exactly to cropped shape
                captureCanvas.width = Math.round(croppedWidth) || 1920;
                captureCanvas.height = Math.round(croppedHeight) || 1080;
            } else {
                // Fallback
                captureCanvas.width = 1920;
                captureCanvas.height = 1080;
            }

            log('Canvas output size set to:', captureCanvas.width, 'x', captureCanvas.height);

            drawIntervalId = window.setInterval(drawFrame, 16); // ~60fps
            log('Draw loop started with setInterval(16ms)');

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
    const blob = new Blob(recordedChunks, { type: 'video/webm' });
    log('Saving blob, size:', blob.size);

    if (blob.size === 0) {
        logError('Blob is empty! Nothing to download.');
        recordedChunks = [];
        return;
    }

    const url = URL.createObjectURL(blob);
    const filename = `yt-clip-${Date.now()}.webm`;

    log('Telling background script to download:', filename);
    chrome.runtime.sendMessage({
        action: 'downloadBlob',
        url: url,
        filename: filename
    }, () => {
        if (chrome.runtime.lastError) { /* ignore */ }
    });

    recordedChunks = [];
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
