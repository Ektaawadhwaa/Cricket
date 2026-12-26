/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#090f1c",
        panel: "#111b2d",
        line: "#26354b",
        lime: "#b8f36b",
        muted: "#91a0b5"
      },
      boxShadow: { glow: "0 0 28px rgba(184,243,107,.12)" }
    }
  },
  plugins: []
};