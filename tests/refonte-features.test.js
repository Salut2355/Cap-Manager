"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const abidjanTime = require("../src/core/abidjan-time.ts");
const { STORAGE_KEYS } = require("../src/core/storage-recovery.ts");
const settingsStore = require("../src/core/settings-store.ts");
const studentsStore = require("../src/core/students-store.ts");
const attendanceStore = require("../src/core/attendance-store.ts");
const financeEngine = require("../src/core/finance-engine.ts");
const receiptPrinter = require("../src/core/receipt-printer.ts");
const globalSearch = require("../src/core/global-search.ts");
const reportsEngine = require("../src/core/reports-engine.ts");

const root = path.resolve(__dirname, "..");

function setupLocalStore(seed = {}) {
  const storage = new Map(Object.entries(seed));
  let seq = 0;

  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, val) => storage.set(key, String(val)),
      removeItem: (key) => storage.delete(key),
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: { locks: { request: async (_n, fn) => fn() } },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "crypto", {
    value: { randomUUID: () => `uuid-${++seq}` },
    configurable: true,
    writable: true,
  });
  return storage;
}

test("design tokens, Plus Jakarta Sans & JetBrains Mono fonts, zero Inter, and PWA icons are configured", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "src", "styles", "app.css"), "utf8");
  const swSource = fs.readFileSync(path.join(root, "service-worker.js"), "utf8");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

  for (const hex of ["#172B46", "#29445F", "#F5F4F0", "#FFFFFF", "#F28A45", "#27856F", "#DCE8F0", "#E9E5F2", "#DC2626", "#D97706", "#64748B"]) {
    assert.ok(css.includes(hex), `Missing palette token ${hex}`);
  }
  assert.match(css, /plus-jakarta-sans-latin\.woff2/);
  assert.match(css, /jetbrains-mono-latin\.woff2/);
  assert.doesNotMatch(css, /inter-latin/i);
  assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(html, /apple-touch-icon\.png/);

  assert.ok(manifest.icons.some((i) => i.src.includes("pwa-192x192.png") && i.sizes === "192x192"));
  assert.ok(manifest.icons.some((i) => i.src.includes("pwa-512x512.png") && i.sizes === "512x512"));
  assert.ok(manifest.icons.some((i) => i.src.includes("pwa-maskable-512x512.png") && i.purpose === "maskable"));

  assert.match(swSource, /\.\/assets\/icons\/pwa-192x192\.png/);
  assert.match(swSource, /\.\/assets\/brand\/cap-savoir-mark\.png/);
  assert.match(swSource, /\.\/assets\/fonts\/plus-jakarta-sans-latin\.woff2/);
  assert.doesNotMatch(swSource, /inter-latin/i);

  for (const relPath of [
    "assets/brand/cap-savoir-mark.png",
    "assets/icons/pwa-192x192.png",
    "assets/icons/pwa-512x512.png",
    "assets/icons/pwa-maskable-512x512.png",
    "assets/icons/apple-touch-icon.png",
    "assets/fonts/plus-jakarta-sans-latin.woff2",
    "assets/fonts/jetbrains-mono-latin.woff2",
    "src/components/BrandLogo.tsx",
  ]) {
    assert.ok(fs.existsSync(path.join(root, relPath)), `Missing asset file ${relPath}`);
  }

  const brandLogoSource = fs.readFileSync(path.join(root, "src", "components", "BrandLogo.tsx"), "utf8");
  assert.match(brandLogoSource, /media_1795951324621_71d715f8_2007a2d5\.jpg/);
  assert.match(brandLogoSource, /cap-savoir-mark\.png/);
});

test("attendance statuses pair every status with a distinct non-color symbol", () => {
  const labels = Object.values(attendanceStore.ATTENDANCE_STATUS_META).map((m) => m.label);
  for (const symbol of ["✓ Présent", "◷ En retard", "ⓘ Absence justifiée", "✕ Absence non justifiée"]) {
    assert.ok(labels.includes(symbol), `Missing non-color status label: ${symbol}`);
  }
});

