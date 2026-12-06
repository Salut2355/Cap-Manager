"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const abidjanTime = require("../src/core/abidjan-time.ts");
const root = path.resolve(__dirname, "..");
const shellSource = fs.readFileSync(path.join(root, "src", "components", "AppShell.tsx"), "utf8");

test("AbidjanTime enforces Africa/Abidjan UTC+0, fr-CI, JJ-MM-AAAA, 24h HH:mm and XOF/FCFA", () => {
  const prevTz = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";

    assert.equal(abidjanTime.COUNTRY, "Côte d'Ivoire");
    assert.equal(abidjanTime.TIME_ZONE, "Africa/Abidjan");
    assert.equal(abidjanTime.LOCALE, "fr-CI");
    assert.equal(abidjanTime.DATE_FORMAT, "JJ-MM-AAAA");
    assert.equal(abidjanTime.TIME_FORMAT, "HH:mm");
    assert.equal(abidjanTime.CURRENCY_CODE, "XOF");
    assert.equal(abidjanTime.CURRENCY_LABEL, "FCFA");

    // 2026-11-28T23:45:00Z is 28-11-2026 23:45 in Abidjan (even when NY is earlier)
    assert.equal(abidjanTime.formatDate("2026-11-28"), "28-11-2026");
    assert.equal(abidjanTime.formatDate("2026-11-28T23:45:00.000Z"), "28-11-2026");
    assert.equal(abidjanTime.formatTime("2026-11-28T23:45:00.000Z"), "23:45");
    assert.equal(abidjanTime.formatDateTime("2026-11-28T23:45:00.000Z"), "28-11-2026 23:45");
    assert.equal(abidjanTime.formatDateTime("2026-11-28T00:05:00.000Z"), "28-11-2026 00:05");

    // Weekday calculation in UTC+0 regardless of host timezone
    assert.equal(abidjanTime.getDayOfWeek("2026-11-01"), 0); // Dimanche
    assert.equal(abidjanTime.getDayOfWeek("2026-11-02"), 1); // Lundi
    assert.equal(abidjanTime.getDayOfWeek("2026-11-07"), 6); // Samedi

    // Server time offset corrects an inaccurate device clock
    const targetIso = "2028-04-10T15:32:00.000Z";
    abidjanTime.syncFromTimestamp(Date.parse(targetIso), 0);
    assert.equal(abidjanTime.todayDate(), "2028-04-10");
    assert.match(abidjanTime.formatHeaderClock(), /10-04-2028 · 15:32/);
    assert.match(abidjanTime.formatMoney(15000), /15[\s\u00a0\u202f]000 FCFA/);
  } finally {
    abidjanTime.syncFromTimestamp(Date.now(), 0);
    if (prevTz === undefined) delete process.env.TZ;
    else process.env.TZ = prevTz;
  }
});

test("AppShell mobile navigation exposes 5 compact bottom slots and full domain coverage", () => {
  assert.match(shellSource, /aria-label="Navigation mobile"/);
  assert.match(shellSource, /grid-cols-5 h-14 pb-safe/);
  assert.match(shellSource, /<span>Plus<\/span>/);
  for (const domain of ["dashboard", "students", "groups", "attendance", "operations", "prospects", "reports", "settings"]) {
    assert.match(shellSource, new RegExp(`id:\\s*'${domain}'`));
  }
});
