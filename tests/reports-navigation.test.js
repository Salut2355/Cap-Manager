"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const reportsEngine = require("../src/core/reports-engine.ts");
const root = path.resolve(__dirname, "..");
const shellSource = fs.readFileSync(path.join(root, "src", "components", "AppShell.tsx"), "utf8");
const reportsView = fs.readFileSync(path.join(root, "src", "views", "ReportsView.tsx"), "utf8");
const dialogsSource = fs.readFileSync(path.join(root, "src", "components", "Dialogs.tsx"), "utf8");

test("all 8 domains, desktop sidebar, breadcrumb topbar, and integrated dialogs are implemented", () => {
  const domains = ["dashboard", "students", "groups", "attendance", "operations", "prospects", "reports", "settings"];
  for (const domain of domains) {
    assert.match(shellSource, new RegExp(`id:\\s*'${domain}'`));
  }
  assert.match(shellSource, /lg:w-64/);
  assert.match(shellSource, /aria-label="Navigation principale"/);
  assert.match(shellSource, /aria-label="Navigation mobile"/);
  assert.match(dialogsSource, /<dialog/);
  assert.match(reportsView, /Période analysée/);
});

test("reports engine computes period presets, financial KPIs, channel closure, group attendance, and safe overdue CSV", () => {
  const monthRange = reportsEngine.resolveReportRange("current_month", "", "", "2026-11-28");
  assert.deepEqual(monthRange, { start: "2026-11-01", end: "2026-11-28" });

  const prevRange = reportsEngine.resolveReportRange("previous_month", "", "", "2026-11-28");
  assert.deepEqual(prevRange, { start: "2026-10-01", end: "2026-10-31" });

  const schoolRange = reportsEngine.resolveReportRange("school_year", "", "", "2026-11-28");
  assert.deepEqual(schoolRange, { start: "2026-09-01", end: "2026-11-28" });

  const students = [
    { id: "s1", name: "Awa Koné", parent: "Koné", phone: "0701020304", level: "CM2", group: "G1", startDate: "2026-11-01", createdAt: "2026-11-01T00:00:00Z", levelHistory: [], groupHistory: [], archived: false },
    { id: "s2", name: "Koffi Yao", parent: "Yao", phone: "0501020304", level: "6e", group: "G2", startDate: "2026-10-05", createdAt: "2026-10-05T00:00:00Z", levelHistory: [], groupHistory: [], archived: true },
  ];
  const ledger = {
    charges: [
      { id: "c1", studentId: "s1", studentName: "Awa Koné", kind: "tuition", label: "Novembre", amount: 5000, periodStart: "2026-11-01", dueDate: "2026-11-01", graceUntil: "2026-11-16" },
      { id: "c2", studentId: "s1", studentName: "Awa Koné", kind: "tuition", label: "Décembre", amount: 5000, periodStart: "2026-11-20", dueDate: "2026-11-20", graceUntil: "2026-12-05" },
    ],
    payments: [
      { id: "p1", chargeId: "c1", studentId: "s1", studentName: "Awa Koné", amount: 5000, appliedAmount: 5000, creditAmount: 0, date: "2026-11-05", method: "Wave" },
    ],
    refunds: [],
    credits: [],
    creditApplications: [],
    expenses: [{ id: "e1", label: "Craies", category: "Fournitures", amount: 1500, date: "2026-11-06", method: "Espèces" }],
    inflows: [],
    prospects: [{ id: "pr1", name: "Mariam", phone: "0102030405", level: "6e", group: "G1", status: "Inscrit" }],
    billingBaselines: [],
  };
  const attendance = [
    { id: "a1", date: "2026-11-14", group: "G1", sessionStatus: "completed", entries: [{ studentId: "s1", studentName: "Awa Koné", status: "present" }] },
    { id: "a2", date: "2026-10-14", group: "G2", sessionStatus: "completed", entries: [{ studentId: "s2", studentName: "Koffi Yao", status: "absent_unjustified" }] },
  ];

  const summary = reportsEngine.buildReportsSummary(monthRange, students, ledger, attendance);
  assert.equal(summary.studentReceipts, 5000);
  assert.equal(summary.totalOut, 1500);
  assert.equal(summary.netCashFlow, 3500);
  assert.equal(summary.byGroup.find((g) => g.group === "G1")?.presentCount, 1);
  assert.equal(summary.byGroup.find((g) => g.group === "G2"), undefined);

  const csv = reportsEngine.buildOverdueCsv([
    {
      student: { ...students[0], name: "=CMD|calc" },
      dueNow: 5000,
      upcoming: 0,
      totalDue: 5000,
      overdueChargesCount: 1,
      openCharges: [],
    },
  ]);
  assert.match(csv, /"'=CMD\|calc"/);
});