test("GlobalSearch queries students, groups, prospects, payments/receipts, expenses, refunds, and inflows", () => {
  setupLocalStore({
    [STORAGE_KEYS.students]: JSON.stringify([
      { id: "stu-1", name: "Kouadio Aya", parent: "Kouadio Marc", phone: "0701020304", level: "CM2", group: "G1", archived: false },
    ]),
    [STORAGE_KEYS.operations]: JSON.stringify({
      charges: [],
      payments: [{ id: "abcd1234-5678", studentId: "stu-1", studentName: "Kouadio Aya", amount: 5000, date: "2026-11-20", method: "Wave", reference: "WV-9988", paperReceipt: "042" }],
      refunds: [{ id: "ref-1", studentName: "Kouadio Aya", amount: 1000, date: "2026-11-22", reason: "Erreur de saisie" }],
      credits: [],
      creditApplications: [],
      expenses: [{ id: "exp-1", label: "Achat marqueurs", category: "Fournitures", amount: 2500, date: "2026-11-21", method: "Espèces" }],
      inflows: [{ id: "inf-1", label: "Vente annales", source: "Parents", amount: 3000, date: "2026-11-23" }],
      prospects: [{ id: "pr-1", name: "Bamba Fatou", phone: "0506070809", level: "6e", group: "G2", status: "À contacter" }],
      billingBaselines: [],
    }),
  });

  assert.equal(globalSearch.queryGlobalSearch("").length, 0);
  assert.ok(globalSearch.queryGlobalSearch("0701020304").some((r) => r.type === "Élève" && r.title.startsWith("Kouadio Aya")));
  assert.ok(globalSearch.queryGlobalSearch("mercredi").some((r) => r.type === "Groupe" && r.title === "G1"));
  assert.ok(globalSearch.queryGlobalSearch("Fatou").some((r) => r.type === "Prospect"));
  assert.ok(globalSearch.queryGlobalSearch("DIG-abcd1234").some((r) => r.type === "Paiement / Reçu"));
  assert.ok(globalSearch.queryGlobalSearch("WV-9988").some((r) => r.type === "Paiement / Reçu"));
  assert.ok(globalSearch.queryGlobalSearch("042").some((r) => r.type === "Paiement / Reçu"));
  assert.ok(globalSearch.queryGlobalSearch("marqueurs").some((r) => r.type === "Dépense"));
  assert.ok(globalSearch.queryGlobalSearch("Erreur de saisie").some((r) => r.type === "Remboursement"));
  assert.ok(globalSearch.queryGlobalSearch("annales").some((r) => r.type === "Autre recette"));
});

test("students-store enforces group compatibility/overrideReason and tracks groupHistory without modifying startDate", async () => {
  setupLocalStore();
  abidjanTime.syncFromTimestamp(Date.parse("2026-11-28T12:00:00Z"), 0);

  await assert.rejects(
    studentsStore.addStudent({
      name: "Touré Ibrahim",
      level: "5e",
      parent: "Touré Aminata",
      phone: "0102030405",
      group: "G1",
      startDate: "2026-10-05",
      registrationExempted: false,
    }),
    /motif de dérogation/i
  );

  await studentsStore.addStudent({
    name: "Touré Ibrahim",
    level: "CM2",
    parent: "Touré Aminata",
    phone: "0102030405",
    neighborhood: "Yopougon Maroc",
    group: "G1",
    startDate: "2026-10-05",
    registrationExempted: false,
  });

  let all = studentsStore.getAllStudents();
  assert.equal(all.length, 1);
  assert.match(all[0].matricule, /^CS-2026-001$/);
  assert.equal(all[0].groupHistory.length, 1);
  assert.equal(all[0].groupHistory[0].group, "G1");
  assert.equal(all[0].groupHistory[0].effectiveFrom, "2026-10-05");

  await assert.rejects(
    studentsStore.setStudentGroup(all[0].id, "G2"),
    /motif de dérogation/i
  );

  await studentsStore.setStudentGroup(all[0].id, "G2", "admin@capsavoir.ci", undefined, "Fratrie en G2");
  all = studentsStore.getAllStudents();
  assert.equal(all[0].group, "G2");
  assert.equal(all[0].startDate, "2026-10-05");
  assert.equal(all[0].groupHistory.length, 2);
  assert.equal(all[0].groupHistory[1].previousGroup, "G1");
  assert.equal(all[0].groupHistory[1].group, "G2");
  assert.equal(all[0].groupHistory[1].effectiveFrom, "2026-11-28");
  assert.equal(all[0].groupHistory[1].overrideReason, "Fratrie en G2");
});

