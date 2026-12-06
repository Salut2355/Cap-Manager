"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const test = require("node:test");

const { STORAGE_KEYS } = require("../src/core/storage-recovery.ts");
const studentsStore = require("../src/core/students-store.ts");
const attendanceStore = require("../src/core/attendance-store.ts");
const financeEngine = require("../src/core/finance-engine.ts");
const abidjanTime = require("../src/core/abidjan-time.ts");

function createHarness(options = {}) {
  const values = new Map(Object.entries(options.initialValues || {}));
  const writes = [];
  let denyReads = false;
  let denyWrites = false;

  const localStorageMock = {
    getItem(key) {
      if (denyReads) throw new Error("Simulated storage read denial");
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      writes.push({ key, value: String(value) });
      if (denyWrites) throw new Error("Simulated storage write denial");
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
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
      randomUUID: () => "test-uuid",
      subtle: {
        digest: async (_algorithm, bytes) =>
          Uint8Array.from(createHash("sha256").update(Buffer.from(bytes)).digest()).buffer,
      },
    },
    configurable: true,
    writable: true,
  });

  return {
    values,
    writes,
    denyReads(value = true) { denyReads = value; },
    denyWrites(value = true) { denyWrites = value; },
  };
}

test("absent keys are empty in memory without automatic writes", () => {
  const harness = createHarness();
  assert.deepEqual(studentsStore.getAllStudents(), []);
  assert.deepEqual(attendanceStore.getAllAttendance(), []);
  assert.equal(Object.keys(financeEngine.readRawLedger()).length, 9);
  assert.equal(harness.writes.length, 0);
});

test("invalid operations data is not interpreted as an empty ledger", () => {
  const key = STORAGE_KEYS.operations;
  const raw = "{";
  const harness = createHarness({ initialValues: { [key]: raw } });
  assert.throws(
    () => financeEngine.readRawLedger(),
    (error) => error.code === "STORAGE_INVALID_JSON"
  );
  assert.equal(harness.writes.length, 0);
  assert.equal(harness.values.get(key), raw);
});

for (const [label, raw, expectedCode] of [
  ["empty strings", "", "STORAGE_EMPTY"],
  ["invalid JSON", "{", "STORAGE_INVALID_JSON"],
  ["non-array JSON roots", '{"student":true}', "STORAGE_INVALID_ROOT"],
]) {
  test(`student writes stop on ${label}`, async () => {
    const key = STORAGE_KEYS.students;
    const harness = createHarness({ initialValues: { [key]: raw } });

    await assert.rejects(
      studentsStore.addStudent({
        name: "Élève test",
        parent: "Responsable",
        phone: "00000000",
        level: "CP1",
        group: "G1",
        startDate: "2026-11-01",
      }),
      (error) => error.code === expectedCode
    );
    assert.equal(harness.writes.length, 0);
    assert.equal(harness.values.get(key), raw);
  });
}

for (const [opName, fn] of [
  [
    "update",
    () =>
      studentsStore.updateStudent("s1", {
        name: "Nom",
        parent: "Parent",
        phone: "00000000",
        level: "CP1",
        group: "G1",
      }),
  ],
  ["archive", () => studentsStore.setStudentArchived("s1", true)],
]) {
  test(`student ${opName} does not write after a read error`, async () => {
    const key = STORAGE_KEYS.students;
    const raw = "not-json";
    const harness = createHarness({ initialValues: { [key]: raw } });
    await assert.rejects(fn(), (error) => error.code === "STORAGE_INVALID_JSON");
    assert.equal(harness.writes.length, 0);
    assert.equal(harness.values.get(key), raw);
  });
}

test("inaccessible student storage does not lead to a write", async () => {
  const harness = createHarness();
  harness.denyReads();

  await assert.rejects(
    studentsStore.addStudent({
      name: "Élève test",
      parent: "Responsable",
      phone: "00000000",
      level: "CP1",
      group: "G1",
      startDate: "2026-11-01",
    }),
    (error) => ["STORAGE_ACCESS", "RECOVERY_STORAGE_ACCESS"].includes(error.code)
  );
  assert.equal(harness.writes.length, 0);
});

