import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));

/** In `npm run dev` the deployment file, ABIs and tree data come from the last export in dist/. */
const exportedData: Plugin = {
  name: "exported-data",
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const path = (req.url ?? "").split("?")[0]!;
      if (!/^\/(imd-deployment\.json|(abi|data)\/[\w-]+\.json)$/.test(path)) return next();
      const body = await readFile(dist + path.slice(1)).catch(() => null);
      if (!body) return next();
      res.setHeader("content-type", "application/json");
      res.end(body);
    });
  },
};

export default defineConfig({
  base: "./",
  plugins: [react(), exportedData],
  server: { fs: { allow: [".."] } },
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022", modulePreload: { polyfill: false }, chunkSizeWarningLimit: 700 },
});