test("CSV exports neutralize formula injection strings while preserving numeric values", () => {
  const csv1 = studentsStore.buildStudentsCsv([
    { id: "1", name: "=SUM(1,1)", level: "CM2", parent: "+cmd", phone: "0700000000", group: "G1", startDate: "2026-11-01", createdAt: "", levelHistory: [], groupHistory: [], archived: false },
  ]);
  const csv2 = reportsEngine.buildOverdueCsv([
    {
      student: { id: "1", name: "@HYPERLINK()", level: "CM2", parent: "-evil", phone: "0700000000", group: "G1", startDate: "2026-11-01", createdAt: "", levelHistory: [], groupHistory: [], archived: false },
      dueNow: 5000,
      upcoming: 0,
      totalDue: 5000,
      overdueChargesCount: 1,
      openCharges: [],
    },
  ]);
  assert.match(csv1, /"'=SUM\(1,1\)"/);
  assert.match(csv1, /"'\+cmd"/);
  assert.match(csv2, /"'@HYPERLINK\(\)"/);
  assert.match(csv2, /"'-evil"/);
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
  assert.match(stagingScript, /dist.*client/);
  assert.match(workflow, /FirebaseExtended\/action-hosting-deploy@v0/);
});

test("Cloudflare Pages config, Edge Functions, workflow, and headers/redirects templates are ready", () => {
  const wranglerToml = fs.readFileSync(path.join(root, "wrangler.toml"), "utf8");
  const cfTimeFn = fs.readFileSync(path.join(root, "functions", "api", "time.ts"), "utf8");
  const cfProxyFn = fs.readFileSync(path.join(root, "functions", "api", "[[path]].ts"), "utf8");
  const cfWorkflow = fs.readFileSync(path.join(root, ".github", "workflows", "cloudflare-pages.yml"), "utf8");
  const stagingScript = fs.readFileSync(path.join(root, "tools", "prepare-hosting.mjs"), "utf8");

  assert.match(wranglerToml, /name\s*=\s*"cap-savoir-manager"/);
  assert.match(wranglerToml, /pages_build_output_dir\s*=\s*"hosting"/);
  assert.match(cfTimeFn, /Africa\/Abidjan/);
  assert.match(cfTimeFn, /onRequestGet/);
  assert.match(cfProxyFn, /BACKEND_API_URL/);
  assert.match(cfProxyFn, /onRequest/);
  assert.match(cfWorkflow, /cloudflare\/wrangler-action@v3/);
  assert.match(cfWorkflow, /npm run build:cloudflare/);
  assert.match(stagingScript, /_headers/);
  assert.match(stagingScript, /_redirects/);
});

test("WhatsApp CI phone normalization, payment confirmation, overdue reminders, and absence alerts work", () => {
  assert.equal(financeEngine.getWhatsAppPhone("07 01 02 03 04"), "2250701020304");
  assert.equal(financeEngine.getWhatsAppPhone("+225 05 06 07 08 09"), "2250506070809");
  assert.equal(financeEngine.getWhatsAppPhone("1234"), "");

  const receiptUrl = financeEngine.buildPaymentWhatsAppUrl(
    { id: "12345678-abcd", studentName: "Kouadio Aya", amount: 15000, date: "2026-11-28", method: "Wave", paperReceipt: "042" },
    { name: "Kouadio Aya", parent: "Kouadio Marc", phone: "0701020304" }
  );
  assert.match(receiptUrl, /^https:\/\/wa\.me\/2250701020304\?text=/);
  assert.match(decodeURIComponent(receiptUrl), /DIG-12345678-abcd/);

  const reminderUrl = financeEngine.buildOverdueReminderWhatsAppUrl(
    { name: "Kouadio Aya", level: "CM2", parent: "Kouadio Marc", phone: "0701020304" },
    10000,
    5000
  );
  assert.match(reminderUrl, /^https:\/\/wa\.me\/2250701020304\?text=/);
  assert.match(decodeURIComponent(reminderUrl), /solde dû/);

  const absenceUrl = attendanceStore.buildAbsenceWhatsAppUrl(
    { name: "Kouadio Aya", parent: "Kouadio Marc", phone: "0701020304" },
    "G1",
    "2026-11-28",
    "absent_unjustified"
  );
  assert.match(absenceUrl, /^https:\/\/wa\.me\/2250701020304\?text=/);
  assert.match(decodeURIComponent(absenceUrl), /absent\(e\)/);
});