test("normal student add writes and verifies one complete array", async () => {
  const key = STORAGE_KEYS.students;
  const harness = createHarness({
    initialValues: { [key]: JSON.stringify([{ id: "existing" }]) },
  });

  await studentsStore.addStudent({
    name: "Nouvel élève",
    parent: "Responsable",
    phone: "00000000",
    level: "CP1",
    group: "G1",
    startDate: "2026-11-01",
  });

  assert.equal(harness.writes.length, 1);
  const saved = JSON.parse(harness.values.get(key));
  assert.deepEqual(saved.map((item) => item.id), ["existing", "test-uuid"]);
});

test("student tariff changes are date-stamped and enrollment terms stay anchored", async () => {
  const key = STORAGE_KEYS.students;
  const original = {
    id: "s1",
    name: "Élève",
    level: "CP2",
    parent: "Parent",
    phone: "00000000",
    group: "G1",
    startDate: "2026-01-31",
    createdAt: "2026-01-01T00:00:00.000Z",
    archived: false,
    archivedAt: null,
    registrationExempted: true,
    levelHistory: [{ level: "CP2", effectiveFrom: "2026-01-31" }],
    billingHistoryVerified: true,
  };
  const harness = createHarness({ initialValues: { [key]: JSON.stringify([original]) } });
  await studentsStore.updateStudent("s1", {
    name: "Élève",
    level: "6e",
    parent: "Parent",
    phone: "00000000",
    group: "G2",
    startDate: "2026-02-01",
    registrationExempted: false,
  });
  const saved = JSON.parse(harness.values.get(key))[0];
  assert.equal(saved.startDate, original.startDate);
  assert.equal(saved.registrationExempted, true);
  assert.equal(saved.level, "6e");
  assert.deepEqual(saved.levelHistory.map((item) => item.level), ["CP2", "6e"]);
});

test("attendance schedule follows the configured group weekdays", () => {
  createHarness();

  assert.equal(attendanceStore.isScheduledGroupDay("G1", "2026-11-01"), true);
  assert.equal(attendanceStore.isScheduledGroupDay("G1", "2026-11-04"), true);
  assert.equal(attendanceStore.isScheduledGroupDay("G1", "2026-11-07"), true);
  assert.equal(attendanceStore.isScheduledGroupDay("G1", "2026-11-02"), false);

  assert.equal(attendanceStore.isScheduledGroupDay("G2", "2026-11-02"), true);
  assert.equal(attendanceStore.isScheduledGroupDay("G2", "2026-11-04"), true);
  assert.equal(attendanceStore.isScheduledGroupDay("Groupe 2", "2026-11-03"), false);
  assert.equal(attendanceStore.isScheduledGroupDay("G2", "2026-11-07"), false);

  assert.equal(attendanceStore.isScheduledGroupDay("G3", "2026-11-07"), true);
  assert.equal(attendanceStore.isScheduledGroupDay("Groupe 3", "2026-11-06"), false);
});

test("JSON backup snapshot is captured only after every required store is readable", () => {
  createHarness({
    initialValues: {
      [STORAGE_KEYS.students]: JSON.stringify([{ id: "s1" }]),
      [STORAGE_KEYS.attendance]: "[]",
    },
  });
  const snapshot = financeEngine.captureRestoreSnapshot();
  assert.deepEqual(
    Object.keys(snapshot.bundle).sort(),
    ["application", "attendance", "exportedAt", "operations", "settings", "students", "version"].sort()
  );

  createHarness({
    initialValues: {
      [STORAGE_KEYS.students]: JSON.stringify([{ id: "s1" }]),
      [STORAGE_KEYS.attendance]: "invalid",
    },
  });
  assert.throws(() => financeEngine.captureRestoreSnapshot());
});

