tailwind.config = {
            theme: {
                extend: {
                    fontFamily: {
                        sans: ['Plus Jakarta Sans', 'sans-serif'],
                        mono: ['Space Mono', 'monospace'],
                    },
                    colors: {
                        brand: {
                            50: '#f0f3ff',
                            100: '#e0e7ff',
                            500: '#6366f1',
                            600: '#4f46e5',
                            700: '#4338ca',
                            900: '#1e1b4b'
                        },
                        amber: {
                            400: '#fbbf24',
                            500: '#f59e0b',
                            600: '#d97706'
                        }
                    },
                    boxShadow: {
                        'glow-amber': '0 0 25px -5px rgba(245, 158, 11, 0.25)',
                        'glow-emerald': '0 0 25px -5px rgba(16, 185, 129, 0.25)',
                        'glow-indigo': '0 0 25px -5px rgba(99, 102, 241, 0.25)',
                    }
                }
            }
        }