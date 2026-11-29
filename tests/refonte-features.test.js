"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "css", "style.css"), "utf8");
const appSource = fs.readFileSync(path.join(root, "js", "app.js"), "utf8");
const studentsSource = fs.readFileSync(path.join(root, "js", "students.js"), "utf8");
const attendanceSource = fs.readFileSync(path.join(root, "js", "attendance.js"), "utf8");
const globalSearchSource = fs.readFileSync(path.join(root, "js", "global-search.js"), "utf8");
const abidjanTimeSource = fs.readFileSync(path.join(root, "js", "abidjan-time.js"), "utf8");

test("validated design palette, backdrop-filter fallback, and disabled/loading CSS states are present", () => {
  for (const hex of [
    "#172B46",
    "#29445F",
    "#F5F4F0",
    "#F28A45",
    "#27856F",
    "#DCE8F0",
    "#E9E5F2",
    "#C94F55",
    "#D99A32",
    "#64748B"
  ]) {
    assert.ok(css.includes(hex), `Missing validated palette token ${hex}`);
  }
  assert.match(css, /@supports\s*\(backdrop-filter:\s*blur\(12px\)\)/);
  assert.match(css, /button:disabled/);
  assert.match(css, /\[aria-busy="true"\]/);
});

test("attendance statuses pair every status with a distinct non-color symbol", () => {
  for (const symbol of ["✓ Présent", "◷ En retard", "ⓘ Absence justifiée", "✕ Absence non justifiée"]) {
    assert.ok(attendanceSource.includes(symbol), `Missing non-color status label: ${symbol}`);
  }
});

test("dashboard, connectivity notice, and global search UI hooks exist in index.html and app.js", () => {
  assert.match(html, /id="connection-status-banner"/);
  assert.match(html, /id="global-search-dialog"/);
  assert.match(html, /id="global-search-input"/);
  assert.match(html, /src="\/js\/global-search\.js"/);
  assert.match(appSource, /initConnectivityMonitor/);
  assert.match(appSource, /Montants restant à payer/);
  assert.match(appSource, /Cumul à ce jour/);
  assert.match(appSource, /initPwaInstall/);
});

test("GlobalSearch queries students, groups, prospects, payments/receipts, expenses, refunds, and inflows", () => {
  const context = vm.createContext({
    Intl, Date, Number, String, Math, Object, Array, Map, Set, JSON,
    document: {
      querySelectorAll: () => [],
      getElementById: () => null
    },
    StudentManager: {
      getAll: () => [
        { id: "stu-1", name: "Kouadio Aya", parent: "Kouadio Marc", phone: "0701020304", level: "CM2", group: "G1", archived: false }
      ]
    },
    SettingsManager: {
      getGroups: () => [
        { id: "G1", name: "G1", aliases: [], days: [0, 3, 6], hours: "16 h–18 h", active: true }
      ],
      formatGroupDays: () => "Mercredi, samedi et dimanche"
    },
    OperationsManager: {
      getAll: () => ({
        prospects: [{ id: "pr-1", name: "Bamba Fatou", phone: "0506070809", level: "6e", group: "G2", status: "À contacter" }],
        payments: [{ id: "abcd1234-5678", studentId: "stu-1", studentName: "Kouadio Aya", amount: 5000, date: "2026-11-20", method: "Wave", reference: "WV-9988", paperReceipt: "042" }],
        expenses: [{ id: "exp-1", label: "Achat marqueurs", category: "Fournitures", amount: 2500, date: "2026-11-21", method: "Espèces" }],
        refunds: [{ id: "ref-1", studentName: "Kouadio Aya", amount: 1000, date: "2026-11-22", reason: "Erreur de saisie" }],
        inflows: [{ id: "inf-1", label: "Vente annales", source: "Parents", amount: 3000, date: "2026-11-23" }]
      })
    }
  });

  vm.runInContext(`${abidjanTimeSource}\n${globalSearchSource}\nglobalThis.__GS = GlobalSearch;`, context);
  const gs = context.__GS;

  assert.equal(gs.queryAll("").length, 0);
  assert.ok(gs.queryAll("0701020304").some(r => r.type === "Élève" && r.title === "Kouadio Aya"));
  assert.ok(gs.queryAll("mercredi").some(r => r.type === "Groupe" && r.title === "G1"));
  assert.ok(gs.queryAll("Fatou").some(r => r.type === "Prospect"));
  assert.ok(gs.queryAll("DIG-abcd1234").some(r => r.type === "Paiement / Reçu"));
  assert.ok(gs.queryAll("WV-9988").some(r => r.type === "Paiement / Reçu"));
  assert.ok(gs.queryAll("042").some(r => r.type === "Paiement / Reçu"));
  assert.ok(gs.queryAll("marqueurs").some(r => r.type === "Dépense"));
  assert.ok(gs.queryAll("Erreur de saisie").some(r => r.type === "Remboursement"));
  assert.ok(gs.queryAll("annales").some(r => r.type === "Autre recette"));
});

