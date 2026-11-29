"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const abidjanTimeSource = fs.readFileSync(path.join(root, "js", "abidjan-time.js"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");

function loadAbidjanTime() {
  const context = vm.createContext({
    Intl,
    Date,
    Number,
    String,
    Math,
    Object,
    setInterval: () => 0,
    clearInterval: () => {},
    console
  });
  vm.runInContext(`${abidjanTimeSource}\nglobalThis.__AbidjanTime = AbidjanTime;`, context, {
    filename: "abidjan-time.js"
  });
  return context.__AbidjanTime;
}

test("AbidjanTime enforces Africa/Abidjan UTC+0, fr-CI, JJ-MM-AAAA, 24h HH:mm and XOF/FCFA", () => {
  const prevTz = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const time = loadAbidjanTime();

    assert.equal(time.COUNTRY, "Côte d'Ivoire");
    assert.equal(time.TIME_ZONE, "Africa/Abidjan");
    assert.equal(time.LOCALE, "fr-CI");
    assert.equal(time.DATE_FORMAT, "JJ-MM-AAAA");
    assert.equal(time.TIME_FORMAT, "HH:mm");
    assert.equal(time.CURRENCY_CODE, "XOF");
    assert.equal(time.CURRENCY_LABEL, "FCFA");

    // 2026-11-28T23:45:00Z is 28-11-2026 23:45 in Abidjan (even when NY is still earlier)
    assert.equal(time.formatDate("2026-11-28"), "28-11-2026");
    assert.equal(time.formatDate("2026-11-28T23:45:00.000Z"), "28-11-2026");
    assert.equal(time.formatTime("2026-11-28T23:45:00.000Z"), "23:45");
    assert.equal(time.formatDateTime("2026-11-28T23:45:00.000Z"), "28-11-2026 23:45");
    assert.equal(time.formatDateTime("2026-11-28T00:05:00.000Z"), "28-11-2026 00:05");

    // Weekday calculation in UTC+0 regardless of host timezone
    assert.equal(time.getDayOfWeek("2026-11-01"), 0); // Dimanche
    assert.equal(time.getDayOfWeek("2026-11-02"), 1); // Lundi
    assert.equal(time.getDayOfWeek("2026-11-07"), 6); // Samedi

    // Server time offset corrects an inaccurate device clock
    const targetIso = "2028-04-10T15:32:00.000Z";
    time.syncFromTimestamp(Date.parse(targetIso), 0);
    assert.equal(time.todayDate(), "2028-04-10");
    assert.match(time.formatHeaderClock(), /10-04-2028 · 15:32/);
    assert.match(time.formatMoney(15000), /15[\s\u00a0\u202f]000 FCFA/);
  } finally {
    if (prevTz === undefined) delete process.env.TZ;
    else process.env.TZ = prevTz;
  }
});

test("mobile navigation covers all 8 domains cleanly via 4 direct items + Plus sheet without duplication", () => {
  const bottomBar = html.match(/<nav class="mobile-nav"[\s\S]*?<\/nav>/)?.[0] || "";
  const moreSheet = html.match(/<section class="mobile-more-sheet"[\s\S]*?<\/section>/)?.[0] || "";
  const tabletNav = html.match(/<nav class="tablet-nav"[\s\S]*?<\/nav>/)?.[0] || "";
  assert.ok(bottomBar);
  assert.ok(moreSheet);
  assert.ok(tabletNav);

  const bottomViews = [...bottomBar.matchAll(/data-view="([^"]+)"/g)].map(m => m[1]);
  const morePrimaryViews = [...moreSheet.matchAll(/class="mobile-more-item"\s+data-view="([^"]+)"/g)].map(m => m[1]);
  const tabletViews = [...tabletNav.matchAll(/data-view="([^"]+)"/g)].map(m => m[1]);

  assert.deepEqual(bottomViews, ["dashboard", "students", "attendance", "operations"]);
  assert.match(bottomBar, /id="mobile-more-trigger"/);
  assert.deepEqual(morePrimaryViews, ["groups", "prospects", "reports", "settings"]);
  assert.deepEqual(morePrimaryViews.filter(v => bottomViews.includes(v)), []);
  assert.deepEqual(tabletViews, ["dashboard", "students", "groups", "attendance", "operations", "prospects", "reports", "settings"]);
});
