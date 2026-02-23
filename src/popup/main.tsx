import { render } from "preact";
import { useEffect, useState } from "preact/hooks";

const TAG = '[POPUP]';

function App() {
    const [startSeconds, setStartSeconds] = useState<number | null>(null);
    const [endSeconds, setEndSeconds] = useState<number | null>(null);
    const [status, setStatus] = useState<string>('');
    const [capturing, setCapturing] = useState<boolean>(false);

    useEffect(() => {
        console.log(TAG, 'Popup opened, reading clip points from storage...');
        chrome.storage.local.get(['clipStart', 'clipEnd'], (result) => {
            console.log(TAG, 'Storage result:', result);
            setStartSeconds((result.clipStart as number) ?? null);
            setEndSeconds((result.clipEnd as number) ?? null);
        });
    }, []);

    const formatTime = (seconds: number | null) => {
        if (seconds === null) return "--:--";
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    };

    const diff = (startSeconds !== null && endSeconds !== null) ? endSeconds - startSeconds : null;
    const isValid = diff !== null && diff > 0 && diff <= 30;

    const startCapture = () => {
        console.log(TAG, 'Start Capture clicked. start:', startSeconds, 'end:', endSeconds);
        setCapturing(true);
        setStatus('Do not switch tabs!');

        chrome.runtime.sendMessage({
            action: 'startCapture',
            startSeconds,
            endSeconds
        }, (response) => {
            console.log(TAG, 'startCapture response:', response);
            if (chrome.runtime.lastError) {
                console.error(TAG, 'sendMessage lastError:', chrome.runtime.lastError.message);
            }
            if (!response || response.status === 'error') {
                setStatus(response?.message || 'Unknown error occurred.');
                setCapturing(false);
            } else {
                setTimeout(() => window.close(), 1500);
            }
        });
    };

    return (
        <div style={{ width: '300px', padding: '16px', background: '#1a1a1a', color: '#fff', fontFamily: 'sans-serif' }}>
            <h2 style={{ textAlign: 'center', marginTop: 0 }}>✂️ Clip Capturer</h2>
            <div style={{ background: '#2a2a2a', padding: '12px', borderRadius: '8px', marginBottom: '16px', textAlign: 'center' }}>
                <div>Start: <span style={{ color: '#3ea6ff', fontWeight: 'bold' }}>{formatTime(startSeconds)}</span></div>
                <div>End: <span style={{ color: '#3ea6ff', fontWeight: 'bold' }}>{formatTime(endSeconds)}</span></div>
                <div style={{ marginTop: '8px', color: '#aaa', fontSize: '0.9rem' }}>
                    {diff === null ? 'Please set points on the video page.' :
                        diff <= 0 ? 'End time must be after Start time.' :
                            diff > 30 ? `Duration: ${diff.toFixed(1)}s (Max 30s allowed)` :
                                `Duration: ${diff.toFixed(1)}s`}
                </div>
            </div>
            <button
                onClick={startCapture}
                disabled={!isValid || capturing}
                style={{
                    width: '100%', padding: '12px', borderRadius: '8px', border: 'none',
                    backgroundColor: (!isValid || capturing) ? '#555' : '#3ea6ff',
                    color: (!isValid || capturing) ? '#888' : '#000',
                    fontWeight: 'bold', cursor: (!isValid || capturing) ? 'not-allowed' : 'pointer'
                }}
            >
                {capturing ? 'Capturing...' : 'Start Capture'}
            </button>
            {status && <div style={{ marginTop: '12px', textAlign: 'center', color: status.includes('tabs') ? '#3ea6ff' : '#ff4a4a', fontSize: '0.9rem' }}>{status}</div>}
        </div>
    );
}

const root = document.getElementById("app");
if (root) {
    render(<App />, root);
}
