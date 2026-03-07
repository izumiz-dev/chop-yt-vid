export const SCALES = [
    { label: 'Scale: 100%', value: 1.0 },
    { label: 'Scale: 75%', value: 0.75 },
    { label: 'Scale: 50%', value: 0.5 },
];

export const BITRATES = [
    { label: 'Ultra: 30 Mbps', value: 30000000 },
    { label: 'High: 15 Mbps', value: 15000000 },
    { label: 'Standard: 10 Mbps', value: 10000000 },
    { label: 'Lite: 5 Mbps', value: 5000000 },
];

export const ASPECT_RATIOS = [
    { label: 'Original', value: null },
    { label: '16:9 (Horizontal)', value: 16 / 9 },
    { label: '9:16 (Vertical)', value: 9 / 16 },
    { label: '1:1 (Square)', value: 1 },
    { label: '4:3 (Classic)', value: 4 / 3 },
];

export const LATENCY_MODES = [
    { label: 'Realtime', value: 'realtime' },
    { label: 'Quality', value: 'quality' },
];

export const HW_ACCEL_MODES = [
    { label: 'GPU (Hard)', value: 'prefer-hardware' },
    { label: 'CPU (Soft)', value: 'prefer-software' },
    { label: 'Auto', value: 'no-preference' },
];
