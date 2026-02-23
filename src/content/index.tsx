import { render } from "preact";
import { useEffect, useState } from "preact/hooks";

function ClipPanel() {
    const [startSeconds, setStartSeconds] = useState<number | null>(null);
    const [endSeconds, setEndSeconds] = useState<number | null>(null);
    const [video, setVideo] = useState<HTMLVideoElement | null>(null);
    const [captureStatus, setCaptureStatus] = useState<string>('');

    useEffect(() => {
        const v = document.querySelector('video') as HTMLVideoElement;
        setVideo(v);
        chrome.storage.local.set({ clipStart: null, clipEnd: null });

        const handleExtMessage = (message: any, _sender: any, sendResponse: any) => {
            if (message.action === 'prepareCapture') {
                const start = message.startSeconds ?? startSeconds;
                const rect = prepareVideoForCapture(start);

                // Show a brief countdown status
                setCaptureStatus('⏳ Recording starts in 2s. Do not move mouse!');
                setTimeout(() => setCaptureStatus('🔴 Recording...'), 2000);

                if (sendResponse) sendResponse({ status: 'ok', rect });
            } else if (message.action === 'restoreCapture') {
                const style = document.getElementById('yt-clip-hide-ui');
                if (style) style.remove();

                setCaptureStatus('✅ Capture complete! Check your downloads.');
                setTimeout(() => setCaptureStatus(''), 5000);
            }
        };

        chrome.runtime.onMessage.addListener(handleExtMessage);
        return () => {
            chrome.runtime.onMessage.removeListener(handleExtMessage);
        };
    }, []);

    const formatTime = (seconds: number | null) => {
        if (seconds === null) return "--:--";
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    };

    const handleSetStart = () => {
        if (video) {
            const t = video.currentTime;
            setStartSeconds(t);
            chrome.storage.local.set({ clipStart: t });
        }
    };

    const handleSetEnd = () => {
        if (video) {
            const t = video.currentTime;
            setEndSeconds(t);
            chrome.storage.local.set({ clipEnd: t });
        }
    };

    const diff = (startSeconds !== null && endSeconds !== null) ? endSeconds - startSeconds : null;
    const isValid = diff !== null && diff > 0 && diff <= 30;

    return (
        <div style={{
            backgroundColor: '#212121', border: '1px solid #3d3d3d', borderRadius: '12px',
            padding: '12px 16px', marginBottom: '16px', marginTop: '8px', color: '#fff',
            fontFamily: '"Roboto", Arial, sans-serif', display: 'flex', flexDirection: 'column', gap: '8px'
        }}>
            <div style={{ fontSize: '1.1rem', fontWeight: 600, color: '#f1f1f1' }}>🎬 Clip this Video (max 30s)</div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#2a2a2a', padding: '6px 12px', borderRadius: '8px' }}>
                    <button onClick={handleSetStart} style={{ background: 'transparent', border: '1px solid #3ea6ff', color: '#3ea6ff', borderRadius: '18px', padding: '6px 14px', cursor: 'pointer', fontWeight: 'bold' }}>Set Start</button>
                    <span style={{ fontSize: '1rem', fontWeight: 500, minWidth: '48px', textAlign: 'center' }}>{formatTime(startSeconds)}</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#2a2a2a', padding: '6px 12px', borderRadius: '8px' }}>
                    <button onClick={handleSetEnd} style={{ background: 'transparent', border: '1px solid #3ea6ff', color: '#3ea6ff', borderRadius: '18px', padding: '6px 14px', cursor: 'pointer', fontWeight: 'bold' }}>Set End</button>
                    <span style={{ fontSize: '1rem', fontWeight: 500, minWidth: '48px', textAlign: 'center' }}>{formatTime(endSeconds)}</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#2a2a2a', padding: '6px 12px', borderRadius: '8px' }}>
                    <span style={{ fontSize: '0.9rem', color: diff === null ? '#aaa' : (diff <= 0 || diff > 30) ? '#ff4a4a' : '#aaa' }}>
                        {diff === null ? '--' : diff <= 0 ? 'Invalid' : diff > 30 ? 'Too long!' : `${diff.toFixed(1)}s`}
                    </span>
                </div>

                <div style={{
                    marginLeft: 'auto',
                    background: isValid ? '#ff0000' : '#444',
                    color: isValid ? '#fff' : '#777',
                    borderRadius: '18px',
                    padding: '8px 18px',
                    fontWeight: 'bold',
                    fontSize: '0.9rem',
                }}>
                    {isValid ? '👆 Click extension icon to capture' : '⏺ Set Start & End first'}
                </div>
            </div>

            {captureStatus ? (
                <div style={{ fontSize: '0.9rem', color: captureStatus.includes('Recording') ? '#ff4a4a' : '#3ea6ff', textAlign: 'right', paddingTop: '4px', fontWeight: 'bold' }}>
                    {captureStatus}
                </div>
            ) : (
                <div style={{ fontSize: '0.85rem', color: '#ffcc00', textAlign: 'right', paddingTop: '2px' }}>
                    ⚠️ マウスを外してYouTubeのUIが消えてから録画アイコンを押してください。録画中はスクロール・画面サイズ変更 厳禁！
                </div>
            )}
        </div>
    );
}

