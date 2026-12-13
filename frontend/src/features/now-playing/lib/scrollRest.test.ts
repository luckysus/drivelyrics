import { describe, expect, it } from "vitest";
import { linePlace } from "./scrollRest";

describe("linePlace", () => {
  const h = 600; // visible band: 60..540 from the top

  it("a centred line is in view", () => {
    expect(linePlace(1000, -1000, h)).toBe("in");
  });

  it("a small scroll keeps the line in view", () => {
    expect(linePlace(1000, -1000 + 200, h)).toBe("in"); // 200 px lower: y = 500
    expect(linePlace(1000, -1000 - 200, h)).toBe("in"); // 200 px higher: y = 100
  });

  it("the line scrolled into the faded edges counts as gone", () => {
    expect(linePlace(1000, -1000 + 250, h)).toBe("below"); // y = 550
    expect(linePlace(1000, -1000 - 250, h)).toBe("above"); // y = 50
  });

  it("the band's edges themselves are still in view", () => {
    expect(linePlace(0, 240, h)).toBe("in"); // y = 540
    expect(linePlace(0, -240, h)).toBe("in"); // y = 60
  });

  it("far away, either way", () => {
    expect(linePlace(4000, -400, h)).toBe("below");
    expect(linePlace(100, -4000, h)).toBe("above");
  });
});
