import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  // `npm run dev` (thu muc goc): API local chay o cong 8888; Vite chuyen /api sang do.
  server: { port: 5173, proxy: { "/api": "http://localhost:8888" } },
});
