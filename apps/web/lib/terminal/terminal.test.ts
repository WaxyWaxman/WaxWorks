import { describe, expect, it } from "vitest";
import { makeWorld, recording } from "@/test-support/world";
import { memoryStorage } from "@/test-support/deps";
import { readTerminal, registerTerminal } from "./terminal";

describe("E-01 d2 — a terminal is a browser session on a device; it keeps a till name of its own", () => {
  it("E-01 d2 — terminal_register is called once per terminal, with its name", async () => {
    const w = await makeWorld();
    const rec = recording(w.storeClient);
    const storage = memoryStorage();
    expect(readTerminal(storage, w.storeA)).toBeNull();

    const t = await registerTerminal(rec.client, storage, w.storeA, { initials: "MM", name: "Till 2" });
    expect(t.name).toBe("Till 2");
    expect(rec.calls).toEqual([{ fn: "terminal_register", args: expect.objectContaining({ p_actor_initials: "MM", p_name: "Till 2" }) }]);

    // Read back, never registered twice.
    expect(readTerminal(storage, w.storeA)).toEqual(t);
    expect(rec.calls).toHaveLength(1);
    expect(w.fake.inspect().terminals.filter((x) => x.name === "Till 2")).toHaveLength(1);
  });

  it("E-01 d2 — two browsers are two terminals: each storage keeps its own", async () => {
    const w = await makeWorld();
    const one = memoryStorage();
    const two = memoryStorage();
    const a = await registerTerminal(w.storeClient, one, w.storeA, { initials: "JD", name: "Till 2" });
    expect(readTerminal(two, w.storeA)).toBeNull();
    const b = await registerTerminal(w.storeClient, two, w.storeA, { initials: "JD", name: "Till 3" });
    expect(a.terminal_id).not.toBe(b.terminal_id);
    expect(readTerminal(one, w.storeA)?.name).toBe("Till 2");
  });

  it("E-01 d24 — a terminal is kept per Store: another Store's store session on this browser has none", async () => {
    const w = await makeWorld();
    const s = memoryStorage();
    await registerTerminal(w.storeClient, s, w.storeA, { initials: "JD", name: "Till 2" });
    expect(readTerminal(s, w.storeB)).toBeNull();
  });
});
