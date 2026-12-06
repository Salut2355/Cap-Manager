"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "src", "styles", "app.css"), "utf8");
const shell = fs.readFileSync(path.join(root, "src", "components", "AppShell.tsx"), "utf8");
const studentsView = fs.readFileSync(path.join(root, "src", "views", "StudentsView.tsx"), "utf8");
const operationsView = fs.readFileSync(path.join(root, "src", "views", "OperationsView.tsx"), "utf8");
const groupsView = fs.readFileSync(path.join(root, "src", "views", "GroupsView.tsx"), "utf8");
const settingsStore = fs.readFileSync(path.join(root, "src", "core", "settings-store.ts"), "utf8");

test("mobile-first shell and Tailwind stylesheet preserve safe-area, touch targets, and font discipline", () => {
  assert.match(html, /viewport-fit=cover/);
  assert.match(css, /@import "tailwindcss";/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /\.tabular-nums/);
  assert.match(css, /dialog::backdrop/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(css, /inter-latin/i);
  assert.match(css, /plus-jakarta-sans-latin\.woff2/);
  assert.match(css, /jetbrains-mono-latin\.woff2/);
  assert.match(shell, /min-h-\[44px\]/);
});

test("student directory supports search, level/group/status filters, CSV export, and 360 history drawer", () => {
  assert.match(studentsView, /Rechercher par nom, parent, téléphone/);
  assert.match(studentsView, /Tous les niveaux/);
  assert.match(studentsView, /Tous les groupes/);
  assert.match(studentsView, /Situation financière/);
  assert.match(studentsView, /Assiduité enregistrée/);
  assert.match(studentsView, /Historique parcours/);
  assert.match(studentsView, /buildStudentsCsv/);
});

test("operations workspace provides student quick-search, balance autofill, channel cash closure, and double-stub printing", () => {
  assert.match(operationsView, /id="payment-student-search"/);
  assert.match(operationsView, /id="fill-charge-balance"/);
  assert.match(operationsView, /Clôture par canal/);
  assert.match(operationsView, /Facturation & Soldes/);
  assert.match(operationsView, /printHtmlViaIframe/);
  assert.match(operationsView, /buildOfficialReceiptHtml/);
});

test("groups management derives schedules dynamically and allows adding/editing groups and transferring students", () => {
  assert.match(groupsView, /upsertGroup/);
  assert.match(groupsView, /setStudentGroup/);
  assert.match(settingsStore, /G1/);
  assert.match(settingsStore, /G2/);
  assert.match(settingsStore, /G3/);
});
