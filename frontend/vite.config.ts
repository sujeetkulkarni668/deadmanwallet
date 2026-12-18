import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
    },
  },
  server: {
    port: 5173,
  },
  optimizeDeps: {
    exclude: ["hash-wasm"],
  },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/ethers") || id.includes("node_modules/siwe")) return "web3";
          if (id.includes("node_modules/hash-wasm")) return "crypto";
          if (id.includes("node_modules/react")) return "react";
        },
      },
    },
  },
});
