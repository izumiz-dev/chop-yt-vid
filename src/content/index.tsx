import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { theme } from "../common/theme";
import { SCALES, BITRATES, ASPECT_RATIOS, LATENCY_MODES, HW_ACCEL_MODES } from "../common/constants";

function ClipPanel() {
    const [startSeconds, setStartSeconds] = useState<number | null>(null);
    const [endSeconds, setEndSeconds] = useState<number | null>(null);
    const [startFrame, setStartFrame] = useState<number | null>(null);
    const [endFrame, setEndFrame] = useState<number | null>(null);
    const [video, setVideo] = useState<HTMLVideoElement | null>(null);
    const [captureStatus, setCaptureStatus] = useState<string>('');
    const [currentFrame, setCurrentFrame] = useState<number>(0);
    const [fps, setFps] = useState<number>(0);
    const [force30fps, setForce30fps] = useState<boolean>(false);
    const [isEnabled, setIsEnabled] = useState<boolean>(true);
    const [isCapturing, setIsCapturing] = useState<boolean>(false);
    const [aspectRatio, setAspectRatio] = useState<number | null>(null);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [captureScale, setCaptureScale] = useState<number>(1.0);
    const [isScaleDropdownOpen, setIsScaleDropdownOpen] = useState(false);
    const [captureBitrate, setCaptureBitrate] = useState<number>(15000000);
    const [isBitrateDropdownOpen, setIsBitrateDropdownOpen] = useState(false);
    const [latencyMode, setLatencyMode] = useState<string>('realtime');
    const [isLatencyDropdownOpen, setIsLatencyDropdownOpen] = useState(false);
    const [hwAccel, setHwAccel] = useState<string>('prefer-hardware');
    const [isHwAccelDropdownOpen, setIsHwAccelDropdownOpen] = useState(false);

    // Refs for requestVideoFrameCallback tracking
    const aspectRatioRef = useRef<number | null>(null);
    const scaleRef = useRef<number>(1.0);
    const bitrateRef = useRef<number>(15000000);
    const latencyRef = useRef<string>('realtime');
    const hwAccelRef = useRef<string>('prefer-hardware');
    const prevTimestampRef = useRef<number>(0);
    const fpsAccRef = useRef<number[]>([]);
    const rafIdRef = useRef<number | null>(null);

    useEffect(() => {
        const v = document.querySelector('video') as HTMLVideoElement;
        setVideo(v);
        chrome.storage.local.get(['force30fps', 'extensionEnabled', 'captureScale', 'captureBitrate', 'captureLatency', 'captureHwAccel', 'captureAspectRatio'], (r: { [key: string]: any }) => {
            if (r.force30fps) setForce30fps(true);
            setIsEnabled(r.extensionEnabled !== false);
            if (r.captureScale !== undefined) {
                setCaptureScale(r.captureScale as number);
                scaleRef.current = r.captureScale as number;
            }
            if (r.captureBitrate !== undefined) {
                setCaptureBitrate(r.captureBitrate as number);
                bitrateRef.current = r.captureBitrate as number;
            }
            if (r.captureLatency !== undefined) {
                setLatencyMode(r.captureLatency as string);
                latencyRef.current = r.captureLatency as string;
            }
            if (r.captureHwAccel !== undefined) {
                setHwAccel(r.captureHwAccel as string);
                hwAccelRef.current = r.captureHwAccel as string;
            }
            if (r.captureAspectRatio !== undefined) {
                setAspectRatio(r.captureAspectRatio as number | null);
                aspectRatioRef.current = r.captureAspectRatio as number | null;
            }
        });

        const storageListener = (changes: { [key: string]: chrome.storage.StorageChange }) => {
            if (changes.extensionEnabled) {
                setIsEnabled(changes.extensionEnabled.newValue !== false);
            }
            if (changes.force30fps) setForce30fps(!!changes.force30fps.newValue);
            if (changes.captureScale) {
                setCaptureScale(changes.captureScale.newValue as number);
                scaleRef.current = changes.captureScale.newValue as number;
            }
            if (changes.captureBitrate) {
                setCaptureBitrate(changes.captureBitrate.newValue as number);
                bitrateRef.current = changes.captureBitrate.newValue as number;
            }
            if (changes.captureLatency) {
                setLatencyMode(changes.captureLatency.newValue as string);
                latencyRef.current = changes.captureLatency.newValue as string;
            }
            if (changes.captureHwAccel) {
                setHwAccel(changes.captureHwAccel.newValue as string);
                hwAccelRef.current = changes.captureHwAccel.newValue as string;
            }
            if (changes.captureAspectRatio) {
                setAspectRatio(changes.captureAspectRatio.newValue as number | null);
                aspectRatioRef.current = changes.captureAspectRatio.newValue as number | null;
            }
        };
        chrome.storage.onChanged.addListener(storageListener);

        if (v && 'requestVideoFrameCallback' in v) {
            const onFrame = (_now: DOMHighResTimeStamp, metadata: VideoFrameCallbackMetadata) => {

                // Estimate FPS from mediaTime delta (smoothed over last 30 callbacks)
                if (prevTimestampRef.current > 0) {
                    const delta = metadata.mediaTime - prevTimestampRef.current;
                    if (delta > 0) {
                        const instantFps = 1 / delta;
                        const acc = fpsAccRef.current;
                        acc.push(instantFps);
                        if (acc.length > 30) acc.shift();
                        const avgFps = acc.reduce((a, b) => a + b, 0) / acc.length;
                        // Snap to common FPS values
                        const snapped = snapFps(avgFps);
                        setFps(snapped);
                        // Compute current frame from mediaTime * detected fps
                        setCurrentFrame(Math.round(metadata.mediaTime * snapped));
                    }
                }
                prevTimestampRef.current = metadata.mediaTime;

                rafIdRef.current = v.requestVideoFrameCallback(onFrame);
            };
            rafIdRef.current = v.requestVideoFrameCallback(onFrame);
        }

        const onCaptureStart = () => {
            setIsCapturing(true);
            setCaptureStatus('⏳ Recording starts in 2s. Do not move mouse!');
            setTimeout(() => setCaptureStatus('🔴 Recording...'), 2000);
        };

        const onCaptureEnd = () => {
            setIsCapturing(false);
            setCaptureStatus('✅ Capture complete! Check your downloads.');
            setTimeout(() => setCaptureStatus(''), 5000);
        };

        window.addEventListener('yt-clip-capture-start', onCaptureStart);
        window.addEventListener('yt-clip-capture-end', onCaptureEnd);

        return () => {
            window.removeEventListener('yt-clip-capture-start', onCaptureStart);
            window.removeEventListener('yt-clip-capture-end', onCaptureEnd);
            chrome.storage.onChanged.removeListener(storageListener);
            if (rafIdRef.current !== null && v && 'cancelVideoFrameCallback' in v) {
                (v as any).cancelVideoFrameCallback(rafIdRef.current);
            }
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
            const f = fps > 0 ? Math.round(t * fps) : null;
            setStartSeconds(t);
            setStartFrame(f);
            chrome.storage.local.set({ clipStart: t, clipStartFrame: f, clipFps: fps || null });
        }
    };

    const handleSetEnd = () => {
        if (video) {
            const t = video.currentTime;
            const f = fps > 0 ? Math.round(t * fps) : null;
            setEndSeconds(t);
            setEndFrame(f);
            chrome.storage.local.set({ clipEnd: t, clipEndFrame: f, clipFps: fps || null });
        }
    };

    const diff = (startSeconds !== null && endSeconds !== null) ? endSeconds - startSeconds : null;
    const frameDiff = (startFrame !== null && endFrame !== null) ? endFrame - startFrame : null;
    const isValid = diff !== null && diff > 0 && diff <= 120;

    if (!isEnabled) return null;

    return (
        <div style={{
            ...theme.styles.glass as any,
            padding: '16px 20px',
            marginBottom: '16px',
            marginTop: '12px',
            color: theme.colors.text,
            fontFamily: '"Noto Sans JP", "Roboto", Arial, sans-serif',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.37)',
            position: 'relative',
        }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div style={{ fontSize: '1.8rem', fontWeight: 800, letterSpacing: '-0.02em', color: '#fff' }}>
                        🎬 YouTube Clip Capturer
                    </div>
                    {fps > 0 && (
                        <div style={{
                            fontSize: '0.85rem',
                            color: theme.colors.textSecondary,
                            fontFamily: 'monospace',
                            background: 'rgba(0,0,0,0.3)',
                            padding: '4px 12px',
                            borderRadius: '8px',
                            border: '1px solid rgba(255,255,255,0.1)',
                            fontWeight: 'bold'
                        }}>
                            {fps}fps ▸ F:{currentFrame}
                        </div>
                    )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', background: 'rgba(255,255,255,0.03)', padding: '8px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.05)' }}>
                    <div style={{ position: 'relative' }}>
                        <div
                            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                            style={{
                                background: 'rgba(255,255,255,0.05)',
                                color: theme.colors.text,
                                border: '1px solid rgba(255,255,255,0.2)',
                                borderRadius: '8px',
                                padding: '6px 10px',
                                fontSize: '0.85rem',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                minWidth: '120px',
                                justifyContent: 'space-between',
                                transition: 'all 0.2s',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.1)')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                        >
                            <span>{ASPECT_RATIOS.find(r => r.value === aspectRatio)?.label}</span>
                            <span style={{ fontSize: '0.8rem', opacity: 0.7 }}>▼</span>
                        </div>
                        {isDropdownOpen && (
                            <div style={{
                                position: 'absolute',
                                top: '100%',
                                right: 0,
                                marginTop: '4px',
                                background: '#1c1c1e',
                                border: '1px solid rgba(255,255,255,0.1)',
                                borderRadius: '8px',
                                overflow: 'hidden',
                                display: 'flex',
                                flexDirection: 'column',
                                minWidth: '100%',
                                zIndex: 100,
                                boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.5)',
                            }}>
                                {ASPECT_RATIOS.map((option: { label: string, value: number | null }) => (
                                    <div
                                        key={option.label}
                                        onClick={() => {
                                            setAspectRatio(option.value);
                                            aspectRatioRef.current = option.value;
                                            chrome.storage.local.set({ captureAspectRatio: option.value });
                                            setIsDropdownOpen(false);
                                        }}
                                        style={{
                                            padding: '6px 10px',
                                            cursor: 'pointer',
                                            color: option.value === aspectRatio ? theme.colors.primary : theme.colors.text,
                                            background: option.value === aspectRatio ? 'rgba(62, 166, 255, 0.1)' : 'transparent',
                                            transition: 'background 0.2s',
                                            whiteSpace: 'nowrap',
                                            fontWeight: option.value === aspectRatio ? 'bold' : 'normal',
                                        }}
                                        onMouseEnter={e => { if (option.value !== aspectRatio) e.currentTarget.style.background = 'rgba(255,255,255,0.05)' }}
                                        onMouseLeave={e => { if (option.value !== aspectRatio) e.currentTarget.style.background = 'transparent' }}
                                    >
                                        {option.label}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div style={{ position: 'relative' }}>
                        <div
                            onClick={() => setIsScaleDropdownOpen(!isScaleDropdownOpen)}
                            style={{
                                background: 'rgba(255,255,255,0.05)',
                                color: theme.colors.text,
                                border: '1px solid rgba(255,255,255,0.2)',
                                borderRadius: '8px',
                                padding: '6px 10px',
                                fontSize: '0.85rem',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                minWidth: '95px',
                                justifyContent: 'space-between',
                                transition: 'all 0.2s',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.1)')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                        >
                            <span>{SCALES.find(r => r.value === captureScale)?.label}</span>
                            <span style={{ fontSize: '0.8rem', opacity: 0.7 }}>▼</span>
                        </div>
                        {isScaleDropdownOpen && (
                            <div style={{
                                position: 'absolute',
                                top: '100%',
                                right: 0,
                                marginTop: '4px',
                                background: '#1c1c1e',
                                border: '1px solid rgba(255,255,255,0.1)',
                                borderRadius: '8px',
                                overflow: 'hidden',
                                display: 'flex',
                                flexDirection: 'column',
                                minWidth: '100%',
                                zIndex: 100,
                                boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.5)',
                            }}>
                                {SCALES.map((option: { label: string, value: number }) => (
                                    <div
                                        key={option.value}
                                        onClick={() => {
                                            setCaptureScale(option.value);
                                            scaleRef.current = option.value;
                                            chrome.storage.local.set({ captureScale: option.value });
                                            setIsScaleDropdownOpen(false);
                                        }}
                                        style={{
                                            padding: '6px 10px',
                                            cursor: 'pointer',
                                            color: option.value === captureScale ? theme.colors.primary : theme.colors.text,
                                            background: option.value === captureScale ? 'rgba(62, 166, 255, 0.1)' : 'transparent',
                                            transition: 'background 0.2s',
                                            whiteSpace: 'nowrap',
                                            fontWeight: option.value === captureScale ? 'bold' : 'normal',
                                        }}
                                        onMouseEnter={e => { if (option.value !== captureScale) e.currentTarget.style.background = 'rgba(255,255,255,0.05)' }}
                                        onMouseLeave={e => { if (option.value !== captureScale) e.currentTarget.style.background = 'transparent' }}
                                    >
                                        {option.label}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div style={{ position: 'relative' }}>
                        <div
                            onClick={() => setIsBitrateDropdownOpen(!isBitrateDropdownOpen)}
                            style={{
                                background: 'rgba(255,255,255,0.05)',
                                color: theme.colors.text,
                                border: '1px solid rgba(255,255,255,0.2)',
                                borderRadius: '8px',
                                padding: '6px 10px',
                                fontSize: '0.85rem',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                minWidth: '120px',
                                justifyContent: 'space-between',
                                transition: 'all 0.2s',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.1)')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                        >
                            <span>{BITRATES.find(r => r.value === captureBitrate)?.label}</span>
                            <span style={{ fontSize: '0.8rem', opacity: 0.7 }}>▼</span>
                        </div>
                        {isBitrateDropdownOpen && (
                            <div style={{
                                position: 'absolute',
                                top: '100%',
                                right: 0,
                                marginTop: '4px',
                                background: '#1c1c1e',
                                border: '1px solid rgba(255,255,255,0.1)',
                                borderRadius: '8px',
                                overflow: 'hidden',
                                display: 'flex',
                                flexDirection: 'column',
                                minWidth: '100%',
                                zIndex: 100,
                                boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.5)',
                            }}>
                                {BITRATES.map((option: { label: string, value: number }) => (
                                    <div
                                        key={option.value}
                                        onClick={() => {
                                            setCaptureBitrate(option.value);
                                            bitrateRef.current = option.value;
                                            chrome.storage.local.set({ captureBitrate: option.value });
                                            setIsBitrateDropdownOpen(false);
                                        }}
                                        style={{
                                            padding: '6px 10px',
                                            cursor: 'pointer',
                                            color: option.value === captureBitrate ? theme.colors.primary : theme.colors.text,
                                            background: option.value === captureBitrate ? 'rgba(62, 166, 255, 0.1)' : 'transparent',
                                            transition: 'background 0.2s',
                                            whiteSpace: 'nowrap',
                                            fontWeight: option.value === captureBitrate ? 'bold' : 'normal',
                                        }}
                                        onMouseEnter={e => { if (option.value !== captureBitrate) e.currentTarget.style.background = 'rgba(255,255,255,0.05)' }}
                                        onMouseLeave={e => { if (option.value !== captureBitrate) e.currentTarget.style.background = 'transparent' }}
                                    >
                                        {option.label}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div style={{ position: 'relative' }}>
                        <div
                            onClick={() => setIsLatencyDropdownOpen(!isLatencyDropdownOpen)}
                            style={{
                                background: 'rgba(255,255,255,0.05)',
                                color: theme.colors.text,
                                border: '1px solid rgba(255,255,255,0.2)',
                                borderRadius: '8px',
                                padding: '6px 10px',
                                fontSize: '0.85rem',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                minWidth: '95px',
                                justifyContent: 'space-between',
                                transition: 'all 0.2s',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.1)')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                        >
                            <span>{LATENCY_MODES.find(r => r.value === latencyMode)?.label}</span>
                            <span style={{ fontSize: '0.8rem', opacity: 0.7 }}>▼</span>
                        </div>
                        {isLatencyDropdownOpen && (
                            <div style={{
                                position: 'absolute',
                                top: '100%',
                                right: 0,
                                marginTop: '4px',
                                background: '#1c1c1e',
                                border: '1px solid rgba(255,255,255,0.1)',
                                borderRadius: '8px',
                                overflow: 'hidden',
                                display: 'flex',
                                flexDirection: 'column',
                                minWidth: '100%',
                                zIndex: 100,
                                boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.5)',
                            }}>
                                {LATENCY_MODES.map((option: { label: string, value: string }) => (
                                    <div
                                        key={option.value}
                                        onClick={() => {
                                            setLatencyMode(option.value);
                                            latencyRef.current = option.value;
                                            chrome.storage.local.set({ captureLatency: option.value });
                                            setIsLatencyDropdownOpen(false);
                                        }}
                                        style={{
                                            padding: '6px 10px',
                                            cursor: 'pointer',
                                            color: option.value === latencyMode ? theme.colors.primary : theme.colors.text,
                                            background: option.value === latencyMode ? 'rgba(62, 166, 255, 0.1)' : 'transparent',
                                            transition: 'background 0.2s',
                                            whiteSpace: 'nowrap',
                                            fontWeight: option.value === latencyMode ? 'bold' : 'normal',
                                        }}
                                        onMouseEnter={e => { if (option.value !== latencyMode) e.currentTarget.style.background = 'rgba(255,255,255,0.05)' }}
                                        onMouseLeave={e => { if (option.value !== latencyMode) e.currentTarget.style.background = 'transparent' }}
                                    >
                                        {option.label}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div style={{ position: 'relative' }}>
                        <div
                            onClick={() => setIsHwAccelDropdownOpen(!isHwAccelDropdownOpen)}
                            style={{
                                background: 'rgba(255,255,255,0.05)',
                                color: theme.colors.text,
                                border: '1px solid rgba(255,255,255,0.2)',
                                borderRadius: '8px',
                                padding: '6px 10px',
                                fontSize: '0.85rem',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                minWidth: '95px',
                                justifyContent: 'space-between',
                                transition: 'all 0.2s',
                            }}
                            onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.1)')}
                            onMouseLeave={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                        >
                            <span>{HW_ACCEL_MODES.find(r => r.value === hwAccel)?.label}</span>
                            <span style={{ fontSize: '0.8rem', opacity: 0.7 }}>▼</span>
                        </div>
                        {isHwAccelDropdownOpen && (
                            <div style={{
                                position: 'absolute',
                                top: '100%',
                                right: 0,
                                marginTop: '4px',
                                background: '#1c1c1e',
                                border: '1px solid rgba(255,255,255,0.1)',
                                borderRadius: '8px',
                                overflow: 'hidden',
                                display: 'flex',
                                flexDirection: 'column',
                                minWidth: '100%',
                                zIndex: 100,
                                boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.5)',
                            }}>
                                {HW_ACCEL_MODES.map((option: { label: string, value: string }) => (
                                    <div
                                        key={option.value}
                                        onClick={() => {
                                            setHwAccel(option.value);
                                            hwAccelRef.current = option.value;
                                            chrome.storage.local.set({ captureHwAccel: option.value });
                                            setIsHwAccelDropdownOpen(false);
                                        }}
                                        style={{
                                            padding: '6px 10px',
                                            cursor: 'pointer',
                                            color: option.value === hwAccel ? theme.colors.primary : theme.colors.text,
                                            background: option.value === hwAccel ? 'rgba(62, 166, 255, 0.1)' : 'transparent',
                                            transition: 'background 0.2s',
                                            whiteSpace: 'nowrap',
                                            fontWeight: option.value === hwAccel ? 'bold' : 'normal',
                                        }}
                                        onMouseEnter={e => { if (option.value !== hwAccel) e.currentTarget.style.background = 'rgba(255,255,255,0.05)' }}
                                        onMouseLeave={e => { if (option.value !== hwAccel) e.currentTarget.style.background = 'transparent' }}
                                    >
                                        {option.label}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div
                        onClick={() => {
                            const v = !force30fps;
                            setForce30fps(v);
                            chrome.storage.local.set({ force30fps: v });
                        }}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            cursor: 'pointer',
                            fontSize: '0.9rem',
                            color: force30fps ? theme.colors.primary : theme.colors.textSecondary,
                            fontWeight: '700',
                            userSelect: 'none'
                        }}
                    >
                        <div style={{
                            width: '36px',
                            height: '20px',
                            background: force30fps ? theme.colors.primary : 'rgba(255,255,255,0.2)',
                            borderRadius: '10px',
                            position: 'relative',
                            transition: 'background 0.3s'
                        }}>
                            <div style={{
                                width: '16px',
                                height: '16px',
                                background: '#fff',
                                borderRadius: '50%',
                                position: 'absolute',
                                top: '2px',
                                left: force30fps ? '18px' : '2px',
                                transition: 'left 0.3s',
                                boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                            }} />
                        </div>
                        Force 30fps
                    </div>

                </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', background: 'rgba(255,255,255,0.05)', padding: '10px 18px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)' }}>
                    <button
                        onClick={handleSetStart}
                        style={{
                            ...theme.styles.button as any,
                            background: 'transparent',
                            border: `2px solid ${theme.colors.primary}`,
                            color: theme.colors.primary,
                            padding: '10px 18px',
                            fontSize: '1.2rem',
                            fontWeight: '800'
                        }}
                    >
                        Set Start
                    </button>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '100px' }}>
                        <span style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{formatTime(startSeconds)}</span>
                        {startFrame !== null && <span style={{ fontSize: '0.9rem', color: theme.colors.primary, fontFamily: 'monospace', fontWeight: '700' }}>F:{startFrame}</span>}
                    </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', background: 'rgba(255,255,255,0.05)', padding: '10px 18px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)' }}>
                    <button
                        onClick={handleSetEnd}
                        style={{
                            ...theme.styles.button as any,
                            background: 'transparent',
                            border: `2px solid ${theme.colors.primary}`,
                            color: theme.colors.primary,
                            padding: '10px 18px',
                            fontSize: '1.2rem',
                            fontWeight: '800'
                        }}
                    >
                        Set End
                    </button>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '100px' }}>
                        <span style={{ fontSize: '2rem', fontWeight: 900, fontFamily: 'monospace' }}>{formatTime(endSeconds)}</span>
                        {endFrame !== null && <span style={{ fontSize: '0.9rem', color: theme.colors.primary, fontFamily: 'monospace', fontWeight: '700' }}>F:{endFrame}</span>}
                    </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '2px', padding: '0 12px', marginLeft: 'auto' }}>
                    <span style={{
                        fontSize: '1.8rem',
                        fontWeight: '900',
                        color: diff === null ? theme.colors.textSecondary : (diff <= 0 || diff > 120) ? theme.colors.accent : theme.colors.success
                    }}>
                        {diff === null ? 'Select range' : diff <= 0 ? 'Invalid' : diff > 120 ? 'Too long!' : `${diff.toFixed(2)}s`}
                    </span>
                    {frameDiff !== null && frameDiff > 0 && (
                        <span style={{ fontSize: '1.3rem', color: theme.colors.textSecondary, fontFamily: 'monospace', fontWeight: '700' }}>{frameDiff} frames</span>
                    )}
                </div>
            </div>

            {
                captureStatus ? (
                    <div style={{
                        fontSize: '1.2rem',
                        color: captureStatus.includes('Recording') || captureStatus.includes('Error') ? theme.colors.accent : theme.colors.primary,
                        textAlign: 'center',
                        padding: '12px',
                        background: 'rgba(0,0,0,0.3)',
                        borderRadius: '12px',
                        fontWeight: '800',
                        border: `2px solid ${captureStatus.includes('Recording') || captureStatus.includes('Error') ? theme.colors.accent : theme.colors.primary}44`
                    }}>
                        {captureStatus}
                    </div>
                ) : null
            }
        </div >
    );
}

/** Snap a raw FPS estimate to a common video frame rate */
function snapFps(raw: number): number {
    const common = [24, 25, 30, 48, 50, 60];
    let best = common[0];
    let bestDist = Math.abs(raw - best);
    for (const c of common) {
        const d = Math.abs(raw - c);
        if (d < bestDist) { best = c; bestDist = d; }
    }
    return bestDist < 3 ? best : Math.round(raw);
}

function prepareVideoForCapture(startSeconds: number, targetAspectRatio: number | null = null) {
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
            body, body * {
                cursor: none !important;
            }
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
            /* Use visibility: hidden to preserve layout, preventing coordinates from shifting */
            #masthead-container,
            #chat-container,
            #secondary,
            #yt-clip-extension-container, /* Hide our own panel */
            ytd-merch-shelf-renderer {
                visibility: hidden !important;
                pointer-events: none !important;
            }
        `;
        document.head.appendChild(style);
    }

    // Force scroll to top to ensure getBoundingClientRect matches absolute coordinates
    window.scrollTo(0, 0);

    // 2. Fetch the actual dimensions representing exact visible pixels
    // By passing identical width/height to tabCapture video constraints later, 
    // tabCapture will natively respect the aspect ratio instead of padding with black bars!
    const bounds = video.getBoundingClientRect();
    const iw = window.innerWidth;
    const ih = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;

    let videoW = bounds.width;
    let videoH = bounds.height;
    let offsetX = 0;
    let offsetY = 0;

    if (targetAspectRatio) {
        const currentRatio = videoW / videoH;
        if (currentRatio > targetAspectRatio + 0.001) {
            // Video is wider than target -> Pillarbox (crop sides)
            const newW = videoH * targetAspectRatio;
            offsetX = (videoW - newW) / 2;
            videoW = newW;
        } else if (currentRatio < targetAspectRatio - 0.001) {
            // Video is taller than target -> Letterbox (crop top/bottom)
            const newH = videoW / targetAspectRatio;
            offsetY = (videoH - newH) / 2;
            videoH = newH;
        }
    }

    return {
        leftRatio: (bounds.left + offsetX) / iw,
        topRatio: (bounds.top + offsetY) / ih,
        widthRatio: videoW / iw,
        heightRatio: videoH / ih,
        targetWidth: Math.round(iw * dpr),
        targetHeight: Math.round(ih * dpr),
    };
}

// Global state to track extension enabled status
let isExtensionEnabled = true;
let initTimeoutId: number | null = null;

function initClipControls() {
    const existingContainer = document.getElementById('yt-clip-extension-container');

    if (!isExtensionEnabled) {
        if (existingContainer) {
            render(null, existingContainer);
            existingContainer.remove();
        }
        return;
    }

    if (existingContainer) return;

    const targetContainer = document.querySelector('#below');
    const video = document.querySelector('video');

    if (!targetContainer || !video) {
        if (initTimeoutId) clearTimeout(initTimeoutId);
        initTimeoutId = window.setTimeout(initClipControls, 1000);
        return;
    }

    const container = document.createElement('div');
    container.id = 'yt-clip-extension-container';
    targetContainer.insertBefore(container, targetContainer.firstChild);

    render(<ClipPanel />, container);
}

// Initialize state and kick off first check
chrome.storage.local.get(['extensionEnabled'], (result) => {
    isExtensionEnabled = result.extensionEnabled !== false;
    if (location.href.includes('/watch')) {
        if (initTimeoutId) clearTimeout(initTimeoutId);
        initTimeoutId = window.setTimeout(initClipControls, 1000);
    }
});

// Listen for global toggle changes
chrome.storage.onChanged.addListener((changes) => {
    if (changes.extensionEnabled) {
        isExtensionEnabled = changes.extensionEnabled.newValue !== false;
        if (isExtensionEnabled) {
            if (initTimeoutId) clearTimeout(initTimeoutId);
            initTimeoutId = window.setTimeout(initClipControls, 500);
        } else {
            const container = document.getElementById('yt-clip-extension-container');
            if (container) {
                render(null, container);
                container.remove();
            }
        }
    }
});

// YouTube SPA Navigation handling
let lastUrl = location.href;

new MutationObserver(() => {
    const url = location.href;
    if (url !== lastUrl) {
        lastUrl = url;
        const container = document.getElementById('yt-clip-extension-container');
        if (container) {
            render(null, container);
            container.remove();
        }
        
        if (initTimeoutId) clearTimeout(initTimeoutId);
        
        if (url.includes('/watch')) {
            initTimeoutId = window.setTimeout(initClipControls, 1000);
        }
    }
}).observe(document, { subtree: true, childList: true });

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.action === 'prepareCapture') {
        const start = message.startSeconds;
        
        chrome.storage.local.get([
            'captureScale', 'captureBitrate', 'captureLatency', 
            'captureHwAccel', 'captureAspectRatio'
        ], (r: { [key: string]: any }) => {
            const rect = prepareVideoForCapture(start, r.captureAspectRatio ?? null);
            
            // Notify UI if it's mounted
            window.dispatchEvent(new CustomEvent('yt-clip-capture-start'));

            sendResponse({
                status: 'ok',
                rect,
                scale: r.captureScale ?? 1.0,
                videoBitrate: r.captureBitrate ?? 15000000,
                latencyMode: r.captureLatency ?? 'realtime',
                hwAccel: r.captureHwAccel ?? 'prefer-hardware'
            });
        });
        return true; // Keep message channel open for async response
    } else if (message.action === 'restoreCapture') {
        const style = document.getElementById('yt-clip-hide-ui');
        if (style) style.remove();

        window.dispatchEvent(new CustomEvent('yt-clip-capture-end'));
        sendResponse({ status: 'ok' });
    }
});
