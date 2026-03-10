import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { theme } from "../common/theme";
import { SCALES, BITRATES, ASPECT_RATIOS, LATENCY_MODES, HW_ACCEL_MODES } from "../common/constants";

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
    const [captureScale, setCaptureScale] = useState<number>(1.0);
    const [captureBitrate, setCaptureBitrate] = useState<number>(15000000);
    const [latencyMode, setLatencyMode] = useState<string>('realtime');
    const [hwAccel, setHwAccel] = useState<string>('prefer-hardware');
    const [aspectRatio, setAspectRatio] = useState<number | null>(null);

    useEffect(() => {
        chrome.storage.local.get([
            'extensionEnabled', 'clipStart', 'clipEnd', 'clipStartFrame', 'clipEndFrame',
            'clipFps', 'force30fps', 'captureScale', 'captureBitrate', 'captureLatency',
            'captureHwAccel', 'captureAspectRatio'
        ], (result: { [key: string]: any }) => {
            setIsEnabled(result.extensionEnabled !== false);
            setStartSeconds((result.clipStart as number) ?? null);
            setEndSeconds((result.clipEnd as number) ?? null);
            setStartFrame((result.clipStartFrame as number) ?? null);
            setEndFrame((result.clipEndFrame as number) ?? null);
            setClipFps((result.clipFps as number) ?? null);
            setForce30fps(!!result.force30fps);
            if (result.captureScale) setCaptureScale(result.captureScale as number);
            if (result.captureBitrate) setCaptureBitrate(result.captureBitrate as number);
            if (result.captureLatency) setLatencyMode(result.captureLatency as string);
            if (result.captureHwAccel) setHwAccel(result.captureHwAccel as string);
            if (result.captureAspectRatio !== undefined) setAspectRatio(result.captureAspectRatio as number | null);
        });

        const storageListener = (changes: { [key: string]: chrome.storage.StorageChange }) => {
            if (changes.extensionEnabled) setIsEnabled(changes.extensionEnabled.newValue !== false);
            if (changes.clipStart) setStartSeconds((changes.clipStart.newValue as number) ?? null);
            if (changes.clipEnd) setEndSeconds((changes.clipEnd.newValue as number) ?? null);
            if (changes.clipStartFrame) setStartFrame((changes.clipStartFrame.newValue as number) ?? null);
            if (changes.clipEndFrame) setEndFrame((changes.clipEndFrame.newValue as number) ?? null);
            if (changes.clipFps) setClipFps((changes.clipFps.newValue as number) ?? null);
            if (changes.force30fps) setForce30fps(!!changes.force30fps.newValue);
            if (changes.captureScale) setCaptureScale(changes.captureScale.newValue as number);
            if (changes.captureBitrate) setCaptureBitrate(changes.captureBitrate.newValue as number);
            if (changes.captureLatency) setLatencyMode(changes.captureLatency.newValue as string);
            if (changes.captureHwAccel) setHwAccel(changes.captureHwAccel.newValue as string);
            if (changes.captureAspectRatio) setAspectRatio(changes.captureAspectRatio.newValue as number | null);
        };
        chrome.storage.onChanged.addListener(storageListener);
        return () => chrome.storage.onChanged.removeListener(storageListener);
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
    const isValid = diff !== null && diff > 0 && diff <= 120;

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
            padding: '12px',
            background: '#1c1c1e',
            color: theme.colors.text,
            fontFamily: '"Noto Sans JP", "Roboto", sans-serif',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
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
                padding: '6px 12px',
                borderRadius: '8px',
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
                padding: '10px',
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
            }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', alignItems: 'center' }}>
                    <span style={{ color: theme.colors.textSecondary }}>Start:</span>
                    <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 800, fontFamily: 'monospace', color: startSeconds !== null ? theme.colors.primary : theme.colors.textSecondary, fontSize: '1rem' }}>
                            {formatTime(startSeconds)}
                        </div>
                        {startFrame !== null && <div style={{ fontSize: '0.7rem', color: theme.colors.textSecondary, fontFamily: 'monospace' }}>F:{startFrame}</div>}
                    </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem', alignItems: 'center' }}>
                    <span style={{ color: theme.colors.textSecondary }}>End:</span>
                    <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 800, fontFamily: 'monospace', color: startSeconds !== null ? theme.colors.primary : theme.colors.textSecondary, fontSize: '1rem' }}>
                            {formatTime(endSeconds)}
                        </div>
                        {endFrame !== null && <div style={{ fontSize: '0.7rem', color: theme.colors.textSecondary, fontFamily: 'monospace' }}>F:{endFrame}</div>}
                    </div>
                </div>
                <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '4px', marginTop: '2px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.9rem', color: theme.colors.textSecondary }}>Duration:</span>
                    <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '1.2rem', fontWeight: 900, color: isValid ? theme.colors.success : theme.colors.accent }}>
                            {diff === null ? '--' : `${diff.toFixed(2)}s`}
                        </div>
                        {startFrame !== null && endFrame !== null && (
                            <div style={{ fontSize: '0.75rem', color: theme.colors.textSecondary, fontFamily: 'monospace' }}>
                                {endFrame - startFrame} frames
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Settings Info Section */}
            <div style={{
                background: 'rgba(255,255,255,0.03)',
                padding: '8px',
                borderRadius: '8px',
                border: '1px solid rgba(255,255,255,0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
            }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: theme.colors.textSecondary, marginBottom: '2px' }}>
                    ⚙️ Current Settings
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', fontSize: '0.75rem' }}>
                    <div style={{ background: 'rgba(255,255,255,0.05)', padding: '4px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.05)' }}>
                        <span style={{ color: theme.colors.textSecondary }}>Aspect:</span><br />
                        {ASPECT_RATIOS.find((r: any) => r.value === aspectRatio)?.label.split(' ')[0] || 'Original'}
                    </div>
                    <div style={{ background: 'rgba(255,255,255,0.05)', padding: '4px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.05)' }}>
                        <span style={{ color: theme.colors.textSecondary }}>Scale:</span><br />
                        {SCALES.find((r: any) => r.value === captureScale)?.label.replace('Scale: ', '') || '100%'}
                    </div>
                    <div style={{ background: 'rgba(255,255,255,0.05)', padding: '4px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.05)' }}>
                        <span style={{ color: theme.colors.textSecondary }}>Bitrate:</span><br />
                        {BITRATES.find((r: any) => r.value === captureBitrate)?.label.replace('Video: ', '') || '15 Mbps'}
                    </div>
                    <div style={{ background: 'rgba(255,255,255,0.05)', padding: '4px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.05)' }}>
                        <span style={{ color: theme.colors.textSecondary }}>Latency:</span><br />
                        {LATENCY_MODES.find((r: any) => r.value === latencyMode)?.label || 'Realtime'}
                    </div>
                    <div style={{ background: 'rgba(255,255,255,0.05)', padding: '4px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.05)', gridColumn: '1 / span 2' }}>
                        <span style={{ color: theme.colors.textSecondary }}>HW Accel:</span><br />
                        {HW_ACCEL_MODES.find((r: any) => r.value === hwAccel)?.label || 'GPU (Hard)'}
                    </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px', padding: '0 4px' }}>
                    <span style={{ fontSize: '0.75rem', color: theme.colors.textSecondary }}>Force 30fps</span>
                    <span style={{
                        fontSize: '0.75rem',
                        fontWeight: 'bold',
                        color: force30fps ? theme.colors.success : theme.colors.textSecondary
                    }}>
                        {force30fps ? 'ON' : 'OFF'}
                    </span>
                </div>
            </div>

            <button
                onClick={startCapture}
                disabled={!isValid || capturing || !isEnabled}
                style={{
                    ...theme.styles.button as any,
                    background: isValid && !capturing && isEnabled ? theme.colors.primary : 'rgba(255,255,255,0.05)',
                    color: isValid && !capturing && isEnabled ? '#000' : theme.colors.textSecondary,
                    padding: '8px',
                    fontSize: '1rem',
                    boxShadow: isValid && !capturing && isEnabled ? '0 4px 12px rgba(62, 166, 255, 0.3)' : 'none',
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