test("restore interface confirms a verified full pre-restore backup and restores all stores", async () => {
  const currentStudent = {
    id: "before",
    name: "Avant",
    level: "CP1",
    parent: "P",
    phone: "0",
    group: "G1",
    startDate: "2026-01-01",
    archived: false,
  };
  const replacementStudent = {
    id: "after",
    name: "Après",
    level: "CE1",
    parent: "P",
    phone: "1",
    group: "G2",
    startDate: "2026-02-01",
    archived: false,
  };
  const harness = createHarness({
    initialValues: {
      [STORAGE_KEYS.students]: JSON.stringify([currentStudent]),
      [STORAGE_KEYS.attendance]: "[]",
    },
  });
  const backup = {
    application: "CAP SAVOIR MANAGER",
    version: 4,
    exportedAt: "2026-11-09T00:00:00.000Z",
    students: [replacementStudent],
    attendance: [],
    operations: financeEngine.readRawLedger(),
  };
  const downloads = [];
  await financeEngine.restoreAllBackup(
    backup,
    undefined,
    (content, filename, type) => downloads.push({ content, filename, type })
  );
  assert.equal(downloads.length, 1);
  const prior = JSON.parse(downloads[0].content);
  assert.deepEqual(prior.students.map((item) => item.id), ["before"]);
  assert.ok(Array.isArray(prior.attendance));
  assert.ok(Array.isArray(prior.operations.credits));
  assert.equal(JSON.parse(harness.values.get(STORAGE_KEYS.students))[0].id, "after");
  assert.deepEqual(JSON.parse(harness.values.get(STORAGE_KEYS.attendance)), []);
  assert.ok(harness.values.has(STORAGE_KEYS.operations));
});

test("student write failure preserves the previous raw value and reports no commit", async () => {
  const key = STORAGE_KEYS.students;
  const raw = JSON.stringify([{ id: "existing" }]);
  const harness = createHarness({ initialValues: { [key]: raw } });
  harness.denyWrites();
  await assert.rejects(
    studentsStore.addStudent({
      name: "Élève test",
      parent: "Responsable",
      phone: "00000000",
      level: "CP1",
      group: "G1",
      startDate: "2026-11-01",
    }),
    (error) => error.code === "STORAGE_WRITE"
  );
  assert.equal(harness.values.get(key), raw);
});

test("attendance save stops before writing if prerequisite reads fail or attendance is invalid", async () => {
  const harness1 = createHarness({
    initialValues: {
      [STORAGE_KEYS.students]: "{",
      [STORAGE_KEYS.attendance]: "[]",
    },
  });
  await assert.rejects(
    attendanceStore.saveAttendanceSession({
      date: "2026-11-01",
      group: "G1",
      sessionStatus: "completed",
      entries: [{ studentId: "s1", studentName: "Élève", status: "present" }],
    }),
    (error) => error.code === "STORAGE_INVALID_JSON"
  );
  assert.equal(harness1.writes.length, 0);

  const harness2 = createHarness({
    initialValues: {
      [STORAGE_KEYS.students]: JSON.stringify([{ id: "s1", name: "Élève", group: "G1", archived: false }]),
      [STORAGE_KEYS.attendance]: "",
    },
  });
  await assert.rejects(
    attendanceStore.saveAttendanceSession({
      date: "2026-11-01",
      group: "G1",
      sessionStatus: "completed",
      entries: [{ studentId: "s1", studentName: "Élève", status: "present" }],
    }),
    (error) => error.code === "STORAGE_EMPTY"
  );
  assert.equal(harness2.writes.length, 0);
});

test("attendance write failure throws cleanly without claiming success", async () => {
  const harness = createHarness({
    initialValues: {
      [STORAGE_KEYS.students]: JSON.stringify([{ id: "s1", name: "Élève", group: "G1", archived: false }]),
      [STORAGE_KEYS.attendance]: "[]",
    },
  });
  harness.denyWrites();
  await assert.rejects(
    attendanceStore.saveAttendanceSession({
      date: "2026-11-01",
      group: "G1",
      sessionStatus: "completed",
      entries: [{ studentId: "s1", studentName: "Élève", status: "present" }],
    }),
    (error) => error.code === "STORAGE_WRITE"
  );
});

abidjanTime.syncFromTimestamp(Date.now(), 0);
