export const theme = {
    colors: {
        background: 'rgba(28, 28, 30, 0.75)',
        surface: 'rgba(44, 44, 46, 0.8)',
        primary: '#3ea6ff',
        primaryHover: '#65b8ff',
        secondary: '#8e8e93',
        text: '#ffffff',
        textSecondary: '#aeaeb2',
        accent: '#ff453a', // For "Recording" or errors
        success: '#32d74b',
        border: 'rgba(255, 255, 255, 0.1)',
    },
    styles: {
        glass: {
            backdropFilter: 'blur(20px) saturate(180%)',
            WebkitBackdropFilter: 'blur(20px) saturate(180%)',
            backgroundColor: 'rgba(28, 28, 30, 0.75)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '16px',
        },
        button: {
            padding: '8px 16px',
            borderRadius: '12px',
            border: 'none',
            fontSize: '14px',
            fontWeight: '600',
            cursor: 'pointer',
            transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
        },
    },
};