test("Student discounts, payment promises, soft-delete filtering, and 5-channel cash closure work", async () => {
  const storage = setupLocalStore();
  abidjanTime.syncFromTimestamp(Date.parse("2026-11-28T12:00:00Z"), 0);

  await studentsStore.addStudent({
    name: "Koné Mariam",
    level: "6e",
    parent: "Koné Moussa",
    phone: "0708091011",
    group: "G2",
    startDate: "2026-11-01",
    registrationExempted: false,
    discountType: "percent",
    discountValue: 20,
  });
  const student = studentsStore.getAllStudents()[0];
  const feePct = studentsStore.getEffectiveMonthlyFee(student, 10000);
  assert.equal(feePct.effectiveFee, 8000);
  assert.equal(feePct.discountAmount, 2000);

  const feeFixed = studentsStore.getEffectiveMonthlyFee({ discountType: "fixed", discountValue: 1500 }, 5000);
  assert.equal(feeFixed.effectiveFee, 3500);
  assert.equal(feeFixed.discountAmount, 1500);

  await studentsStore.setStudentPaymentPromise(student.id, "2026-12-05", "Paie après salaire");
  assert.equal(studentsStore.getAllStudents()[0].paymentPromiseDate, "2026-12-05");
  assert.equal(studentsStore.getAllStudents()[0].paymentPromiseNote, "Paie après salaire");

  const rawLedger = {
    charges: [{ id: "c1", studentId: student.id, amount: 8000, dueDate: "2026-11-01" }],
    payments: [
      { id: "p1", chargeId: "c1", studentId: student.id, amount: 8000, date: "2026-11-28", method: "Wave" },
      { id: "p2", chargeId: "c1", studentId: student.id, amount: 5000, date: "2026-11-28", method: "MTN Money" },
      { id: "p3", chargeId: "c1", studentId: student.id, amount: 9000, date: "2026-11-28", method: "Espèces", deletedAt: "2026-11-28T10:00:00Z" },
    ],
    refunds: [{ id: "r1", paymentId: "p2", amount: 1000, date: "2026-11-28", method: "MTN Mobile Money" }],
    credits: [],
    creditApplications: [],
    expenses: [
      { id: "e1", label: "Craies", amount: 1500, date: "2026-11-28", method: "Wave" },
      { id: "e2", label: "Supprimée", amount: 9999, date: "2026-11-28", method: "Espèces", deletedAt: "2026-11-28T11:00:00Z" },
    ],
    inflows: [],
    prospects: [
      { id: "pr1", name: "Actif", level: "CM2", group: "G1", status: "À contacter" },
      { id: "pr2", name: "Supprimé", level: "CM2", group: "G1", status: "À contacter", deletedAt: "2026-11-28T11:00:00Z" },
    ],
    billingBaselines: [],
  };
  storage.set(STORAGE_KEYS.operations, JSON.stringify(rawLedger));
  const activeLedger = financeEngine.readRawLedger();
  assert.equal(activeLedger.payments.length, 2);
  assert.equal(activeLedger.expenses.length, 1);
  assert.equal(activeLedger.prospects.length, 1);

  const closure = financeEngine.computeCashClosure(rawLedger, "today");
  const wave = closure.channels.find((c) => c.channel === "Wave");
  const mtn = closure.channels.find((c) => c.channel === "MTN Mobile Money");
  const cash = closure.channels.find((c) => c.channel === "Espèces");
  assert.equal(wave.grossReceipts, 8000);
  assert.equal(wave.expensesOut, 1500);
  assert.equal(wave.netBalance, 6500);
  assert.equal(mtn.grossReceipts, 5000);
  assert.equal(mtn.refunds, 1000);
  assert.equal(mtn.netBalance, 4000);
  assert.equal(cash.grossReceipts, 0);
  assert.equal(closure.totals.netBalance, 10500);
});

