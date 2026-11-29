// Unit tests for the screens (conventions §4): vitest, co-located *.test.ts(x),
// named for the decision. jsdom stands in for the browser. The integration
// suite against local Supabase is separate (vitest.integration.config.ts).
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: { alias: [{ find: /^@\//, replacement: root }] },
  test: {
    environment: "jsdom",
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", ".next/**", "integration/**"],
    setupFiles: ["./vitest.setup.ts"],
  },
});
