/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
    "./constants/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        // Brand colors
        "brand-primary": "#00AEEF",
        "brand-primary-dark": "#0090C4",

        // Header background (dark navy)
        "brand-header": "#1A1A2E",

        // Light theme backgrounds. brand-bg mirrors BRAKE_RESULT_COLORS.surface
        // (packages/shared/src/brakeResult.ts) so every screen shares the brake
        // result viewer's light surface; white cards and inputs sit on top of it.
        "brand-bg": "#DDE1E6",
        "brand-card": "#FFFFFF",

        // Legacy dark theme (for camera/capture screens)
        "brand-dark": "#1E1E1E",
        "brand-dark-secondary": "#2A2A2A",
        "brand-dark-tertiary": "#3A3A3A",

        // Text colors (light theme)
        "brand-text": "#1E293B",
        "brand-text-secondary": "#64748B",
        "brand-text-tertiary": "#94A3B8",

        // Legacy text colors (dark theme)
        "brand-light": "#E0E0E0",
        "brand-light-secondary": "#9E9E9E",
        "brand-light-tertiary": "#6E6E6E",

        // Border colors
        "brand-border": "#E2E8F0",
        "brand-border-dark": "#4A4A4A",

        // Status colors
        "status-uploading": "#00AEEF",
        "status-scored": "#4CAF50",
        "status-failed": "#E53935",

        // Score colors: the shared pastel status palette
        // (BRAKE_RESULT_COLORS.status in packages/shared/src/brakeResult.ts),
        // so mobile pills match the web dashboard
        "score-poor": "#F75151",
        "score-fair": "#FFCC2B",
        "score-good": "#3BCC42",
        "score-na": "#90A4AE",

        // Badge colors (photo count)
        "badge-empty-bg": "#CBD5E1",
        "badge-empty-text": "#475569",
        "badge-partial-bg": "#FEF3C7",
        "badge-partial-text": "#B45309",
        "badge-complete-bg": "#D1FAE5",
        "badge-complete-text": "#047857",
      },
      borderRadius: {
        xl: "12px",
        "2xl": "16px",
      },
      fontFamily: {
        sans: ["System"],
      },
    },
  },
  plugins: [],
};
