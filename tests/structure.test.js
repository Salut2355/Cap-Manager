"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const serverSource = fs.readFileSync(path.join(root, "server.ts"), "utf8");
const appTsx = fs.readFileSync(path.join(root, "src", "App.tsx"), "utf8");
const mainTsx = fs.readFileSync(path.join(root, "src", "main.tsx"), "utf8");

test("Vite SPA HTML entry mounts React root and declares PWA metadata", () => {
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /<script type="module" src="\/src\/main\.tsx"><\/script>/);
  assert.match(html, /<title>CAP SAVOIR MANAGER<\/title>/);
  assert.match(html, /<link rel="manifest" href="\/manifest\.json">/);
  assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
});

test("local favicon variants exist and are served by server.ts", () => {
  assert.match(html, /<link rel="alternate icon" href="\/favicon\.ico">/);
  assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg">/);
  const ico = fs.readFileSync(path.join(root, "favicon.ico"));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 1);
  assert.equal(ico[6], 32);
  assert.equal(ico[7], 32);
  assert.equal(ico.readUInt32LE(18), 22);
  assert.match(fs.readFileSync(path.join(root, "favicon.svg"), "utf8"), /<svg\b/);
  assert.match(serverSource, /'\/favicon\.ico',\s*'\/favicon\.svg'/);
});

test("all modular backend route files and frontend view files exist cleanly", () => {
  for (const rel of [
    "src/routes/system.ts",
    "src/routes/sync.ts",
    "src/routes/team.ts",
    "src/routes/audit.ts",
    "src/core/abidjan-time.ts",
    "src/core/storage-recovery.ts",
    "src/core/settings-store.ts",
    "src/core/students-store.ts",
    "src/core/attendance-store.ts",
    "src/core/finance-engine.ts",
    "src/core/receipt-printer.ts",
    "src/core/reports-engine.ts",
    "src/core/global-search.ts",
    "src/core/cloud-sync.ts",
    "src/views/DashboardView.tsx",
    "src/views/StudentsView.tsx",
    "src/views/GroupsView.tsx",
    "src/views/AttendanceView.tsx",
    "src/views/OperationsView.tsx",
    "src/views/ProspectsView.tsx",
    "src/views/ReportsView.tsx",
    "src/views/SettingsView.tsx",
  ]) {
    assert.equal(fs.existsSync(path.join(root, rel)), true, `Missing module: ${rel}`);
  }
  assert.match(appTsx, /<AppShell>/);
  assert.match(mainTsx, /serviceWorker\.register\('\/service-worker\.js'\)/);
});

test("server.ts mounts modular API routers and Vite dev middleware without native alerts or window.open", () => {
  assert.match(serverSource, /app\.use\('\/api\/sync', syncRouter\)/);
  assert.match(serverSource, /app\.use\('\/api\/team', teamRouter\)/);
  assert.match(serverSource, /app\.use\('\/api\/audit', auditRouter\)/);
  assert.match(serverSource, /app\.use\('\/api', systemRouter\)/);
  assert.match(serverSource, /createViteServer/);

  for (const dir of ["src/views", "src/components", "src/context", "src/core"]) {
    const absDir = path.join(root, dir);
    for (const file of fs.readdirSync(absDir)) {
      const content = fs.readFileSync(path.join(absDir, file), "utf8");
      assert.doesNotMatch(content, /\bwindow\.open\s*\(/, `Forbidden window.open in ${dir}/${file}`);
      assert.doesNotMatch(content, /\bwindow\.alert\s*\(/, `Forbidden window.alert in ${dir}/${file}`);
      assert.doesNotMatch(content, /\bwindow\.confirm\s*\(/, `Forbidden window.confirm in ${dir}/${file}`);
    }
  }
});
