import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const here = path.dirname(fileURLToPath(import.meta.url));

// Builds the companion screens (shared with the web app in ../src) into a native
// Android app. The platform module is swapped for the Capacitor implementation.
export default defineConfig({
  root: here,
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: "@/components/companion/platform", replacement: path.resolve(here, "src/platform.native.ts") },
      { find: /^@\//, replacement: path.resolve(here, "../src") + "/" },
    ],
  },
  define: { "process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV ?? "production") },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
});
