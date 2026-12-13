// Time-to-lyrics on a Spotify track change, with and without the next-track prefetch.
// Against `backend/scripts/prefetch_bench.py` (fake Spotify + a NetEase-like provider
// with production's measured latency) behind a Vite preview proxying /api to it.
// Run once against a backend started with --no-prefetch and once without it; each run
// prints per-track times and the Spotify requests the backend made.
//
// Measured per track change: from the now-playing snapshot with the new track arriving
// at the browser (EventSource "now-playing" event) to its first lyric line in the DOM.
// Env: BASE (preview URL), TRACKS (changes, default 8), DWELL_S (seconds each track
// plays before the next, default 25 — the bench's real 4 s poll and 10 s queue gap
// apply), EMAIL.
import { chromium } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:16471";
const TRACKS = Number(process.env.TRACKS ?? 8);
const DWELL_S = Number(process.env.DWELL_S ?? 25);
const EMAIL = process.env.EMAIL ?? `bench-${Date.now()}@example.com`;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1180, height: 800 } });
await context.addInitScript(() => {
  window.__arrivals = [];
  window.__seen = {};
  const Real = window.EventSource;
  window.EventSource = class extends Real {
    constructor(...a) {
      super(...a);
      this.addEventListener("now-playing", (e) => {
        try {
          window.__arrivals.push({ t: performance.now(), track: JSON.parse(e.data).track_id });
        } catch {
          /* not ours */
        }
      });
    }
  };
  new MutationObserver(() => {
    for (const el of document.querySelectorAll(".lyrics-line-text")) {
      const m = /\(track (\d+)\)/.exec(el.textContent ?? "");
      if (m && window.__seen[m[1]] === undefined) window.__seen[m[1]] = performance.now();
    }
  }).observe(document, { childList: true, subtree: true, characterData: true });
});
const page = await context.newPage();
const post = async (path, data) => {
  const r = await context.request.post(`${BASE}${path}`, { data, headers: { Origin: BASE } });
  if (!r.ok()) throw new Error(`${path}: ${r.status()} ${await r.text()}`);
  return r.json();
};

await post("/api/auth/dev-login", { email: EMAIL });
await post("/api/__bench/link", {});
await post("/api/__bench/play", { i: 0 });
const startedAt = Date.now();
await page.goto(`${BASE}/`);
await page.waitForFunction(() => window.__seen["0"] !== undefined, null, { timeout: 30_000 });

const results = [];
const measure = async (i) => {
  await page.waitForFunction(
    (i) => window.__seen[String(i)] !== undefined && window.__arrivals.some((a) => a.track === `bench${String(i).padStart(2, "0")}`),
    i,
    { timeout: 30_000, polling: 50 },
  );
  return page.evaluate((i) => {
    const id = `bench${String(i).padStart(2, "0")}`;
    const arrival = window.__arrivals.find((a) => a.track === id).t;
    return Math.round(window.__seen[String(i)] - arrival);
  }, i);
};
results.push({ track: 0, ms: await measure(0) });
for (let i = 1; i <= TRACKS; i++) {
  await page.waitForTimeout(DWELL_S * 1000);
  await post("/api/__bench/play", { i });
  results.push({ track: i, ms: await measure(i) });
  console.log(`track ${i}: ${results.at(-1).ms} ms`);
}
const elapsedH = (Date.now() - startedAt) / 3_600_000;
const stats = await (await context.request.get(`${BASE}/api/__bench/stats`)).json();
const changes = results.slice(1).map((r) => r.ms).sort((a, b) => a - b);
const median = changes[Math.floor(changes.length / 2)];
const perHour = Object.fromEntries(Object.entries(stats.spotify).map(([k, v]) => [k, Math.round(v / elapsedH)]));
console.log(
  JSON.stringify(
    {
      prefetch: stats.prefetch,
      first_track_ms: results[0].ms,
      track_changes_ms: changes,
      median_ms: median,
      max_ms: changes.at(-1),
      run_minutes: +(elapsedH * 60).toFixed(1),
      spotify_requests: stats.spotify,
      spotify_requests_per_hour: perHour,
      providers: stats.providers,
      lyrics_counters: stats.lyrics_counters,
      poller_counters: stats.poller_counters,
    },
    null,
    2,
  ),
);
await browser.close();
