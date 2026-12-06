"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const test = require("node:test");

const abidjanTime = require("../src/core/abidjan-time.ts");
const { STORAGE_KEYS } = require("../src/core/storage-recovery.ts");
const financeEngine = require("../src/core/finance-engine.ts");

function makeApp(options = {}) {
  const today = options.today || "2026-11-09";
  abidjanTime.syncFromTimestamp(Date.parse(`${today}T12:00:00Z`), 0);

  const students = options.students || [
    {
      id: "s1",
      name: "Élève test",
      level: "CP1",
      parent: "Parent",
      phone: "00000000",
      group: "G1",
      startDate: "2026-11-01",
      archived: false,
      registrationExempted: false,
      billingHistoryVerified: true,
      levelHistory: [{ level: "CP1", effectiveFrom: "2026-11-01" }],
    },
  ];
  const data = new Map([
    [STORAGE_KEYS.students, JSON.stringify(students)],
    [STORAGE_KEYS.attendance, "[]"],
  ]);
  const writes = [];
  let denyReads = false;
  let denyWrites = false;
  const failWriteKeys = new Map();
  const failAfterWrites = new Map();

  const localStorageMock = {
    getItem(key) {
      if (denyReads) throw new Error("read blocked");
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      writes.push({ key, value: String(value) });
      if (denyWrites) throw new Error("write blocked");
      const remainingFailures = failWriteKeys.get(key) || 0;
      if (remainingFailures > 0) {
        failWriteKeys.set(key, remainingFailures - 1);
        throw new Error("one-shot write failure");
      }
      if (failAfterWrites.has(key)) {
        const successesLeft = failAfterWrites.get(key);
        if (successesLeft === 0) {
          failAfterWrites.delete(key);
          throw new Error("delayed write failure");
        }
        failAfterWrites.set(key, successesLeft - 1);
      }
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };

  Object.defineProperty(globalThis, "localStorage", {
    value: localStorageMock,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: { locks: { request: async (_name, callback) => callback() } },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "crypto", {
    value: {
      randomUUID: () => `id-${writes.length}`,
      subtle: {
        digest: async (_algorithm, bytes) =>
          Uint8Array.from(createHash("sha256").update(Buffer.from(bytes)).digest()).buffer,
      },
    },
    configurable: true,
    writable: true,
  });

  return {
    data,
    writes,
    denyReads(value = true) { denyReads = value; },
    denyWrites(value = true) { denyWrites = value; },
    failWriteOnce(key) { failWriteKeys.set(key, (failWriteKeys.get(key) || 0) + 1); },
    failWriteAfter(key, successfulWrites) { failAfterWrites.set(key, successfulWrites); },
  };
}

function fullBundle(app) {
  return {
    application: "CAP SAVOIR MANAGER",
    version: 4,
    exportedAt: "2028-04-10T00:00:00.000Z",
    students: JSON.parse(app.data.get(STORAGE_KEYS.students)),
    attendance: [{ id: "session-restored", date: "2028-04-02", group: "G1", entries: [] }],
    operations: financeEngine.readRawLedger(),
  };
}

test("finance flow snapshots the configured tariff and records a partial payment", async () => {
  makeApp();
  await financeEngine.prepareCharges();
  let ledger = financeEngine.readRawLedger();
  const tuition = ledger.charges.find((c) => c.kind === "tuition");
  const registration = ledger.charges.find((c) => c.kind === "registration");
  assert.equal(tuition.amount, 5000);
  assert.equal(registration.amount, 2000);

  await financeEngine.recordPayment({
    studentId: "s1",
    chargeId: tuition.id,
    amount: 2500,
    date: "2026-11-09",
    method: "Espèces",
  });
  ledger = financeEngine.readRawLedger();
  assert.equal(ledger.payments.length, 1);
  assert.equal(ledger.payments[0].amount, 2500);
  assert.equal(ledger.payments[0].chargeId, tuition.id);
});

test("a repeated cash payment candidate is blocked without an extra write", async () => {
  const app = makeApp();
  await financeEngine.prepareCharges();
  const tuition = financeEngine.readRawLedger().charges.find((c) => c.kind === "tuition");
  await financeEngine.recordPayment({
    studentId: "s1",
    chargeId: tuition.id,
    amount: 2500,
    date: "2026-11-09",
    method: "Espèces",
  });
  const writesAfterFirst = app.writes.length;
  await assert.rejects(
    financeEngine.recordPayment({
      studentId: "s1",
      chargeId: tuition.id,
      amount: 2500,
      date: "2026-11-09",
      method: "Espèces",
    }),
    /identique existe déjà/
  );
  assert.equal(app.writes.length, writesAfterFirst);
  assert.equal(financeEngine.readRawLedger().payments.length, 1);
});

test("a storage read error prevents charge writes", async () => {
  const app = makeApp();
  app.denyReads();
  await assert.rejects(financeEngine.prepareCharges());
  assert.equal(app.writes.length, 0);
});

test("expense, other inflow, and prospect functions append separate traceable records", async () => {
  makeApp();
  await financeEngine.recordExpense({ label: "test", category: "test", amount: 2500, date: "2026-11-09", method: "Espèces" });
  await financeEngine.recordInflow({ label: "test", source: "test", amount: 2500, date: "2026-11-09" });
  await financeEngine.saveProspect({ name: "test", phone: "", level: "CP1", group: "G1", status: "À contacter" });

  const ledger = financeEngine.readRawLedger();
  assert.equal(ledger.expenses.length, 1);
  assert.equal(ledger.inflows.length, 1);
  assert.equal(ledger.prospects.length, 1);
  assert.equal(ledger.expenses[0].amount, 2500);
  assert.equal(ledger.inflows[0].amount, 2500);
  assert.equal(ledger.prospects[0].name, "test");
});

test("monthly cycles retain the original 29, 30, and 31 day anchor", async () => {
  const students = [31, 30, 29].map((day) => {
    const startDate = `2028-01-${day}`;
    return {
      id: `s${day}`,
      name: `Student ${day}`,
      level: "CP1",
      group: "G1",
      startDate,
      archived: false,
      registrationExempted: true,
      billingHistoryVerified: true,
      levelHistory: [{ level: "CP1", effectiveFrom: startDate }],
    };
  });
  makeApp({ students, today: "2028-04-10" });
  await financeEngine.prepareCharges();
  const charges = financeEngine.readRawLedger().charges;
  for (const [day, expected] of [
    [31, ["2028-01-31", "2028-02-29", "2028-03-31"]],
    [30, ["2028-01-30", "2028-02-29", "2028-03-30"]],
    [29, ["2028-01-29", "2028-02-29", "2028-03-29"]],
  ]) {
    assert.deepEqual(
      charges.filter((item) => item.studentId === `s${day}`).map((item) => item.periodStart),
      expected
    );
  }
});

test("overpayment creates a traceable credit that can be applied and refunded", async () => {
  const app = makeApp();
  await financeEngine.prepareCharges();
  const initialLedger = financeEngine.readRawLedger();
  const tuition = initialLedger.charges.find((c) => c.kind === "tuition");
  const registration = initialLedger.charges.find((c) => c.kind === "registration");

  await financeEngine.recordPayment({
    studentId: "s1",
    chargeId: tuition.id,
    amount: 6000,
    date: "2026-11-09",
    method: "Espèces",
  });

  let ledger = financeEngine.readRawLedger();
  assert.equal(ledger.payments[0].appliedAmount, 5000);
  assert.equal(ledger.payments[0].creditAmount, 1000);
  assert.equal(ledger.credits[0].amount, 1000);

  await financeEngine.applyCredit({
    creditId: ledger.credits[0].id,
    chargeId: registration.id,
    amount: 700,
  });
  ledger = financeEngine.readRawLedger();
  assert.equal(ledger.creditApplications.length, 1);
  assert.equal(ledger.creditApplications[0].amount, 700);

  const writesBeforeInvalidRefund = app.writes.length;
  await assert.rejects(
    financeEngine.recordRefund({
      paymentId: ledger.payments[0].id,
      amount: 300,
      date: "2026-11-09",
      method: "Wave",
      reference: "",
      reason: "test",
    }),
    /référence opérateur est obligatoire/
  );
  assert.equal(app.writes.length, writesBeforeInvalidRefund);

  await financeEngine.recordRefund({
    paymentId: ledger.payments[0].id,
    amount: 300,
    date: "2026-11-09",
    method: "Wave",
    reference: "WAVE-REF-001",
    reason: "test",
  });
  ledger = financeEngine.readRawLedger();
  assert.equal(ledger.refunds.length, 1);
  assert.equal(ledger.refunds[0].creditAmount, 300);
  assert.equal(ledger.refunds[0].chargeAmount, 0);
  assert.equal(ledger.refunds[0].method, "Wave");
  assert.equal(ledger.refunds[0].reference, "WAVE-REF-001");
  assert.equal(ledger.payments[0].amount, 6000);
  assert.equal(ledger.credits[0].amount, 1000);

  const beforeRestore = financeEngine.captureRestoreSnapshot();
  const backup = fullBundle(app);
  backup.operations = ledger;
  await financeEngine.restoreAllBackup(backup, beforeRestore.raw);
  assert.equal(financeEngine.readRawLedger().creditApplications.length, 1);
  assert.equal(financeEngine.readRawLedger().refunds.length, 1);
});

test("legacy reconciliation creates only an explicit opening balance and future baseline", async () => {
  const legacy = {
    id: "legacy1",
    name: "Ancien élève",
    level: "CM2",
    group: "G1",
    startDate: "2024-01-31",
    archived: false,
    registrationExempted: false,
    billingHistoryVerified: false,
  };
  const app = makeApp({ students: [legacy] });

  await financeEngine.reconcileLegacyStudent({
    studentId: "legacy1",
    registrationStatus: "paid",
    openingBalance: 3000,
    evidence: "Cahier vérifié, page 12",
  });

  let ledger = financeEngine.readRawLedger();
  assert.equal(ledger.billingBaselines.length, 1);
  assert.equal(ledger.billingBaselines[0].openingBalance, 3000);
  assert.ok(ledger.billingBaselines[0].firstBillPeriod > "2026-11-09");
  assert.equal(ledger.charges.length, 1);
  assert.equal(ledger.charges[0].kind, "opening_balance");
  assert.equal(ledger.charges[0].amount, 3000);

  await financeEngine.prepareCharges();
  ledger = financeEngine.readRawLedger();
  assert.equal(ledger.charges.filter((c) => c.kind === "tuition").length, 0);

  const beforeRestore = financeEngine.captureRestoreSnapshot();
  const backup = fullBundle(app);
  backup.operations = ledger;
  await financeEngine.restoreAllBackup(backup, beforeRestore.raw);
  assert.equal(financeEngine.readRawLedger().billingBaselines.length, 1);
});

test("a storage write error leaves operations absent", async () => {
  const app = makeApp();
  app.denyWrites();
  await assert.rejects(financeEngine.prepareCharges(), (err) => err.code === "STORAGE_WRITE");
  assert.equal(app.writes.length, 1);
  assert.equal(app.data.has(STORAGE_KEYS.operations), false);
});

test("complete restore replaces all three stores and verifies the result", async () => {
  const app = makeApp();
  const before = financeEngine.captureRestoreSnapshot();
  const backup = fullBundle(app);
  backup.students = [
    {
      id: "restored",
      name: "Restored",
      level: "CP1",
      parent: "P",
      phone: "0",
      group: "G1",
      startDate: "2028-04-01",
      archived: false,
    },
  ];
  await financeEngine.restoreAllBackup(backup, before.raw);
  assert.equal(JSON.parse(app.data.get(STORAGE_KEYS.students))[0].id, "restored");
  assert.equal(JSON.parse(app.data.get(STORAGE_KEYS.attendance))[0].id, "session-restored");
  assert.deepEqual(
    Object.keys(JSON.parse(app.data.get(STORAGE_KEYS.operations))).sort(),
    Object.keys(financeEngine.readRawLedger()).sort()
  );
});

test("incomplete restore is rejected before any localStorage write", async () => {
  const app = makeApp();
  const before = financeEngine.captureRestoreSnapshot();
  const backup = fullBundle(app);
  delete backup.attendance;
  await assert.rejects(financeEngine.restoreAllBackup(backup, before.raw), /Sauvegarde incomplète/);
  assert.equal(app.writes.length, 0);
});

test("restore rejects attendance entries that reference missing students", () => {
  const app = makeApp();
  const backup = fullBundle(app);
  backup.attendance[0].entries = [{ studentId: "missing-student", status: "present" }];
  assert.throws(() => financeEngine.validateBackup(backup), /présence.*invalide/i);
  assert.equal(app.writes.length, 0);
});

test("backup validation rejects incomplete or mismatched payment and refund allocations", () => {
  const app = makeApp();
  const makeBackup = () => {
    const backup = fullBundle(app);
    backup.operations = {
      charges: [{ id: "c1", studentId: "s1", amount: 10000, dueDate: "2026-11-09" }],
      payments: [{ id: "p1", studentId: "s1", chargeId: "c1", amount: 6000, date: "2026-11-09", method: "Espèces", appliedAmount: 5000, creditAmount: 1000 }],
      refunds: [],
      credits: [{ id: "cr1", paymentId: "p1", studentId: "s1", amount: 1000 }],
      creditApplications: [],
      expenses: [],
      inflows: [],
      prospects: [],
      billingBaselines: [],
    };
    return backup;
  };

  const missingPaymentShare = makeBackup();
  delete missingPaymentShare.operations.payments[0].appliedAmount;
  assert.throws(() => financeEngine.validateBackup(missingPaymentShare), /ventilation.*incomplète/i);

  const mismatchedPaymentTotal = makeBackup();
  mismatchedPaymentTotal.operations.payments[0].appliedAmount = 4900;
  assert.throws(() => financeEngine.validateBackup(mismatchedPaymentTotal), /correspondre exactement au montant reçu/i);

  const missingRefundShare = makeBackup();
  missingRefundShare.operations.refunds = [{ id: "r1", paymentId: "p1", creditId: "cr1", chargeId: "c1", studentId: "s1", amount: 200, creditAmount: 200, date: "2026-11-09" }];
  assert.throws(() => financeEngine.validateBackup(missingRefundShare), /ventilation.*incomplète/i);

  const mismatchedRefundTotal = makeBackup();
  mismatchedRefundTotal.operations.refunds = [{ id: "r1", paymentId: "p1", creditId: "cr1", chargeId: "c1", studentId: "s1", amount: 200, chargeAmount: 100, creditAmount: 150, date: "2026-11-09" }];
  assert.throws(() => financeEngine.validateBackup(mismatchedRefundTotal), /correspond pas exactement au montant remboursé/i);
});

test("due reminders use the same balance as payment forms, including credit settlements", () => {
  const app = makeApp({ today: "2026-11-09" });
  const ledger = {
    charges: [{ id: "c1", studentId: "s1", amount: 5000, dueDate: "2026-11-09" }],
    payments: [],
    refunds: [],
    credits: [],
    creditApplications: [{ id: "a1", creditId: "cr1", studentId: "s1", chargeId: "c1", amount: 5000, appliedAt: "2026-11-09T10:00:00.000Z" }],
    expenses: [],
    inflows: [],
    prospects: [],
    billingBaselines: [],
  };
  app.data.set(STORAGE_KEYS.operations, JSON.stringify(ledger));
  assert.equal(financeEngine.getReminders().length, 0);
  assert.equal(financeEngine.computeStudentBalance("s1").openCharges.length, 0);

  ledger.creditApplications[0].amount = 2000;
  app.data.set(STORAGE_KEYS.operations, JSON.stringify(ledger));
  const reminders = financeEngine.getReminders();
  assert.equal(reminders.length, 1);
  assert.equal(financeEngine.computeStudentBalance("s1").openCharges[0].balance, 3000);
});

test("restore failure rolls back and verifies the original values", async () => {
  const app = makeApp();
  const before = financeEngine.captureRestoreSnapshot();
  const backup = fullBundle(app);
  app.failWriteOnce(STORAGE_KEYS.attendance);
  await assert.rejects(
    financeEngine.restoreAllBackup(backup, before.raw),
    (error) => error.code === "RESTORE_ROLLED_BACK"
  );
  assert.equal(app.data.get(STORAGE_KEYS.students), before.raw.students);
  assert.equal(app.data.get(STORAGE_KEYS.attendance), before.raw.attendance);
  assert.equal(app.data.get(STORAGE_KEYS.operations) ?? null, before.raw.operations);
});

test("restore refuses a snapshot that changed after prior backup preparation", async () => {
  const app = makeApp();
  const before = financeEngine.captureRestoreSnapshot();
  const backup = fullBundle(app);
  app.data.set(STORAGE_KEYS.students, JSON.stringify([{ id: "later-change" }]));
  await assert.rejects(
    financeEngine.restoreAllBackup(backup, before.raw),
    (error) => error.code === "RESTORE_STALE"
  );
  assert.equal(app.writes.length, 0);
});

test("restore refuses to write when a current store is corrupt or inaccessible", async () => {
  const corruptApp = makeApp();
  const corruptSnapshot = financeEngine.captureRestoreSnapshot();
  const corruptBackup = fullBundle(corruptApp);
  corruptApp.data.set(STORAGE_KEYS.students, "not-json");
  await assert.rejects(financeEngine.restoreAllBackup(corruptBackup, corruptSnapshot.raw));
  assert.equal(corruptApp.writes.length, 0);

  const inaccessibleApp = makeApp();
  const inaccessibleSnapshot = financeEngine.captureRestoreSnapshot();
  const inaccessibleBackup = fullBundle(inaccessibleApp);
  inaccessibleApp.denyReads();
  await assert.rejects(financeEngine.restoreAllBackup(inaccessibleBackup, inaccessibleSnapshot.raw));
  assert.equal(inaccessibleApp.writes.length, 0);
});

test("unverified rollback is surfaced as an uncertain partial restore and blocks further writes", async () => {
  const app = makeApp();
  const before = financeEngine.captureRestoreSnapshot();
  const backup = fullBundle(app);
  backup.students[0].name = "Restored name";
  app.failWriteOnce(STORAGE_KEYS.attendance);
  app.failWriteAfter(STORAGE_KEYS.students, 1);
  await assert.rejects(
    financeEngine.restoreAllBackup(backup, before.raw),
    (error) => error.code === "RESTORE_PARTIAL"
  );
  assert.notEqual(app.data.get(STORAGE_KEYS.students), before.raw.students);
  assert.equal(app.data.get(STORAGE_KEYS.attendance), before.raw.attendance);
});

abidjanTime.syncFromTimestamp(Date.now(), 0);
