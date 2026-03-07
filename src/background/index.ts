export { };

const TAG = '[BG]';
let isRecording = false;
let captureTabId: number | null = null;
let cropRectInfo: any = null;

console.log(TAG, 'Service worker loaded');

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'log') {
        console.log(message.tag, message.message);
        return;
    }

    if (message.action === 'youtubePlayerSeekAndPause' && sender.tab?.id) {
        const startSeconds = message.startSeconds;
        const targetTabId = sender.tab.id;
        console.log(TAG, `[TRACE] Initiating youtubePlayerSeekAndPause for tab ${targetTabId} at ${startSeconds}s`);
        
        chrome.scripting.executeScript({
            target: { tabId: targetTabId },
            world: "MAIN",
            func: (time: number) => {
                console.log('[MAIN WORLD] Seek start:', time);
                try {
                    const player = document.getElementById('movie_player') as any;
                    if (player && typeof player.seekTo === 'function') {
                        player.seekTo(time, true);
                        player.pauseVideo();
                        console.log('[MAIN WORLD] Seek & Pause successful via Player API');
                    } else {
                        const v = document.querySelector('video');
                        if (v) { v.currentTime = time; v.pause(); console.log('[MAIN WORLD] Seek & Pause successful via Video Element'); }
                    }
                } catch (e: any) {
                    console.error('[MAIN WORLD] Seek Error:', e.message);
                }
            },
            args: [startSeconds]
        }).then(() => {
            console.log(TAG, `[TRACE] executeScript(Seek) PROMISE RESOLVED for tab ${targetTabId}`);
        }).catch(err => {
            console.error(TAG, `[TRACE] executeScript(Seek) FAILED for tab ${targetTabId}. Error:`, err);
        });
        return;
    }

    if (message.action === 'downloadBlob') {
        console.log(TAG, 'Received download request for url:', message.url);

        chrome.downloads.download({
            url: message.url,
            filename: message.filename,
            saveAs: false
        }, (downloadId) => {
            if (chrome.runtime.lastError) {
                console.error(TAG, 'Download error:', chrome.runtime.lastError.message);
            } else {
                console.log(TAG, 'Download started successfully, ID:', downloadId);
            }
        });
        return;
    }

    if (message.action === 'startCapture') {
        if (isRecording) {
            console.warn(TAG, 'Already recording, ignoring');
            sendResponse({ status: 'error', message: 'Already recording' });
            return true;
        }

        const startSeconds = message.startSeconds;
        const endSeconds = message.endSeconds;
        const startFrame = message.startFrame;
        const endFrame = message.endFrame;
        const clipFps = message.fps;
        const force30fps = !!message.force30fps;

        // Prefer frame-based duration when available, fall back to seconds
        let durationMs: number;
        let targetFrameCount: number | null = null;
        if (startFrame != null && endFrame != null && clipFps && clipFps > 0) {
            targetFrameCount = endFrame - startFrame;
            durationMs = (targetFrameCount / clipFps) * 1000;
            console.log(TAG, `Capture requested: F${startFrame} -> F${endFrame} (${targetFrameCount} frames @ ${clipFps}fps = ${durationMs}ms)`);
        } else {
            durationMs = (endSeconds - startSeconds) * 1000;
            console.log(TAG, `Capture requested: ${startSeconds}s -> ${endSeconds}s (${durationMs}ms)`);
        }

        chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
            if (!tabs || tabs.length === 0 || !tabs[0].url) {
                sendResponse({ status: 'error', message: 'No active tab' });
                return;
            }

            const targetTab = tabs[0];
            captureTabId = targetTab.id!;

            try {
                // 1. Tell content script to seek and return video layout percentages
                console.log(TAG, 'Telling content script to prepare and getting coordinates');

                chrome.tabs.sendMessage(captureTabId, {
                    action: 'prepareCapture',
                    startSeconds: startSeconds
                }, async (response) => {
                    if (chrome.runtime.lastError) {
                        console.warn(TAG, 'prepareCapture warning:', chrome.runtime.lastError.message);
                        sendResponse({ status: 'error', message: chrome.runtime.lastError.message });
                        return;
                    }

                    if (!response || !response.rect) {
                        console.error(TAG, 'No crop rect received from content script');
                        sendResponse({ status: 'error', message: 'Could not find video coordinates' });
                        return;
                    }

                    cropRectInfo = response.rect;
                    console.log(TAG, 'Got Crop Ratios:', cropRectInfo);

                    console.log(TAG, 'Requesting tabCapture stream ID for tabId:', captureTabId);
                    chrome.tabCapture.getMediaStreamId(
                        { targetTabId: captureTabId! },
                        async (streamId) => {
                            if (chrome.runtime.lastError || !streamId) {
                                console.error(TAG, 'tabCapture failed:', chrome.runtime.lastError?.message);
                                sendResponse({ status: 'error', message: chrome.runtime.lastError?.message || 'tabCapture failed' });
                                restoreUI();
                                return;
                            }
                            console.log(TAG, 'Got stream ID:', streamId.substring(0, 20) + '...');

                            console.log(TAG, 'Setting up offscreen document...');
                            await setupOffscreenDocument('src/offscreen/index.html');
                            console.log(TAG, 'Offscreen document ready');

                            await delay(300); // Give offscreen a moment to fully initialize

                            console.log(TAG, 'Sending cropRectInfo to offscreen');
                            chrome.runtime.sendMessage({
                                action: 'setCropRect',
                                rect: cropRectInfo
                            }, () => {
                                if (chrome.runtime.lastError) { /* ignore */ }
                            });

                            await delay(100);

                            isRecording = true;
                            console.log(TAG, 'Sending startOffscreenRecording, duration:', durationMs);

                            // Await the recording ready signal from offscreen
                            chrome.runtime.sendMessage({
                                action: 'startOffscreenRecording',
                                streamId: streamId,
                                duration: durationMs,
                                targetFrameCount: targetFrameCount,
                                force30fps: force30fps,
                                scale: response.scale || 1.0,
                                videoBitrate: response.videoBitrate || 30000000,
                                latencyMode: response.latencyMode || 'realtime',
                                hwAccel: response.hwAccel || 'prefer-hardware',
                            }, (recordResponse: any) => {
                                if (chrome.runtime.lastError) {
                                    console.error(TAG, 'startOffscreenRecording error:', chrome.runtime.lastError.message);
                                } else if (recordResponse && recordResponse.status === 'ok') {
                                    console.log(TAG, 'Offscreen recording started, triggering playback');
                                    playYouTubeVideo(captureTabId!);
                                }
                            });

                            sendResponse({ status: 'success' });
                        }
                    );
                });
            } catch (err: any) {
                console.error(TAG, 'Exception in capture flow:', err);
                sendResponse({ status: 'error', message: err.message });
                restoreUI();
            }
        });

        return true;
    }

    if (message.action === 'openPopup') {
        chrome.action.openPopup();
        return;
    }

    if (message.action === 'recordingFinished') {
        console.log(TAG, 'Recording finished, restoring original UI');
        isRecording = false;
        restoreUI();
    }
});

