"use strict";

// Recherche globale légère (Section 6) : interroge les registres locaux réels
// sans ralentir l'application ni contourner les permissions.
const GlobalSearch = (() => {
  const MAX_RESULTS_PER_GROUP = 6;

  function formatDateDisplay(value) {
    if (typeof AbidjanTime !== "undefined") return AbidjanTime.formatDate(value);
    if (!value) return "";
    const text = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const [y, m, d] = text.split("-");
      return `${d}-${m}-${y}`;
    }
    return text;
  }

  function formatAmount(value) {
    return typeof AbidjanTime !== "undefined"
      ? AbidjanTime.formatMoney(value)
      : `${Math.round(Number(value || 0)).toLocaleString("fr-CI")} FCFA`;
  }

  function normalize(value) {
    return String(value ?? "").trim().toLocaleLowerCase("fr");
  }

  function queryAll(rawQuery) {
    const q = normalize(rawQuery);
    if (!q) return [];

    const results = [];

    // 1. Élèves (nom, parent, téléphone, niveau, groupe)
    if (typeof StudentManager !== "undefined") {
      try {
        const students = StudentManager.getAll();
        let count = 0;
        for (const student of students) {
          const hay = normalize([student.name, student.parent, student.phone, student.level, student.group].filter(Boolean).join(" "));
          if (!hay.includes(q)) continue;
          results.push({
            type: "Élève",
            tone: student.archived ? "neutral" : "success",
            title: student.name,
            subtitle: `${student.level} · ${student.group}${student.phone ? ` · ${student.phone}` : ""} · ${student.archived ? "Archivé" : "Actif"}`,
            open() {
              if (typeof App !== "undefined") App.showView?.("students");
              StudentManager.showDetails?.(student.id);
            }
          });
          count++;
          if (count >= MAX_RESULTS_PER_GROUP) break;
        }
      } catch {
        // Ignorer si registre bloqué
      }
    }

    // 2. Groupes
    if (typeof SettingsManager !== "undefined") {
      try {
        const groups = SettingsManager.getGroups(true);
        for (const group of groups) {
          const daysText = SettingsManager.formatGroupDays(group.days);
          const hay = normalize([group.name, ...(group.aliases || []), daysText, group.hours].join(" "));
          if (!hay.includes(q)) continue;
          results.push({
            type: "Groupe",
            tone: "info",
            title: `${group.name}${group.active === false ? " (inactif)" : ""}`,
            subtitle: `${daysText} · ${group.hours}`,
            open() {
              if (typeof App !== "undefined") App.showView?.("groups");
            }
          });
        }
      } catch {
        // Ignorer
      }
    }

    // 3. Prospects, paiements / reçus et transactions financières
    if (typeof OperationsManager !== "undefined") {
      try {
        const ledger = OperationsManager.getAll();

        // Prospects
        let prospectCount = 0;
        for (const prospect of ledger.prospects || []) {
          const hay = normalize([prospect.name, prospect.phone, prospect.level, prospect.group, prospect.status].filter(Boolean).join(" "));
          if (!hay.includes(q)) continue;
          results.push({
            type: "Prospect",
            tone: "lavender",
            title: prospect.name,
            subtitle: `${prospect.level || "Niveau"} · ${prospect.group || "Groupe"} · ${prospect.status || "À contacter"}${prospect.phone ? ` · ${prospect.phone}` : ""}`,
            open() {
              if (typeof App !== "undefined") App.showView?.("prospects");
              const searchEl = document.getElementById("prospect-search");
              if (searchEl) {
                searchEl.value = prospect.name;
                searchEl.dispatchEvent(new Event("input"));
              }
            }
          });
          prospectCount++;
          if (prospectCount >= MAX_RESULTS_PER_GROUP) break;
        }

        // Paiements & reçus (référence opérateur, N° papier, DIG-...)
        let payCount = 0;
        for (const payment of [...(ledger.payments || [])].reverse()) {
          const digitalId = `DIG-${payment.id}`;
          const hay = normalize([
            payment.studentName,
            digitalId,
            payment.reference,
            payment.paperReceipt,
            payment.method,
            payment.date,
            formatDateDisplay(payment.date),
            payment.amount
          ].filter(Boolean).join(" "));
          if (!hay.includes(q)) continue;
          const refs = [
            digitalId.slice(0, 12) + "…",
            payment.reference ? `Réf. ${payment.reference}` : "",
            payment.paperReceipt ? `Papier n° ${payment.paperReceipt}` : ""
          ].filter(Boolean).join(" · ");
          results.push({
            type: "Paiement / Reçu",
            tone: "accent",
            title: `${payment.studentName || "Élève"} — ${formatAmount(payment.amount)}`,
            subtitle: `${formatDateDisplay(payment.date)} · ${payment.method || "Paiement"}${refs ? ` · ${refs}` : ""}`,
            open() {
              if (typeof App !== "undefined") App.showView?.("operations", { subTab: "journal" });
              const opsSearch = document.getElementById("operations-search");
              if (opsSearch) {
                opsSearch.value = payment.paperReceipt || payment.reference || payment.studentName || "";
                opsSearch.dispatchEvent(new Event("input"));
              }
            }
          });
          payCount++;
          if (payCount >= MAX_RESULTS_PER_GROUP) break;
        }

        // Dépenses, remboursements & autres entrées
        const otherOps = [
          ...(ledger.expenses || []).map(item => ({
            type: "Dépense",
            tone: "warning",
            title: `${item.label} — ${formatAmount(item.amount)}`,
            subtitle: `${formatDateDisplay(item.date)} · ${item.category || "Dépense"} · ${item.method || ""}`,
            searchTerm: item.label,
            hay: normalize([item.label, item.category, item.method, item.date, formatDateDisplay(item.date), item.amount].filter(Boolean).join(" "))
          })),
          ...(ledger.refunds || []).map(item => ({
            type: "Remboursement",
            tone: "danger",
            title: `${item.studentName || "Élève"} — ${formatAmount(item.amount)}`,
            subtitle: `${formatDateDisplay(item.date)} · ${item.reason || "Remboursement"}`,
            searchTerm: item.studentName || item.reason || "",
            hay: normalize([item.studentName, item.reason, item.reference, item.method, item.date, item.amount].filter(Boolean).join(" "))
          })),
          ...(ledger.inflows || []).map(item => ({
            type: "Autre recette",
            tone: "success",
            title: `${item.label} — ${formatAmount(item.amount)}`,
            subtitle: `${formatDateDisplay(item.date)} · ${item.source || "Recette"}`,
            searchTerm: item.label,
            hay: normalize([item.label, item.source, item.date, item.amount].filter(Boolean).join(" "))
          }))
        ];

        let opsCount = 0;
        for (const op of otherOps) {
          if (!op.hay.includes(q)) continue;
          results.push({
            type: op.type,
            tone: op.tone,
            title: op.title,
            subtitle: op.subtitle,
            open() {
              if (typeof App !== "undefined") App.showView?.("operations", { subTab: "journal" });
              const opsSearch = document.getElementById("operations-search");
              if (opsSearch) {
                opsSearch.value = op.searchTerm;
                opsSearch.dispatchEvent(new Event("input"));
              }
            }
          });
          opsCount++;
          if (opsCount >= MAX_RESULTS_PER_GROUP) break;
        }
      } catch {
        // Ignorer si registre bloqué
      }
    }

    return results;
  }

  function renderResults(queryText) {
    const host = document.getElementById("global-search-results");
    if (!host) return;
    host.replaceChildren();

    const trimmed = String(queryText || "").trim();
    if (!trimmed) {
      const hint = document.createElement("p");
      hint.className = "empty-state";
      hint.textContent = "Saisissez un nom d’élève, téléphone, groupe, prospect, référence opérateur ou numéro de reçu.";
      host.appendChild(hint);
      return;
    }

    const items = queryAll(trimmed);
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = `Aucun résultat pour « ${trimmed} ».`;
      host.appendChild(empty);
      return;
    }

    items.forEach(item => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "global-search-item";

      const badge = document.createElement("span");
      badge.className = `search-type-tag tone-${item.tone || "info"}`;
      badge.textContent = item.type;

      const copy = document.createElement("span");
      copy.className = "global-search-copy";
      const strong = document.createElement("strong");
      strong.textContent = item.title;
      const small = document.createElement("small");
      small.textContent = item.subtitle;
      copy.append(strong, small);

      btn.append(badge, copy);
      btn.addEventListener("click", () => {
        closeDialog();
        item.open();
      });
      host.appendChild(btn);
    });
  }

  function openDialog() {
    const dialog = document.getElementById("global-search-dialog");
    const input = document.getElementById("global-search-input");
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    renderResults(input?.value || "");
    requestAnimationFrame?.(() => input?.focus());
  }

  function closeDialog() {
    const dialog = document.getElementById("global-search-dialog");
    if (dialog?.open) dialog.close();
  }

  function init() {
    const dialog = document.getElementById("global-search-dialog");
    const input = document.getElementById("global-search-input");
    const closeBtn = document.getElementById("global-search-close");
    if (!dialog || !input) return;

    document.querySelectorAll("[data-open-global-search]").forEach(btn => {
      btn.addEventListener("click", openDialog);
    });
    closeBtn?.addEventListener("click", closeDialog);
    dialog.addEventListener("click", event => {
      if (event.target === dialog) closeDialog();
    });
    input.addEventListener("input", () => renderResults(input.value));

    document.addEventListener("keydown", event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openDialog();
      }
    });
  }

  return { init, queryAll, openDialog, closeDialog };
})();