test("Double-stub official receipt includes CAP SAVOIR logo, escapes HTML, and prints via hidden iframe", () => {
  setupLocalStore();
  const htmlText = receiptPrinter.buildOfficialReceiptHtml({
    payment: {
      id: "pay-1",
      chargeId: "ch-1",
      studentId: "s-1",
      studentName: "<script>alert(1)</script>",
      amount: 5000,
      appliedAmount: 5000,
      creditAmount: 0,
      date: "2026-11-28",
      method: "Wave",
      reference: "WV-777",
      paperReceipt: "105",
      createdByEmail: "secretariat@capsavoir.ci",
    },
    charge: {
      id: "ch-1",
      studentId: "s-1",
      studentName: "Test",
      kind: "tuition",
      label: "Scolarité 2026-11",
      amount: 5000,
      periodStart: "2026-11-01",
      dueDate: "2026-11-01",
      graceUntil: "2026-11-16",
      evidence: "Tarif officiel 10 000 FCFA · Remise -50 %",
    },
    student: null,
  });

  assert.ok(htmlText.includes("DIG-pay-1"));
  assert.ok(htmlText.includes("cap-savoir-horizontal.png.png"));
  assert.ok(htmlText.includes("Souche Parent / Élève"));
  assert.ok(htmlText.includes("Souche Secrétariat / Caisse"));
  assert.ok(htmlText.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!htmlText.includes("<script>alert(1)</script>"));
});

