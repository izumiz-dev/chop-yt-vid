import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { theme } from "../common/theme";

function App() {
    const [isEnabled, setIsEnabled] = useState<boolean>(true);
    const [startSeconds, setStartSeconds] = useState<number | null>(null);
    const [endSeconds, setEndSeconds] = useState<number | null>(null);
    const [startFrame, setStartFrame] = useState<number | null>(null);
    const [endFrame, setEndFrame] = useState<number | null>(null);
    const [clipFps, setClipFps] = useState<number | null>(null);
    const [force30fps, setForce30fps] = useState<boolean>(false);
    const [capturing, setCapturing] = useState<boolean>(false);
    const [status, setStatus] = useState<string>('');

    useEffect(() => {
        chrome.storage.local.get(['extensionEnabled', 'clipStart', 'clipEnd', 'clipStartFrame', 'clipEndFrame', 'clipFps', 'force30fps'], (result) => {
            setIsEnabled(result.extensionEnabled !== false);
            setStartSeconds((result.clipStart as number) ?? null);
            setEndSeconds((result.clipEnd as number) ?? null);
            setStartFrame((result.clipStartFrame as number) ?? null);
            setEndFrame((result.clipEndFrame as number) ?? null);
            setClipFps((result.clipFps as number) ?? null);
            setForce30fps(!!result.force30fps);
        });
    }, []);

    const toggleEnabled = () => {
        const newValue = !isEnabled;
        setIsEnabled(newValue);
        chrome.storage.local.set({ extensionEnabled: newValue });
    };

    const formatTime = (seconds: number | null) => {
        if (seconds === null) return "--:--";
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    };

    const diff = (startSeconds !== null && endSeconds !== null) ? endSeconds - startSeconds : null;
    const isValid = diff !== null && diff > 0 && diff <= 30;

    const startCapture = () => {
        setCapturing(true);
        setStatus('Capturing... Do not close!');

        chrome.runtime.sendMessage({
            action: 'startCapture',
            startSeconds,
            endSeconds,
            startFrame,
            endFrame,
            fps: clipFps,
            force30fps,
        }, (response) => {
            if (chrome.runtime.lastError) {
                setStatus(`Error: ${chrome.runtime.lastError.message}`);
                setCapturing(false);
            } else if (!response || response.status === 'error') {
                setStatus(response?.message || 'Error occurred.');
                setCapturing(false);
            } else {
                setTimeout(() => window.close(), 2000);
            }
        });
    };

    return (
        <div style={{
            width: '280px',
            padding: '20px',
            background: '#1c1c1e',
            color: theme.colors.text,
            fontFamily: '"Noto Sans JP", "Roboto", sans-serif',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
        }}>
            <div style={{ textAlign: 'center' }}>
                <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, letterSpacing: '-0.02em', color: theme.colors.primary }}>
                    ✂️ Clip Capturer
                </h2>
                <div style={{ fontSize: '0.8rem', color: theme.colors.textSecondary, marginTop: '2px' }}>
                    Capture from YouTube
                </div>
            </div>

            {/* Toggle Section */}
            <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'rgba(255,255,255,0.05)',
                padding: '10px 14px',
                borderRadius: '12px',
                border: '1px solid rgba(255,255,255,0.05)'
            }}>
                <span style={{ fontSize: '0.9rem', fontWeight: 600 }}>Enable UI</span>
                <div
                    onClick={toggleEnabled}
                    style={{
                        width: '40px',
                        height: '21px',
                        backgroundColor: isEnabled ? theme.colors.primary : '#3a3a3c',
                        borderRadius: '12px',
                        position: 'relative',
                        cursor: 'pointer',
                        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                    }}
                >
                    <div style={{
                        width: '15px',
                        height: '15px',
                        backgroundColor: '#fff',
                        borderRadius: '50%',
                        position: 'absolute',
                        top: '3px',
                        left: isEnabled ? '22px' : '3px',
                        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                    }} />
                </div>
            </div>

            {/* Status Section */}
            <div style={{
                background: 'rgba(255,255,255,0.03)',
                padding: '16px',
                borderRadius: '16px',
                border: '1px solid rgba(255,255,255,0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
            }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1rem', alignItems: 'center' }}>
                    <span style={{ color: theme.colors.textSecondary }}>Start:</span>
                    <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 800, fontFamily: 'monospace', color: startSeconds !== null ? theme.colors.primary : theme.colors.textSecondary, fontSize: '1.2rem' }}>
                            {formatTime(startSeconds)}
                        </div>
                        {startFrame !== null && <div style={{ fontSize: '0.8rem', color: theme.colors.textSecondary, fontFamily: 'monospace' }}>F:{startFrame}</div>}
                    </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1rem', alignItems: 'center' }}>
                    <span style={{ color: theme.colors.textSecondary }}>End:</span>
                    <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 800, fontFamily: 'monospace', color: startSeconds !== null ? theme.colors.primary : theme.colors.textSecondary, fontSize: '1.2rem' }}>
                            {formatTime(endSeconds)}
                        </div>
                        {endFrame !== null && <div style={{ fontSize: '0.8rem', color: theme.colors.textSecondary, fontFamily: 'monospace' }}>F:{endFrame}</div>}
                    </div>
                </div>
                <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '8px', marginTop: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '1rem', color: theme.colors.textSecondary }}>Duration:</span>
                    <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '1.4rem', fontWeight: 900, color: isValid ? theme.colors.success : theme.colors.accent }}>
                            {diff === null ? '--' : `${diff.toFixed(2)}s`}
                        </div>
                        {startFrame !== null && endFrame !== null && (
                            <div style={{ fontSize: '0.85rem', color: theme.colors.textSecondary, fontFamily: 'monospace' }}>
                                {endFrame - startFrame} frames
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Capture Button */}
            <button
                onClick={startCapture}
                disabled={!isValid || capturing || !isEnabled}
                style={{
                    ...theme.styles.button as any,
                    background: isValid && !capturing && isEnabled ? theme.colors.primary : 'rgba(255,255,255,0.05)',
                    color: isValid && !capturing && isEnabled ? '#000' : theme.colors.textSecondary,
                    padding: '12px',
                    fontSize: '1.1rem',
                    boxShadow: isValid && !capturing && isEnabled ? '0 6px 16px rgba(62, 166, 255, 0.3)' : 'none',
                    opacity: isEnabled ? 1 : 0.5
                }}
            >
                {capturing ? '⏺ Recording...' : isValid ? '🚀 Start Capture' : '⏹ Set points first'}
            </button>

            {status && (
                <div style={{
                    fontSize: '0.85rem',
                    color: status.includes('Error') ? theme.colors.accent : theme.colors.primary,
                    textAlign: 'center',
                    fontWeight: '600',
                    marginTop: '4px'
                }}>
                    {status}
                </div>
            )}

            {!isEnabled && (
                <div style={{ fontSize: '0.8rem', color: theme.colors.accent, textAlign: 'center', marginTop: '4px' }}>
                    Please enable the UI to set clip points.
                </div>
            )}
        </div>
    );
}

const root = document.getElementById("app");
if (root) {
    render(<App />, root);
}
