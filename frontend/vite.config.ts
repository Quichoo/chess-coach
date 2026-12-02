import react from "@vitejs/plugin-react";
import wasmPlugin from "vite-plugin-wasm";
import { defineConfig } from "vite";
import { resolve } from "path";
import { copyFileSync, existsSync } from "fs";

export default defineConfig({
  plugins: [
    react(), 
    wasmPlugin.default,
    {
      name: 'copy-stockfish-wasm',
      closeBundle() {
        const src = resolve(__dirname, 'public/stockfish/stockfish-19-lite-single.wasm');
        const dest = resolve(__dirname, 'dist/assets/stockfish-19-lite-single.wasm');
        if (existsSync(src)) {
          copyFileSync(src, dest);
        }
      },
    },
  ],
  server: {
    proxy: {
      "/eve": {
        target: "http://localhost:2000",
        changeOrigin: true,
      },
    },
  },
  publicDir: "public",
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
      },
    },
    copyPublicDir: true,
  },
});