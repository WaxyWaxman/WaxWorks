// E-01 U M1's integration suite against local Supabase (A-126's stack): not part
// of `pnpm test`, whose CI job starts no Supabase. One file at a time.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));
// The suite runs server modules as the server would: `server-only` resolves to
// its react-server export (empty), as Next resolves it for a Server Action.
const serverOnly = fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url));

export default defineConfig({
  resolve: { alias: [{ find: /^@\//, replacement: root }, { find: /^server-only$/, replacement: serverOnly }] },
  test: {
    environment: "node",
    include: ["integration/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
});
