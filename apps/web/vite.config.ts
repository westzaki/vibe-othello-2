import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const wasmCorePath = fileURLToPath(new URL("../../wasm/js/wasmCore.mjs", import.meta.url));
const base = "/vibe-othello-2/";
const wasmModuleUrl = `${base}wasm/vibe_othello_wasm_module.mjs`;
const wasmModulePath = fileURLToPath(
  new URL("./public/wasm/vibe_othello_wasm_module.mjs", import.meta.url),
);

export default defineConfig({
  base,
  plugins: [
    react(),
    {
      name: "serve-generated-wasm-module",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split("?", 1)[0] !== wasmModuleUrl) {
            next();
            return;
          }

          try {
            response.statusCode = 200;
            response.setHeader("Content-Type", "text/javascript; charset=utf-8");
            response.end(readFileSync(wasmModulePath));
          } catch {
            next();
          }
        });
      },
    },
  ],
  resolve: {
    alias: {
      "@vibe-othello/wasm-core": wasmCorePath,
    },
  },
  server: {
    fs: {
      allow: [repoRoot],
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    css: true,
  },
});
