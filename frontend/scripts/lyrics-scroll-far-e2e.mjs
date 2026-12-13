// Scrolled far from the line playing now: no automatic return, a "Back to now" button
// instead (owner, 2026-12-13; AGENTS.md "Manual scroll"). Against a disposable real
// backend (DEV_LOGIN) whose providers point at backend/tests/fixtures/rooms_provider.py
// (a "wheel" search gets its 24-line song) and the built frontend.
//
// For the now-playing screen (feed) and search play-along, car 1180×800 and phone
// 390×844 × EN/ZH, with the mouse wheel, a mouse drag and a touch drag (phone: touch):
//   (a) a small scroll keeps the line in view → the 5 s snap-back, no button;
//   (b) a far scroll → nothing moves for 8 s, the button shows (without moving the
//       lyrics area or covering the current line's place), a tap on it → back, gone;
//   (c) far, then back into view by hand → the button goes at that rest, snap-back 5 s later;
//   (d, now-playing) far, then a tap on the lyrics → back, the button gone.
// LyricsView must not re-render through any of it (React commit counter, as in
// lyrics-wheel-e2e.mjs).
//
// Env: BASE (required), SHOTS=dir (the button: zh phone, zh car, en car),
//      ONLY=now,search (screens), DEVICES=car-en,car-zh,phone-en,phone-zh
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const base = new URL(process.env.BASE);
assert.equal(base.protocol, "http:");
const url = (path) => new URL(path, base).href;
const SHOTS = process.env.SHOTS;
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : ["now", "search"];
const DEVICES = process.env.DEVICES ? process.env.DEVICES.split(",") : ["car-en", "car-zh", "phone-en", "phone-zh"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SNAP_MS = 5000;
const REST_MS = 150;
// Timers in a loaded NAS container run late by up to ~1 s; the bounds allow for it.
const LATE_MS = 1500;
const BACK = { en: "Back to now", zh: "回到当前" };
const SHOT_SET = new Set(["now-phone-zh", "now-car-zh", "now-car-en", "search-phone-zh", "search-car-zh", "search-car-en"]);

function probe() {
  let previousProps;
  window.lyricRenders = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject: () => 1,
    onCommitFiberRoot(_id, root) {
      const pending = [root.current];
      while (pending.length) {
        const fiber = pending.pop();
        if (fiber.child) pending.push(fiber.child);
        if (fiber.sibling) pending.push(fiber.sibling);
        const props = fiber.memoizedProps;
        if (typeof fiber.type !== "function" || !props?.lines || !props.translationLines || !("showJyutping" in props)) continue;
        if (previousProps !== props) window.lyricRenders++;
        previousProps = props;
        break;
      }
    },
  };
}

