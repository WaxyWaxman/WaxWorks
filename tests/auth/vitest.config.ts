// A-126 — the integration suite against local Supabase Auth. Run with
// `pnpm test:auth` after `supabase start`; it is NOT part of `pnpm test`, whose
// CI job starts no Supabase. One file at a time: the suites share one database.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// A suite that calls A-91's own port (apps/web/lib/supabase/service.ts,
// `authAdminOver`) runs that server module as a Server Action would: `server-only`
// resolves to its react-server export (empty), as Next resolves it and as
// apps/web/vitest.integration.config.mts does (M1-e2e-sign-in finding 7).
const serverOnly = fileURLToPath(new URL("../../apps/web/node_modules/server-only/empty.js", import.meta.url));

export default defineConfig({
  resolve: { alias: [{ find: /^server-only$/, replacement: serverOnly }] },
  test: {
    include: ["tests/auth/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