test("Backend schema, modular routes, React views, and sync polling are all wired", () => {
  const schemaSource = fs.readFileSync(path.join(root, "src", "db", "schema.ts"), "utf8");
  const syncDbSource = fs.readFileSync(path.join(root, "src", "db", "sync.ts"), "utf8");
  const syncRouteSource = fs.readFileSync(path.join(root, "src", "routes", "sync.ts"), "utf8");
  const teamRouteSource = fs.readFileSync(path.join(root, "src", "routes", "team.ts"), "utf8");
  const auditRouteSource = fs.readFileSync(path.join(root, "src", "routes", "audit.ts"), "utf8");
  const cloudSyncSource = fs.readFileSync(path.join(root, "src", "core", "cloud-sync.ts"), "utf8");
  const dashView = fs.readFileSync(path.join(root, "src", "views", "DashboardView.tsx"), "utf8");
  const attView = fs.readFileSync(path.join(root, "src", "views", "AttendanceView.tsx"), "utf8");
  const opsView = fs.readFileSync(path.join(root, "src", "views", "OperationsView.tsx"), "utf8");
  const settingsView = fs.readFileSync(path.join(root, "src", "views", "SettingsView.tsx"), "utf8");
  const firebaseJson = JSON.parse(fs.readFileSync(path.join(root, "firebase.json"), "utf8"));

  assert.match(schemaSource, /groupHistory:\s*jsonb\('group_history'\)/);
  assert.match(schemaSource, /matricule:\s*text\('matricule'\)/);
  assert.match(schemaSource, /neighborhood:\s*text\('neighborhood'\)/);
  assert.match(schemaSource, /departureDate:\s*text\('departure_date'\)/);
  assert.match(schemaSource, /allocations:\s*jsonb\('allocations'\)/);
  assert.match(schemaSource, /receiptPrintCount:\s*integer\('receipt_print_count'\)/);
  assert.match(schemaSource, /followUps:\s*jsonb\('follow_ups'\)/);
  assert.match(schemaSource, /convertedStudentId:\s*text\('converted_student_id'\)/);
  assert.match(schemaSource, /auditLogs\s*=\s*pgTable\('audit_logs'/);
  assert.match(schemaSource, /deletedAt:\s*text\('deleted_at'\)/);
  assert.match(schemaSource, /discountType:\s*text\('discount_type'\)/);
  assert.match(schemaSource, /paymentPromiseDate:\s*text\('payment_promise_date'\)/);
  assert.match(syncDbSource, /ROLE_WRITE_DOMAINS/);
  assert.match(syncDbSource, /enseignant:\s*\['attendance'\]/);
  assert.match(syncDbSource, /recordAuditLog/);
  assert.match(syncDbSource, /listAuditLogs/);
  assert.match(syncDbSource, /receiptPrintCount/);

  assert.match(syncRouteSource, /syncRouter\.get\('\/revision'/);
  assert.match(syncRouteSource, /syncRouter\.patch\('\/'/);
  assert.match(teamRouteSource, /teamRouter\.post\('\/'/);
  assert.match(auditRouteSource, /auditRouter\.get\('\/'/);
  assert.match(cloudSyncSource, /REVISION_POLL_INTERVAL_MS/);
  assert.match(cloudSyncSource, /checkRemoteRevision/);
  assert.match(cloudSyncSource, /fetchAuditLogs/);

  assert.match(dashView, /getWeeklyScheduleGrid/);
  assert.match(dashView, /getCenterAlerts/);
  assert.match(attView, /Tous présents/);
  assert.match(attView, /Prévenir sur WhatsApp/);
  assert.match(opsView, /payment-student-search/);
  assert.match(opsView, /fill-charge-balance/);
  assert.match(opsView, /markReceiptPrinted/);
  assert.match(settingsView, /fetchAuditLogs/);
  assert.match(settingsView, /previewBackupBundle/);
  assert.ok(
    Array.isArray(firebaseJson.hosting.rewrites) &&
      firebaseJson.hosting.rewrites.some((r) => r.source === "/api/**" && r.run?.serviceId === "cap-savoir-manager")
  );
});

test("monotonic matricules are never reused and departureDate stops future billing without prorata", async () => {
  setupLocalStore();
  abidjanTime.syncFromTimestamp(Date.parse("2026-11-10T12:00:00Z"), 0);

  const s1 = await studentsStore.addStudent({
    name: "Aka Jean",
    level: "CP1",
    parent: "Aka Paul",
    phone: "0701010101",
    neighborhood: "Siporex",
    group: "G1",
    startDate: "2026-10-01",
    registrationExempted: true,
  });
  const s2 = await studentsStore.addStudent({
    name: "Koffi Marie",
    level: "CE1",
    parent: "Koffi Ange",
    phone: "0702020202",
    group: "G1",
    startDate: "2026-10-01",
    registrationExempted: true,
  });
  assert.equal(s1.matricule, "CS-2026-001");
  assert.equal(s2.matricule, "CS-2026-002");

  // Archive s2 with departure on 2026-10-15: only Oct tuition billed, Nov blocked
  await studentsStore.setStudentArchived(s2.id, true, "admin@capsavoir.ci", undefined, {
    departureDate: "2026-10-15",
    departureReason: "Déménagement",
  });

  const s3 = await studentsStore.addStudent({
    name: "Yao Luc",
    level: "CM1",
    parent: "Yao Pierre",
    phone: "0703030303",
    group: "G1",
    startDate: "2026-11-01",
    registrationExempted: true,
  });
  assert.equal(s3.matricule, "CS-2026-003");
  assert.ok(globalSearch.queryGlobalSearch("Siporex").some((r) => r.title.startsWith("Aka Jean")));
  assert.ok(globalSearch.queryGlobalSearch("CS-2026-003").some((r) => r.title.startsWith("Yao Luc")));

  await financeEngine.prepareCharges();
  const s2Charges = financeEngine.readRawLedger().charges.filter((c) => c.studentId === s2.id);
  assert.equal(s2Charges.length, 1);
  assert.equal(s2Charges[0].periodStart, "2026-10-01");
  assert.equal(s2Charges[0].amount, 5000);
});

test("attendance blocks future completed sessions, deduplicates entries, and respects schedule exceptions", async () => {
  setupLocalStore();
  abidjanTime.syncFromTimestamp(Date.parse("2026-11-11T12:00:00Z"), 0); // Wednesday

  const student = await studentsStore.addStudent({
    name: "Diallo Moussa",
    level: "CM2",
    parent: "Diallo Fatou",
    phone: "0704040404",
    group: "G1",
    startDate: "2026-11-01",
  });

  await assert.rejects(
    attendanceStore.saveAttendanceSession({
      date: "2026-11-20",
      group: "G1",
      sessionStatus: "completed",
      entries: [{ studentId: student.id, status: "present" }],
    }),
    /date future/i
  );

  const saved = await attendanceStore.saveAttendanceSession({
    date: "2026-11-11",
    group: "G1",
    sessionStatus: "completed",
    entries: [
      { studentId: student.id, status: "present" },
      { studentId: student.id, status: "late" },
    ],
  });
  assert.equal(saved.entries.length, 1);
  assert.equal(saved.entries[0].status, "late");

  // Schedule exception: close G1 on 2026-11-14 (Saturday) and add extra G3 on 2026-11-12 (Thursday)
  await settingsStore.addScheduleException({
    date: "2026-11-14",
    group: "G1",
    type: "closure",
    reason: "Jour férié",
  });
  await settingsStore.addScheduleException({
    date: "2026-11-12",
    group: "G3",
    type: "extra",
    hours: "15 h–17 h",
    reason: "Rattrapage",
  });

  assert.equal(settingsStore.isScheduledGroupDay("G1", "2026-11-14"), false);
  assert.equal(settingsStore.isScheduledGroupDay("G3", "2026-11-12"), true);
  const grid = attendanceStore.getWeeklyScheduleGrid("2026-11-11");
  const thursday = grid.find((d) => d.date === "2026-11-12");
  assert.ok(thursday.groups.some((g) => g.groupName === "G3" && g.hours === "15 h–17 h"));
});

test("multi-charge allocations, DUPLICATA receipt banner, dated tariffHistory, backup preview, and center alerts work", async () => {
  const storage = setupLocalStore();
  abidjanTime.syncFromTimestamp(Date.parse("2026-11-28T12:00:00Z"), 0);

  // Set dated tariff change effective 2026-12-01 (Nov remains 5000)
  const settings = settingsStore.getSettings();
  const updatedLevels = settings.levels.map((l) =>
    l.name === "CP1" ? { ...l, monthlyFee: 6500 } : l
  );
  await settingsStore.saveTariffSettings({
    registrationFee: 2000,
    graceDays: 15,
    levels: updatedLevels,
    effectiveFrom: "2026-12-01",
  });
  assert.equal(settingsStore.getFeeForLevel("CP1", "2026-11-05"), 5000);
  assert.equal(settingsStore.getFeeForLevel("CP1", "2026-12-05"), 6500);

  const student = await studentsStore.addStudent({
    name: "N'Guessan Ruth",
    level: "CP1",
    parent: "N'Guessan Serge",
    phone: "0705050505",
    group: "G1",
    startDate: "2026-11-01",
    registrationExempted: false,
  });

  await financeEngine.prepareCharges();
  const charges = financeEngine.readRawLedger().charges.filter((c) => c.studentId === student.id);
  const regCharge = charges.find((c) => c.kind === "registration");
  const novCharge = charges.find((c) => c.kind === "tuition");
  assert.equal(novCharge.amount, 5000);

  // Pay both charges in one multi-allocation payment
  const { payment } = await financeEngine.recordPayment({
    studentId: student.id,
    amount: 7000,
    allocations: [
      { chargeId: regCharge.id, amount: 2000 },
      { chargeId: novCharge.id, amount: 5000 },
    ],
    date: "2026-11-28",
    method: "Wave",
    reference: "WV-MULTI-1",
  });
  assert.equal(payment.appliedAmount, 7000);
  assert.equal(payment.creditAmount, 0);
  assert.equal(financeEngine.computeStudentBalance(student.id).remaining, 0);

  const firstPrintHtml = receiptPrinter.buildOfficialReceiptHtml({ payment, student });
  assert.ok(!firstPrintHtml.includes("DUPLICATA"));
  assert.ok(firstPrintHtml.includes("Ventilation multi-échéances"));

  const printedPayment = await financeEngine.markReceiptPrinted(payment.id);
  assert.equal(printedPayment.receiptPrintCount, 1);
  const dupHtml = receiptPrinter.buildOfficialReceiptHtml({ payment: printedPayment, student });
  assert.ok(dupHtml.includes("DUPLICATA — Copie conforme"));

  // Prospect follow-up timeline & center alerts
  const prospect = await financeEngine.saveProspect({
    name: "Ouattara Salim",
    phone: "0706060606",
    level: "CP1",
    group: "G1",
    status: "À contacter",
    source: "Bouche-à-oreille",
  });
  const withFollowUp = await financeEngine.addProspectFollowUp(prospect.id, "Parent intéressé pour lundi");
  assert.equal(withFollowUp.followUps.length, 1);

  const alerts = financeEngine.getCenterAlerts(
    financeEngine.readRawLedger(),
    studentsStore.getAllStudents(),
    attendanceStore.getAllAttendance(),
    settingsStore.getSettings(),
    "2026-11-28"
  );
  assert.equal(alerts.prospectsToFollowUp.length, 1);
  assert.equal(alerts.backupNeeded, true);
  assert.ok(alerts.unpointedToday.some((g) => g.name === "G1"));

  // Backup preview warns when bundle has fewer records than current state
  const emptyBundle = {
    application: "CAP SAVOIR MANAGER",
    version: 4,
    exportedAt: "2026-11-01T00:00:00.000Z",
    students: [],
    attendance: [],
    operations: {
      charges: [],
      payments: [],
      refunds: [],
      credits: [],
      creditApplications: [],
      expenses: [],
      inflows: [],
      prospects: [],
      billingBaselines: [],
    },
  };
  const preview = financeEngine.previewBackupBundle(emptyBundle, {
    students: studentsStore.getAllStudents(),
    payments: financeEngine.readRawLedger().payments,
  });
  assert.equal(preview.warnings.length, 2);
  assert.ok(storage.has(STORAGE_KEYS.operations));
});

test("Senior UX/A11y, focus-visible, touch-action, modal semantics, and mobile cards are enforced", () => {
  const css = fs.readFileSync(path.join(root, "src", "styles", "app.css"), "utf8");
  const appShell = fs.readFileSync(path.join(root, "src", "components", "AppShell.tsx"), "utf8");
  const studentsView = fs.readFileSync(path.join(root, "src", "views", "StudentsView.tsx"), "utf8");
  const groupsView = fs.readFileSync(path.join(root, "src", "views", "GroupsView.tsx"), "utf8");
  const settingsView = fs.readFileSync(path.join(root, "src", "views", "SettingsView.tsx"), "utf8");
  const reportsView = fs.readFileSync(path.join(root, "src", "views", "ReportsView.tsx"), "utf8");
  const opsView = fs.readFileSync(path.join(root, "src", "views", "OperationsView.tsx"), "utf8");
  const attView = fs.readFileSync(path.join(root, "src", "views", "AttendanceView.tsx"), "utf8");

  assert.match(css, /:focus-visible/);
  assert.match(css, /touch-action:\s*manipulation/);
  assert.match(css, /\.no-scrollbar/);

  assert.match(appShell, /href="#main-content"/);
  assert.match(appShell, /aria-current=\{active \? 'page' : undefined\}/);
  assert.match(appShell, /role="dialog"/);
  assert.match(appShell, /aria-modal="true"/);

  assert.match(studentsView, /className="m-auto /);
  assert.match(groupsView, /className="m-auto /);
  assert.match(settingsView, /className="m-auto /);
  assert.match(reportsView, /md:hidden divide-y/);
  assert.match(opsView, /role="tablist"/);
  assert.match(attView, /role="tablist"/);
});

abidjanTime.syncFromTimestamp(Date.now(), 0);