const offset = (page) => page.evaluate(() => {
  const t = getComputedStyle(document.querySelector(".lyrics-track")).transform;
  return t && t !== "none" ? new DOMMatrixReadOnly(t).m42 : 0;
});
const renders = (page) => page.evaluate(() => window.lyricRenders);
const backShown = (page) => page.evaluate(() => document.querySelector(".lyrics-back")?.dataset.place ?? null);
const markRest = (page, delay = 0) => page.evaluate((d) => { window.restAt = performance.now() + d; }, delay);
const near = (a, b, tolerance, label) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a} vs ${b}`);

/** Where the clock's line is on screen, in px from the viewport's centre (the highlight may be frozen; this reads the clock's line from the DOM after a return). */
const activeFromCentre = (page) => page.evaluate(() => {
  const vp = document.querySelector(".lyrics-viewport").getBoundingClientRect();
  const el = document.querySelector(".lyrics-line.active");
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.top + r.height / 2 - (vp.top + vp.height / 2);
});

/** The highlighted line's distance from the centre once the track is still: the clock's
 *  own line change (a 450 ms glide) can land in the middle of a measurement. */
async function settledFromCentre(page) {
  let d = null;
  for (let i = 0; i < 12; i++) {
    const before = await offset(page);
    await sleep(120);
    if (Math.abs((await offset(page)) - before) > 0.5) continue;
    d = await activeFromCentre(page);
    if (d !== null && Math.abs(d) <= 15) return d;
  }
  return d;
}

/** ms from `window.restAt` until the track's offset leaves `from`. */
const untilMoves = (page, from, timeout = 12_000) => page.evaluate(({ from, timeout }) => new Promise((resolve, reject) => {
  const start = performance.now();
  const timer = setInterval(() => {
    const t = getComputedStyle(document.querySelector(".lyrics-track")).transform;
    const y = t && t !== "none" ? new DOMMatrixReadOnly(t).m42 : 0;
    if (Math.abs(y - from) > 1) { clearInterval(timer); resolve(performance.now() - window.restAt); }
    else if (performance.now() - start > timeout) { clearInterval(timer); reject(new Error(`offset stayed at ${from}`)); }
  }, 20);
}), { from, timeout });

/** The gestures. `px` > 0 moves the lyrics up (the reader looks further on in the song). */
function gestures(page, phone) {
  const centre = async () => {
    const b = await page.locator(".lyrics-viewport").boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, h: b.height };
  };
  return {
    async wheel(px) {
      const c = await centre();
      await page.mouse.move(c.x, c.y);
      const notch = 120;
      for (let i = 0; i < Math.round(Math.abs(px) / notch); i++) {
        await page.mouse.wheel(0, Math.sign(px) * notch);
        await sleep(60);
      }
      await markRest(page, REST_MS);
      await sleep(REST_MS + 100);
    },
    async mouse(px) {
      const c = await centre();
      const from = c.y + Math.sign(px) * c.h * 0.3;
      await page.mouse.move(c.x, from);
      await page.mouse.down();
      for (let d = 0; d <= Math.abs(px); d += 15) await page.mouse.move(c.x, from - Math.sign(px) * d, { steps: 1 });
      await page.mouse.move(c.x, from - px, { steps: 1 });
      await sleep(200); // hold still before letting go: no fling, at rest on release
      await page.mouse.up();
      await markRest(page);
    },
    async touch(px) {
      const c = await centre();
      const from = c.y + Math.sign(px) * c.h * 0.3;
      const client = await page.context().newCDPSession(page);
      const send = (type, y) => client.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: c.x, y }] });
      await send("touchStart", from);
      for (let d = 10; d <= Math.abs(px); d += 10) await send("touchMove", from - Math.sign(px) * d);
      await send("touchMove", from - px);
      await sleep(200);
      await send("touchEnd", 0);
      await markRest(page);
      await client.detach();
    },
    phone,
  };
}

async function newPage(browser, device, lang) {
  const phone = device === "phone";
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1180, height: 800 },
    locale: lang === "zh" ? "zh-CN" : "en-US",
    isMobile: phone, hasTouch: true, deviceScaleFactor: phone ? 3 : 1,
  });
  await context.addInitScript(probe);
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  return page;
}

async function signIn(page, prefix) {
  const api = async (method, path, data, headers) => {
    const r = await page.context().request.fetch(url(path), { method, data, headers });
    assert.ok(r.ok(), `${method} ${path}: ${r.status()}`);
    return r.json();
  };
  await api("POST", "/api/auth/dev-login", { email: `${prefix}-${randomUUID()}@example.test` });
  await api("PUT", "/api/preferences", { sync_offset_ms: 0, show_translation: false });
  return api;
}

/** Now playing on the feed; `reset()` pushes the song at 30 s again (line 8). */
async function nowScreen(page) {
  const api = await signIn(page, "far-now");
  const { token } = await api("POST", "/api/feed/tokens", { name: "scroll-far e2e" });
  await api("PUT", "/api/now-playing/source", { source: "feed" });
  let lastPush = 0;
  const push = async (position_ms) => {
    await sleep(Math.max(0, lastPush + 700 - Date.now()));
    lastPush = Date.now();
    return api("POST", "/api/feed/v1/now-playing",
      { playing: true, title: "Wheel Of Lanterns", artist: "Paper Boats", duration_ms: 120_000, position_ms },
      { Authorization: `Bearer ${token}` });
  };
  await page.goto(url("/"));
  for (let i = 0; !(await push(30_000)).watching; i++) {
    assert.ok(i < 60, "the lyrics screen never opened its stream");
    await sleep(500);
  }
  return async () => {
    await push(30_000);
    await page.waitForFunction(() => {
      const n = Number(document.querySelector(".lyrics-line.active .lyrics-line-text")?.textContent?.split(" ").at(-1));
      return n >= 8 && n <= 9;
    }, null, { timeout: 30_000 });
    await sleep(600); // the line's glide
  };
}

/** Search play-along; `reset()` taps line 8 (play-along from there). */
async function searchScreen(page) {
  await signIn(page, "far-search");
  await page.goto(url(`/search?${new URLSearchParams({ q: "wheel", song: "netease:303" })}`));
  await page.locator(".lyrics-viewport.static").waitFor();
  await page.locator(".lyrics-line-text").first().waitFor();
  await sleep(500);
  return async () => {
    const line = page.locator(".lyrics-line-text").getByText("Lantern line 8", { exact: true });
    // Bring line 8 near the centre first, by the button or a tap on the lyrics.
    if (await backShown(page)) await page.locator(".lyrics-back").click();
    if (await page.locator(".lyrics-viewport.static").count()) {
      // Static opens at the top: bring line 8 into view by browsing (no anchor) first.
      const b = await page.locator(".lyrics-viewport").boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 120); await sleep(60); }
    }
    await sleep(600);
    await line.click();
    await page.locator(".lyrics-viewport:not(.static)").waitFor();
    await page.locator(".lyrics-line.active .lyrics-line-text").getByText("Lantern line 8", { exact: true }).waitFor({ timeout: 3_000 });
    await sleep(700);
  };
}

async function tapBack(page, phone) {
  const button = page.locator(".lyrics-back");
  if (phone) await button.tap();
  else await button.click();
}

/** (a) small scroll: still in view → no button, snap-back ~5 s after the rest. */
async function small(page, reset, g, label) {
  await reset();
  const before = await renders(page);
  await g.scroll(160);
  const moved = await offset(page);
  await sleep(300);
  assert.equal(await backShown(page), null, `${label} (a): button shown for a small scroll`);
  const after = await untilMoves(page, moved);
  assert.ok(after > SNAP_MS - 100 && after < SNAP_MS + LATE_MS, `${label} (a): snap-back after ${after}`);
  await sleep(700);
  near(await settledFromCentre(page), 0, 15, `${label} (a): back on the current line`);
  assert.equal(await renders(page) - before, 0, `${label} (a): LyricsView re-rendered`);
  return Math.round(after);
}

/** (b) far scroll: no return, the button; a tap on it → back, the button gone. */
async function far(page, reset, g, label, lang, shotName) {
  await reset();
  const box = await page.locator(".lyrics-viewport").boundingBox();
  const before = await renders(page);
  await g.scroll(520);
  await sleep(400); // the button's fade
  const place = await backShown(page);
  assert.equal(place, "above", `${label} (b): button ${place}`);
  const moved = await offset(page);
  const button = page.getByRole("button", { name: BACK[lang], exact: true });
  await button.waitFor({ state: "visible", timeout: 1_000 });
  // No layout shift; the button stays clear of the centre (where the current line returns) and inside the screen.
  assert.deepEqual(await page.locator(".lyrics-viewport").boundingBox(), box, `${label} (b): the lyrics area moved`);
  const b = await button.boundingBox();
  const mid = box.y + box.height / 2;
  assert.ok(b.y > mid + 80, `${label} (b): button top ${b.y} too close to the centre ${mid}`);
  assert.ok(b.height >= 63, `${label} (b): button only ${b.height} px tall`);
  assert.ok(b.x >= 0 && b.x + b.width <= (page.viewportSize().width), `${label} (b): button off screen`);
  assert.ok(b.y + b.height <= box.y + box.height, `${label} (b): button below the lyrics area`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.ok(!overflow, `${label} (b): sideways overflow`);
  if (SHOTS && SHOT_SET.has(shotName)) {
    await page.screenshot({ path: `${SHOTS}/${shotName}.png`, animations: "disabled" });
  }
  await sleep(8_000);
  near(await offset(page), moved, 1, `${label} (b): moved by itself`);
  assert.equal(await backShown(page), "above", `${label} (b): button gone by itself`);
  const t0 = Date.now();
  await tapBack(page, g.phone);
  await sleep(800);
  assert.equal(await backShown(page), null, `${label} (b): button still shown after the tap`);
  near(await settledFromCentre(page), 0, 15, `${label} (b): not back on the current line`);
  assert.equal(await renders(page) - before, 0, `${label} (b): LyricsView re-rendered`);
  return Date.now() - t0;
}

/** (c) far, then back into view by hand: the button goes at that rest, snap-back 5 s later. */
async function farThenBack(page, reset, g, label) {
  await reset();
  const before = await renders(page);
  await g.scroll(-520); // back in the song: the button points down
  await sleep(400);
  assert.equal(await backShown(page), "below", `${label} (c): no button after the far scroll`);
  await sleep(1_500);
  await g.scroll(440);
  await sleep(300);
  assert.equal(await backShown(page), null, `${label} (c): button still shown with the line in view`);
  const moved = await offset(page);
  const after = await untilMoves(page, moved);
  assert.ok(after > SNAP_MS - 100 && after < SNAP_MS + LATE_MS, `${label} (c): snap-back after ${after}`);
  await sleep(700);
  near(await settledFromCentre(page), 0, 15, `${label} (c): back on the current line`);
  assert.equal(await renders(page) - before, 0, `${label} (c): LyricsView re-rendered`);
  return Math.round(after);
}

/** (d) far, then a tap on the lyrics: back, the button gone (now-playing; in search a tap re-anchors). */
async function farThenTap(page, reset, g, label) {
  await reset();
  await g.scroll(520);
  await sleep(400);
  assert.equal(await backShown(page), "above", `${label} (d): no button`);
  const vp = await page.locator(".lyrics-viewport").boundingBox();
  if (g.phone) await page.touchscreen.tap(vp.x + vp.width / 2, vp.y + vp.height / 2);
  else await page.mouse.click(vp.x + vp.width / 2, vp.y + vp.height / 2);
  await sleep(800);
  assert.equal(await backShown(page), null, `${label} (d): button still shown after a tap on the lyrics`);
  near(await settledFromCentre(page), 0, 15, `${label} (d): not back on the current line`);
}

const results = [];
const browser = await chromium.launch();
try {
  for (const screen of ONLY) {
    for (const deviceLang of DEVICES) {
      const [device, lang] = deviceLang.split("-");
      const phone = device === "phone";
      const page = await newPage(browser, device, lang);
      const reset = screen === "now" ? await nowScreen(page) : await searchScreen(page);
      const all = gestures(page, phone);
      // Phones: touch (mobile emulation delivers no wheel events, and phones have none); car: all three.
      const methods = phone ? ["touch"] : ["wheel", "mouse", "touch"];
      for (const method of methods) {
        const label = `${screen} ${device}-${lang} ${method}`;
        const g = {
          // Every gesture must really move the lyrics, or (a) would pass by doing nothing.
          scroll: async (px) => {
            const from = await offset(page);
            await all[method](px);
            const by = from - (await offset(page));
            assert.ok(Math.abs(by - px) < Math.abs(px) * 0.35 + 10, `${label}: asked ${px} px, moved ${by}`);
          },
          phone: phone && method === "touch",
        };
        const a = await small(page, reset, g, label);
        const tapMs = await far(page, reset, g, label, lang, method === methods[0] ? `${screen}-${device}-${lang}` : null);
        const c = await farThenBack(page, reset, g, label);
        if (screen === "now" && method === methods[0]) await farThenTap(page, reset, g, label);
        const line = `${label}: (a) snap-back ${a} ms after the rest; (b) no return for 8 s, button → back; (c) snap-back ${c} ms after the second rest`;
        console.log(line);
        results.push(line);
        void tapMs;
      }
      assert.deepEqual(page.errors, []);
      await page.context().close();
    }
  }
  console.log(`scroll far: all ok (${results.length} runs)`);
} finally {
  await browser.close();
}
