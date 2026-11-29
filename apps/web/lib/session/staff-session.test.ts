import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LAPSE_SECONDS, StaffSession } from "./staff-session";
import type { Actor } from "./actor";

const jo: Actor = { user_id: "u-jo", display_name: "Jo Doe", role: "employee", initials: "JD" };
const remy: Actor = { user_id: "u-remy", display_name: "Remy Delacroix", role: "employee", initials: "RD" };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("E-01 d1 — terminals are shared; sessions are per-User, opened on a terminal", () => {
  it("E-01 d2 — two independent client states hold independent staff sessions", () => {
    const counter = new StaffSession();
    const desk = new StaffSession();
    counter.open(jo);
    desk.open(remy);
    expect(counter.actor?.display_name).toBe("Jo Doe");
    expect(desk.actor?.display_name).toBe("Remy Delacroix");
    counter.end("signed_out");
    expect(counter.actor).toBeNull();
    expect(desk.actor?.display_name).toBe("Remy Delacroix");
  });
});

describe("M-06 d45 — the session lapse is a store setting defaulting to 5 minutes, measuring inactivity (A-50, A-88)", () => {
  it("M-06 d45 — default 300 s when the Store's setting is unset", () => {
    const s = new StaffSession({ lapseSeconds: null });
    expect(DEFAULT_LAPSE_SECONDS).toBe(300);
    expect(s.lapseSeconds).toBe(300);
    s.open(jo);
    vi.advanceTimersByTime(299_000);
    expect(s.actor).not.toBeNull();
    vi.advanceTimersByTime(1_000);
    expect(s.actor).toBeNull();
    expect(s.endedReason).toBe("lapsed");
  });

  it("M-06 d45 — idle past the Store's setting ends the staff session", () => {
    const s = new StaffSession({ lapseSeconds: 60 });
    s.open(jo);
    vi.advanceTimersByTime(60_000);
    expect(s.actor).toBeNull();
  });

  it("M-06 d45 — activity resets the timer: an hour of continuous work never lapses", () => {
    const s = new StaffSession({ lapseSeconds: 60 });
    s.open(jo);
    for (let i = 0; i < 60; i++) {
      vi.advanceTimersByTime(59_000);
      s.activity();
    }
    expect(s.actor?.display_name).toBe("Jo Doe");
    vi.advanceTimersByTime(60_000);
    expect(s.actor).toBeNull();
  });

  it("M-06 d45 — a changed setting is applied from the next activity", () => {
    const s = new StaffSession({ lapseSeconds: 60 });
    s.open(jo);
    s.setLapseSeconds(120);
    s.activity();
    vi.advanceTimersByTime(119_000);
    expect(s.actor).not.toBeNull();
    vi.advanceTimersByTime(1_000);
    expect(s.actor).toBeNull();
  });
});

describe("E-01 d13 — the session-lapse setting takes no maximum", () => {
  it("E-01 d13 — a value of 3 600 s is honoured as read", () => {
    const s = new StaffSession({ lapseSeconds: 3_600 });
    expect(s.lapseSeconds).toBe(3_600);
    s.open(jo);
    vi.advanceTimersByTime(3_599_000);
    expect(s.actor).not.toBeNull();
    vi.advanceTimersByTime(1_000);
    expect(s.actor).toBeNull();
  });

  it("E-01 d13 — nothing caps a longer value either", () => {
    const s = new StaffSession({ lapseSeconds: 86_400 });
    expect(s.lapseSeconds).toBe(86_400);
  });
});

describe("E-01 d10 — an Open Sale suppresses the lapse on its terminal", () => {
  it("E-01 d10 — with suppression on, idle past the setting does not end the session", () => {
    const s = new StaffSession({ lapseSeconds: 60 });
    s.open(jo);
    s.setSuppressed(true);
    vi.advanceTimersByTime(10 * 60_000);
    expect(s.actor?.display_name).toBe("Jo Doe");
  });

  it("E-01 d10 — lifting suppression starts the inactivity period again from then", () => {
    const s = new StaffSession({ lapseSeconds: 60 });
    s.open(jo);
    s.setSuppressed(true);
    vi.advanceTimersByTime(10 * 60_000);
    s.setSuppressed(false);
    vi.advanceTimersByTime(59_000);
    expect(s.actor).not.toBeNull();
    vi.advanceTimersByTime(1_000);
    expect(s.actor).toBeNull();
  });
});

describe("E-01 d5 — a lapsed session must never silently reattribute actions to the previous Employee (E-01 Requirements)", () => {
  it("E-01 d5 — after expiry the session holds no actor and tells its subscribers", () => {
    const s = new StaffSession({ lapseSeconds: 60 });
    const seen: (string | null)[] = [];
    s.subscribe(() => seen.push(s.actor?.user_id ?? null));
    s.open(jo);
    vi.advanceTimersByTime(60_000);
    expect(s.actor).toBeNull();
    expect(seen).toEqual(["u-jo", null]);
  });
});
