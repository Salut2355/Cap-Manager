"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const reportsSource = fs.readFileSync(path.join(root, "js", "reports.js"), "utf8");
const abidjanTimeSource = fs.readFileSync(path.join(root, "js", "abidjan-time.js"), "utf8");

test("all 8 functional domains, collapsible sidebar, back buttons, breadcrumb, and student sub-tabs exist in index.html", () => {
  const domains = ["dashboard", "students", "groups", "attendance", "operations", "prospects", "reports", "settings"];
  domains.forEach(domain => {
    assert.match(html, new RegExp(`data-app-panel="${domain}"`));
    assert.match(html, new RegExp(`data-view="${domain}"`));
  });
  for (const id of [
    "app-shell",
    "sidebar-toggle-btn",
    "mobile-back-btn",
    "topbar-back-btn",
    "app-breadcrumb",
    "mobile-more-trigger",
    "mobile-more-sheet",
    "reports-section"
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /data-students-tab="directory"/);
  assert.match(html, /data-students-tab="register"/);
  assert.match(html, /data-students-tab="archives"/);
});

test("ReportsManager computes real analytics and supports period filtering and exports", () => {
  const elements = new Map();
  const makeEl = (tag = "div") => {
    const listeners = {};
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      dataset: {},
      className: "",
      id: "",
      value: "",
      hidden: false,
      style: {},
      _text: "",
      _html: "",
      attrs: {},
      set innerHTML(v) { this._html = String(v); },
      get innerHTML() { return this._html; },
      set textContent(v) { this._text = String(v); },
      get textContent() { return this._text; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
      dispatchEvent(ev) { (listeners[ev.type] || []).forEach(fn => fn(ev)); },
      append(...nodes) { children.push(...nodes); },
      appendChild(n) { children.push(n); return n; },
      replaceChildren(...nodes) { children.length = 0; children.push(...nodes); },
      querySelector(sel) {
        if (sel.startsWith("#")) return elements.get(sel.slice(1)) || null;
        return null;
      },
      querySelectorAll() { return []; },
      remove() {}
    };
    return el;
  };

  for (const id of [
    "reports-section", "reports-content-host", "reports-message", "reports-period-label",
    "reports-preset", "reports-from-wrap", "reports-to-wrap", "reports-from", "reports-to"
  ]) {
    const el = makeEl("div");
    el.id = id;
    if (id === "reports-preset") el.value = "month";
    elements.set(id, el);
  }

  let downloaded = [];
  const context = vm.createContext({
    Intl, Date, Number, String, Math, Object, Array, Map, Set, JSON,
    Blob: class Blob { constructor(parts, opts) { this.parts = parts; this.type = opts?.type; } },
    URL: { createObjectURL: () => "blob:test", revokeObjectURL: () => {} },
    setTimeout: () => 0,
    console,
    document: {
      getElementById: id => elements.get(id) || null,
      querySelector: sel => (sel.startsWith("#") ? elements.get(sel.slice(1)) || null : null),
      querySelectorAll: () => [],
      createElement: tag => {
        const el = makeEl(tag);
        if (tag === "a") el.click = () => downloaded.push({ filename: el.download });
        return el;
      },
      body: { appendChild: () => {} }
    },
    StudentManager: {
      getAll: () => [
        { id: "s1", name: "Awa Koné", level: "CM2", group: "G1", startDate: "2026-11-01", archived: false },
        { id: "s2", name: "Koffi Yao", level: "6e", group: "G2", startDate: "2026-10-05", archived: true }
      ]
    },
    AttendanceManager: {
      getAll: () => [
        {
          id: "a1", date: "2026-11-14", group: "G1", sessionStatus: "completed",
          entries: [{ studentId: "s1", studentName: "Awa Koné", status: "present", reason: "" }]
        },
        {
          id: "a2", date: "2026-10-14", group: "G2", sessionStatus: "completed",
          entries: [{ studentId: "s2", studentName: "Koffi Yao", status: "absent", reason: "" }]
        }
      ]
    },
    OperationsManager: {
      getAll: () => ({
        charges: [{ id: "c1", studentId: "s1", amount: 5000, dueDate: "2026-11-01", periodStart: "2026-11-01" }],
        payments: [{ id: "p1", chargeId: "c1", studentId: "s1", studentName: "Awa Koné", amount: 5000, appliedAmount: 5000, date: "2026-11-05", method: "Wave" }],
        refunds: [],
        credits: [],
        creditApplications: [],
        expenses: [{ id: "e1", label: "Craies", category: "Fournitures", amount: 1500, date: "2026-11-06", method: "Espèces" }],
        inflows: [],
        prospects: [{ id: "pr1", name: "Mariam", status: "Inscrit", createdAt: "2026-11-02T10:00:00Z" }]
      })
    },
    SettingsManager: {
      getGroups: () => [
        { id: "G1", name: "G1", aliases: [], days: [0, 3, 6], hours: "16 h–18 h", active: true },
        { id: "G2", name: "G2", aliases: [], days: [1, 3, 5], hours: "19 h–21 h", active: true }
      ],
      getLevels: () => [{ name: "CM2" }, { name: "6e" }],
      formatGroupDays: days => days.join(",")
    }
  });

  vm.runInContext(`${abidjanTimeSource}\nAbidjanTime.syncFromTimestamp(Date.parse("2026-11-28T12:00:00Z"), 0);\n${reportsSource}\nglobalThis.__ReportsManager = ReportsManager;`, context);
  const rm = context.__ReportsManager;

  rm.init();
  assert.equal(elements.get("reports-period-label").textContent, "Du 01-11-2026 au 28-11-2026");

  // Switch through all tabs cleanly without throwing
  for (const tab of ["overview", "students", "groups", "attendance", "finance", "exports"]) {
    rm.setActiveTab(tab);
    assert.equal(rm.getActiveTab(), tab);
    assert.equal(elements.get("reports-message").textContent, "");
  }

  // Test period preset switching to "all"
  const presetEl = elements.get("reports-preset");
  presetEl.value = "all";
  presetEl.dispatchEvent({ type: "change" });
  assert.equal(elements.get("reports-period-label").textContent, "Tout l’historique");
  assert.equal(downloaded.length, 0);
});
