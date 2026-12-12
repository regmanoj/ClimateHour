import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  // host:true = listen on all interfaces (0.0.0.0) so the site is reachable
  // from other devices on the same Wi-Fi/LAN, e.g. http://192.168.x.x:5173
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: { target: "es2022" },
  test: { include: ["src/**/*.test.ts"] },
});
