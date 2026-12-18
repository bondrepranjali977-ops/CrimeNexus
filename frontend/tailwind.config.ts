import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          900: "#101B33",
          800: "#1B2B49",
          700: "#24375C",
        },
        brand: {
          blue: "#2563EB",
          bg: "#F5F7FB",
          text: "#1E293B",
        },
      },
    },
  },
  plugins: [],
};
export default config;