test("StudentManager tracks groupHistory on creation and transfers without modifying startDate", async () => {
  const storage = new Map();
  let seq = 0;
  const context = vm.createContext({
    Intl, Date, Number, String, Math, Object, Array, Map, Set, JSON, Promise,
    crypto: { randomUUID: () => `stu-uuid-${++seq}` },
    navigator: { locks: { request: async (_name, fn) => fn() } },
    localStorage: {
      getItem: key => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, val) => storage.set(key, String(val))
    },
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    },
    console
  });

  vm.runInContext(`${abidjanTimeSource}\nAbidjanTime.syncFromTimestamp(Date.parse("2026-11-28T12:00:00Z"), 0);\n${studentsSource}\nglobalThis.__SM = StudentManager;`, context);
  const sm = context.__SM;

  await sm.add({
    name: "Touré Ibrahim",
    level: "5e",
    parent: "Touré Aminata",
    phone: "0102030405",
    group: "G1",
    startDate: "2026-10-05",
    registrationExempted: false
  });

  let all = sm.getAll();
  assert.equal(all.length, 1);
  assert.equal(all[0].groupHistory.length, 1);
  assert.deepEqual(all[0].groupHistory[0].group, "G1");
  assert.equal(all[0].groupHistory[0].effectiveFrom, "2026-10-05");

  await sm.setGroup(all[0].id, "G2");
  all = sm.getAll();
  assert.equal(all[0].group, "G2");
  assert.equal(all[0].startDate, "2026-10-05");
  assert.equal(all[0].groupHistory.length, 2);
  assert.equal(all[0].groupHistory[1].previousGroup, "G1");
  assert.equal(all[0].groupHistory[1].group, "G2");
  assert.equal(all[0].groupHistory[1].effectiveFrom, "2026-11-28");
});

test("Cloud SQL schema and sync module preserve student groupHistory", () => {
  const schemaSource = fs.readFileSync(path.join(root, "src", "db", "schema.ts"), "utf8");
  const syncSource = fs.readFileSync(path.join(root, "src", "db", "sync.ts"), "utf8");
  assert.match(schemaSource, /groupHistory:\s*jsonb\('group_history'\)/);
  assert.match(syncSource, /groupHistory:/);
  assert.ok((syncSource.match(/groupHistory:/g) || []).length >= 2, "Expected groupHistory mapping in both getUserSnapshot and replaceUserSnapshot");
});

test("CloudSync and App connectivity banner expose honest offline/pending/error states", () => {
  const cloudSyncSource = fs.readFileSync(path.join(root, "src", "client", "cloud-sync.ts"), "utf8");
  assert.match(cloudSyncSource, /cap-savoir-cloud-pending-v1/);
  assert.match(cloudSyncSource, /cap-savoir:sync-status/);
  assert.match(cloudSyncSource, /window\.addEventListener\('online'/);
  assert.match(cloudSyncSource, /getStatus/);
  assert.match(appSource, /updateConnectivityStatus/);
  assert.match(appSource, /cap-savoir:sync-status/);
});

test("CSV exports neutralize formula injection strings while preserving numeric values", () => {
  const reportsSource = fs.readFileSync(path.join(root, "js", "reports.js"), "utf8");
  assert.ok(studentsSource.includes('typeof value === "string" && /^[=+\\-@\\t\\r]/.test(text)'));
  assert.ok(reportsSource.includes('typeof value === "string" && /^[=+\\-@\\t\\r]/.test(text)'));
});

test("Firebase Hosting pipeline config and staging script isolate public frontend files", () => {
  const firebaserc = JSON.parse(fs.readFileSync(path.join(root, ".firebaserc"), "utf8"));
  const firebaseJson = JSON.parse(fs.readFileSync(path.join(root, "firebase.json"), "utf8"));
  const stagingScript = fs.readFileSync(path.join(root, "tools", "prepare-hosting.mjs"), "utf8");
  const workflow = fs.readFileSync(path.join(root, ".github", "workflows", "firebase-hosting.yml"), "utf8");

  assert.equal(firebaserc.projects.default, "positive-index-m4cnq");
  assert.equal(firebaseJson.hosting.public, "hosting");
  assert.ok(Array.isArray(firebaseJson.hosting.predeploy) && firebaseJson.hosting.predeploy.includes("npm run build:hosting"));
  assert.doesNotMatch(stagingScript, /'server\.ts'|'src'|'\.env'/);
  assert.match(workflow, /FirebaseExtended\/action-hosting-deploy@v0/);
});

test("Finances and Prospects render period clarifiers and non-color status badges", () => {
  const opsSource = fs.readFileSync(path.join(root, "js", "operations.js"), "utf8");
  assert.match(opsSource, /Cumul à ce jour/);
  assert.match(opsSource, /focus-prospect-form/);
  assert.match(opsSource, /◎ À contacter/);
  assert.match(opsSource, /✓ Soldé/);
  assert.match(opsSource, /＋ Paiement/);
});