function restoreUI() {
    if (captureTabId !== null) {
        chrome.tabs.sendMessage(captureTabId, { action: 'restoreCapture' }, () => {
            if (chrome.runtime.lastError) { /* ignore */ }
        });
        captureTabId = null;
    }
}

function delay(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function playYouTubeVideo(tabId: number) {
    console.log(TAG, `[TRACE] Initiating playYouTubeVideo for tab ${tabId}`);
    chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: () => {
            console.log('[MAIN WORLD] Play start');
            try {
                const player = document.getElementById('movie_player') as any;
                if (player && typeof player.playVideo === 'function') {
                    player.playVideo();
                    console.log('[MAIN WORLD] Play successful via Player API');
                } else {
                    const v = document.querySelector('video');
                    if (v) { v.play(); console.log('[MAIN WORLD] Play successful via Video Element'); }
                }
            } catch (e: any) {
                console.error('[MAIN WORLD] Play Error:', e.message);
            }
        }
    }).then(() => {
        console.log(TAG, `[TRACE] executeScript(Play) PROMISE RESOLVED for tab ${tabId}`);
    }).catch(err => {
        console.error(TAG, `[TRACE] executeScript(Play) FAILED for tab ${tabId}. Error:`, err);
    });
}

async function setupOffscreenDocument(path: string) {
    const offscreenUrl = chrome.runtime.getURL(path);
    const existingContexts = await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
        documentUrls: [offscreenUrl]
    });

    if (existingContexts.length > 0) return;

    await chrome.offscreen.createDocument({
        url: path,
        reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.DISPLAY_MEDIA],
        justification: 'Recording tab capturing via MediaStream API requires DOM.'
    });
}
