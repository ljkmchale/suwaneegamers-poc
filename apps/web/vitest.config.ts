import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    globalSetup: ["./vitest.global-setup.ts"],
    // brain-tools tests use node:test and run through `node --test` (see package.json).
    exclude: [...configDefaults.exclude, "brain-tools/**"],
    setupFiles: ["./vitest.setup.ts"],
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "."),
      "server-only": resolve(__dirname, "vitest.server-only-stub.ts"),
    },
  },
});
