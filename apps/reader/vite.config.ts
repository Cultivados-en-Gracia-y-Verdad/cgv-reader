import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { resolveCgvDataPath } from "../../scripts/cgv-data-path.mjs";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const suiteRoot = resolve(rootDir, "../..");

const cgvDataDir = resolveCgvDataPath(suiteRoot);

export default defineConfig(({ command }) => ({
  base: process.env.CGV_PAGES_BASE ?? (command === "build" ? "/cgv-reader/" : "/"),
  plugins: [react()],
  clearScreen: false,
  resolve: {
    alias: {
      "@cgv-data": cgvDataDir,
      "@cgv/core": resolve(suiteRoot, "packages/core/src/index.ts"),
      "@cgv-lbf": resolve(suiteRoot, "data/lbf"),
      "cgv-bible": resolve(suiteRoot, "vendor/cgv-bible/src/index.ts")
    }
  },
  server: {
    port: 1423,
    strictPort: true,
    proxy: {
      "/api/cgv-course": { target: `http://127.0.0.1:${process.env.CGV_COURSE_PORT ?? 1430}` }
    },
    fs: {
      allow: [suiteRoot, cgvDataDir, resolve(suiteRoot, "data")]
    }
  },
  build: {
    target: "safari13"
  }
}));