function prepareVideoForCapture(startSeconds: number) {
    const video = document.querySelector('video');
    if (!video) return null;

    // 1. Force play via the YouTube Player API in the MAIN world to avoid 403 / SPA unload errors
    // We send a message to the background script, which uses chrome.scripting.executeScript({ world: "MAIN" }).
    // This securely bypasses YouTube's strict CSP that blocks our inline script tags.
    chrome.runtime.sendMessage({ action: 'youtubePlayerSeekAndPause', startSeconds });

    // Hide UI elements immediately
    if (!document.getElementById('yt-clip-hide-ui')) {
        const style = document.createElement('style');
        style.id = 'yt-clip-hide-ui';
        style.textContent = `
            .ytp-chrome-bottom,
            .ytp-chrome-top,
            .ytp-gradient-bottom,
            .ytp-gradient-top,
            .ytp-pause-overlay-container,
            .ytp-watermark,
            .ytp-ce-element {
                opacity: 0 !important;
                pointer-events: none !important;
                display: none !important;
            }
            ytd-watch-flexy[rounded-player] #ytd-player.ytd-watch-flexy {
                border-radius: 0 !important;
            }
        `;
        document.head.appendChild(style);
    }

    // 2. Fetch the actual dimensions representing exact visible pixels
    // By passing identical width/height to tabCapture video constraints later, 
    // tabCapture will natively respect the aspect ratio instead of padding with black bars!
    const bounds = video.getBoundingClientRect();
    const iw = window.innerWidth;
    const ih = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;

    return {
        leftRatio: bounds.left / iw,
        topRatio: bounds.top / ih,
        widthRatio: bounds.width / iw,
        heightRatio: bounds.height / ih,
        targetWidth: Math.round(iw * dpr),
        targetHeight: Math.round(ih * dpr),
    };
}

function initClipControls() {
    if (document.getElementById('yt-clip-extension-container')) return;

    const targetContainer = document.querySelector('#below');
    const video = document.querySelector('video');

    if (!targetContainer || !video) {
        setTimeout(initClipControls, 1000);
        return;
    }

    const container = document.createElement('div');
    container.id = 'yt-clip-extension-container';
    targetContainer.insertBefore(container, targetContainer.firstChild);

    render(<ClipPanel />, container);
}

// YouTube SPA Navigation handling
let lastUrl = location.href;
new MutationObserver(() => {
    const url = location.href;
    if (url !== lastUrl) {
        lastUrl = url;
        const container = document.getElementById('yt-clip-extension-container');
        if (container) container.remove();
        if (url.includes('/watch')) {
            setTimeout(initClipControls, 1000);
        }
    }
}).observe(document, { subtree: true, childList: true });

if (location.href.includes('/watch')) {
    setTimeout(initClipControls, 1000);
}
