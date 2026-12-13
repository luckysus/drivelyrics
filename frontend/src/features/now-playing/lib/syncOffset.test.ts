import { describe, expect, it } from "vitest";
import { alignOffset, formatOffset, stepOffset, TRACK_SYNC_LIMIT_MS } from "./syncOffset";

describe("formatOffset", () => {
  it("shows tenths with one decimal, quarters and 50 ms steps with two, a real minus", () => {
    expect(formatOffset(0)).toBe("0 s");
    expect(formatOffset(500)).toBe("+0.5 s");
    expect(formatOffset(-250)).toBe("−0.25 s");
    expect(formatOffset(1750)).toBe("+1.75 s");
    expect(formatOffset(-3000)).toBe("−3.0 s");
    expect(formatOffset(800)).toBe("+0.8 s");
    expect(formatOffset(-1350)).toBe("−1.35 s");
    expect(formatOffset(12_300)).toBe("+12.3 s");
  });
});

describe("stepOffset", () => {
  it("moves a quarter second and stays within ±3 s", () => {
    expect(stepOffset(0, 1)).toBe(250);
    expect(stepOffset(0, -1)).toBe(-250);
    expect(stepOffset(3000, 1)).toBe(3000);
    expect(stepOffset(-3000, -1)).toBe(-3000);
  });

  it("takes a song's wider range, keeping an aligned 50 ms remainder", () => {
    expect(stepOffset(850, 1, TRACK_SYNC_LIMIT_MS)).toBe(1100);
    expect(stepOffset(3000, 1, TRACK_SYNC_LIMIT_MS)).toBe(3250);
    expect(stepOffset(29_900, 1, TRACK_SYNC_LIMIT_MS)).toBe(30_000);
  });
});

describe("alignOffset", () => {
  it("makes the tapped line start now: cue − position − global, to 50 ms", () => {
    // Line at 20 s tapped while playback says 18.83 s: lines must come 1.17 s earlier → 1.15.
    expect(alignOffset(20_000, 18_830, 0)).toBe(1150);
    expect(alignOffset(20_000, 18_820, 0)).toBe(1200);
    // Lyrics run ahead of the song: later (negative).
    expect(alignOffset(20_000, 21_510, 0)).toBe(-1500);
  });

  it("leaves the global offset (device latency) where it is", () => {
    // Global +0.5 s already applied; the song only needs the rest.
    expect(alignOffset(20_000, 18_830, 500)).toBe(650);
    // Exactly in time with the global alone: no song offset (and not −0).
    expect(Object.is(alignOffset(20_000, 19_500, 500), 0)).toBe(true);
    expect(Object.is(alignOffset(20_000, 19_990, 0), 0)).toBe(true);
  });

  it("keeps within ±30 s", () => {
    expect(alignOffset(100_000, 10_000, 0)).toBe(30_000);
    expect(alignOffset(0, 50_000, 0)).toBe(-30_000);
  });
});
