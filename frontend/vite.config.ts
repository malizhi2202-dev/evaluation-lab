import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
const proxy = {
  "/api": { target: "http://127.0.0.1:30104", changeOrigin: false },
};
export default defineConfig({
  plugins: [react(), library()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/zrender/")) return "render-engine";
        },
      },
    },
  },
  server: { host: "127.0.0.1", proxy },
  preview: { host: "127.0.0.1", proxy },
});

import { readFileSync } from "node:fs";
import { documents } from "./src/catalog";

// Only publish reviewed project materials, never the repository root.
function library(): Plugin {
  const paths = new Map<string, string>();
  for (const file of [
    "prototype.html",
    "docs/architecture.html",
    "docs/architecture.pdf",
    "docs/architecture.svg",
  ])
    paths.set(file, file);
  for (const [file] of documents) paths.set("library/" + file, file);
  const read = (file: string) =>
    readFileSync(new URL("../" + file, import.meta.url));
  return {
    name: "project-library",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = paths.get(req.url?.split("?")[0].slice(1) || "");
        if (!file) return next();
        res.setHeader(
          "Content-Type",
          file.endsWith(".html")
            ? "text/html; charset=utf-8"
            : file.endsWith(".pdf")
              ? "application/pdf"
              : file.endsWith(".svg")
                ? "image/svg+xml"
                : "text/plain; charset=utf-8",
        );
        res.end(read(file));
      });
    },
    generateBundle() {
      for (const [fileName, file] of paths)
        this.emitFile({ type: "asset", fileName, source: read(file) });
    },
  };
}
