"use strict";

// Domaine 7 : Rapports et analyses par période de CAP SAVOIR MANAGER
const ReportsManager = (() => {
  let activeTab = "overview";
  let periodPreset = "month";
  let customFrom = "";
  let customTo = "";

  function todayDate() {
    if (typeof AbidjanTime !== "undefined") return AbidjanTime.todayDate();
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Abidjan", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date()).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function formatDateDisplay(value) {
    if (typeof AbidjanTime !== "undefined") return AbidjanTime.formatDate(value);
    if (!value) return "Date non renseignée";
    const text = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const [year, month, day] = text.split("-");
      return `${day}-${month}-${year}`;
    }
    return text;
  }

  function formatAmount(value) {
    return typeof AbidjanTime !== "undefined"
      ? AbidjanTime.formatMoney(value)
      : `${Math.round(Number(value || 0)).toLocaleString("fr-CI")} FCFA`;
  }

  function addCalendarMonths(dateStr, deltaMonths) {
    const [year, month] = dateStr.split("-").map(Number);
    const d = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
    return d.toISOString().slice(0, 10);
  }

  function lastDayOfMonth(yearMonth) {
    const [year, month] = yearMonth.split("-").map(Number);
    return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  }

  function getPeriodRange() {
    const today = todayDate();
    if (periodPreset === "all") {
      return { from: "", to: "", label: "Tout l’historique" };
    }
    if (periodPreset === "prev-month") {
      const prevStart = addCalendarMonths(today, -1);
      const prevEnd = lastDayOfMonth(prevStart.slice(0, 7));
      return {
        from: prevStart,
        to: prevEnd,
        label: `Du ${formatDateDisplay(prevStart)} au ${formatDateDisplay(prevEnd)}`
      };
    }
    if (periodPreset === "quarter") {
      const from = addCalendarMonths(today, -2);
      return {
        from,
        to: today,
        label: `Du ${formatDateDisplay(from)} au ${formatDateDisplay(today)}`
      };
    }
    if (periodPreset === "year") {
      const from = `${today.slice(0, 4)}-01-01`;
      return {
        from,
        to: today,
        label: `Du ${formatDateDisplay(from)} au ${formatDateDisplay(today)}`
      };
    }
    if (periodPreset === "custom") {
      const from = customFrom || `${today.slice(0, 7)}-01`;
      const to = customTo || today;
      return {
        from,
        to,
        label: `Du ${formatDateDisplay(from)} au ${formatDateDisplay(to)}`
      };
    }
    // Default: current month
    const from = `${today.slice(0, 7)}-01`;
    return {
      from,
      to: today,
      label: `Du ${formatDateDisplay(from)} au ${formatDateDisplay(today)}`
    };
  }

  function inPeriod(dateStr, range) {
    if (!range.from && !range.to) return true;
    const d = String(dateStr || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    if (range.from && d < range.from) return false;
    if (range.to && d > range.to) return false;
    return true;
  }

  function computeAnalytics() {
    const range = getPeriodRange();
    const students = StudentManager.getAll();
    const attendance = AttendanceManager.getAll();
    const ledger = OperationsManager.getAll();
    const groupsConfig = typeof SettingsManager !== "undefined"
      ? SettingsManager.getGroups(true)
      : [
          { id: "G1", name: "G1", aliases: ["Groupe 1"], days: [0, 3, 6], hours: "16 h–18 h", active: true },
          { id: "G2", name: "G2", aliases: ["Groupe 2"], days: [1, 3, 5], hours: "19 h–21 h", active: true },
          { id: "G3", name: "G3", aliases: ["Groupe 3"], days: [6], hours: "19 h–21 h", active: true }
        ];

    const activeStudents = students.filter(s => !s.archived);
    const archivedStudents = students.filter(s => s.archived);
    const enrolledInPeriod = students.filter(s => inPeriod(s.startDate, range));

    // Finances in period
    const chargesInPeriod = ledger.charges.filter(c => inPeriod(c.dueDate || c.periodStart, range));
    const paymentsInPeriod = ledger.payments.filter(p => inPeriod(p.date, range));
    const refundsInPeriod = ledger.refunds.filter(r => inPeriod(r.date, range));
    const creditsInPeriod = ledger.credits.filter(c => inPeriod(String(c.createdAt || "").slice(0, 10), range));
    const creditAppsInPeriod = ledger.creditApplications.filter(a => inPeriod(String(a.appliedAt || "").slice(0, 10), range));
    const expensesInPeriod = ledger.expenses.filter(e => inPeriod(e.date, range));
    const inflowsInPeriod = ledger.inflows.filter(i => inPeriod(i.date, range));

    const billedPeriod = chargesInPeriod.reduce((sum, c) => sum + c.amount, 0);
    const paidGrossPeriod = paymentsInPeriod.reduce((sum, p) => sum + p.amount, 0);
    const refundedPeriod = refundsInPeriod.reduce((sum, r) => sum + r.amount, 0);
    const paidNetPeriod = Math.max(0, paidGrossPeriod - refundedPeriod);
    const expensesPeriod = expensesInPeriod.reduce((sum, e) => sum + e.amount, 0);
    const inflowsPeriod = inflowsInPeriod.reduce((sum, i) => sum + i.amount, 0);
    const netCashPeriod = paidGrossPeriod - refundedPeriod + inflowsPeriod - expensesPeriod;
    const recoveryRate = billedPeriod > 0 ? Math.min(100, Math.round((paidNetPeriod / billedPeriod) * 100)) : null;

    // Charge balances (global & per student)
    const chargeRemaining = charge => {
      const applied = ledger.payments.filter(p => p.chargeId === charge.id).reduce((s, p) => s + (p.appliedAmount ?? p.amount), 0);
      const ref = ledger.refunds.filter(r => r.chargeId === charge.id).reduce((s, r) => s + (r.chargeAmount ?? r.amount), 0);
      const cred = ledger.creditApplications.filter(a => a.chargeId === charge.id).reduce((s, a) => s + a.amount, 0);
      return Math.max(0, charge.amount - applied + ref - cred);
    };

    const studentFinances = students.map(s => {
      const stuCharges = ledger.charges.filter(c => c.studentId === s.id);
      const billed = stuCharges.reduce((sum, c) => sum + c.amount, 0);
      const remaining = stuCharges.reduce((sum, c) => sum + chargeRemaining(c), 0);
      const settled = Math.max(0, billed - remaining);
      const periodPaid = paymentsInPeriod.filter(p => p.studentId === s.id).reduce((sum, p) => sum + p.amount, 0);
      return { student: s, billed, settled, remaining, periodPaid };
    });

    // Attendance in period
    const sessionsInPeriod = attendance.filter(r => inPeriod(r.date, range));
    const completedSessions = sessionsInPeriod.filter(r => (r.sessionStatus || "completed") === "completed");
    const plannedSessions = sessionsInPeriod.filter(r => r.sessionStatus === "planned");
    const cancelledSessions = sessionsInPeriod.filter(r => r.sessionStatus === "cancelled");
    const attTotals = { present: 0, late: 0, excused: 0, absent: 0 };
    const perStudentAttendance = new Map();

    completedSessions.forEach(session => {
      (session.entries || []).forEach(entry => {
        if (attTotals[entry.status] !== undefined) attTotals[entry.status]++;
        const current = perStudentAttendance.get(entry.studentId) || {
          id: entry.studentId,
          name: entry.studentName || students.find(s => s.id === entry.studentId)?.name || "Élève",
          present: 0,
          late: 0,
          excused: 0,
          absent: 0
        };
        if (current[entry.status] !== undefined) current[entry.status]++;
        perStudentAttendance.set(entry.studentId, current);
      });
    });
    const totalCheckins = attTotals.present + attTotals.late + attTotals.excused + attTotals.absent;
    const attendanceRate = totalCheckins > 0
      ? Math.round(((attTotals.present + attTotals.late) / totalCheckins) * 100)
      : null;

    // Prospects in period
    const prospectsInPeriod = ledger.prospects.filter(p => inPeriod(String(p.createdAt || "").slice(0, 10), range));
    const convertedInPeriod = prospectsInPeriod.filter(p => p.status === "Inscrit").length;
    const conversionRate = prospectsInPeriod.length > 0
      ? Math.round((convertedInPeriod / prospectsInPeriod.length) * 100)
      : null;

    // Breakdown by school level
    const configuredLevels = typeof SettingsManager !== "undefined"
      ? SettingsManager.getLevels(true).map(l => l.name)
      : ["CP1", "CP2", "CE1", "CE2", "CM1", "CM2", "6e", "5e", "4e"];
    const levelNames = [...new Set([...configuredLevels, ...students.map(s => s.level).filter(Boolean)])];
    const byLevel = levelNames.map(level => {
      const levelStudents = students.filter(s => s.level === level);
      const levelActive = levelStudents.filter(s => !s.archived);
      const levelIds = new Set(levelStudents.map(s => s.id));
      const fin = studentFinances.filter(f => levelIds.has(f.student.id));
      const billed = fin.reduce((s, f) => s + f.billed, 0);
      const settled = fin.reduce((s, f) => s + f.settled, 0);
      const remaining = fin.reduce((s, f) => s + f.remaining, 0);
      return {
        level,
        activeCount: levelActive.length,
        archivedCount: levelStudents.length - levelActive.length,
        newInPeriod: enrolledInPeriod.filter(s => s.level === level).length,
        billed,
        settled,
        remaining
      };
    }).filter(row => row.activeCount > 0 || row.archivedCount > 0 || row.billed > 0);

    // Breakdown by group
    const byGroup = groupsConfig.map(g => {
      const keys = [g.name, ...(Array.isArray(g.aliases) ? g.aliases : [])];
      const members = activeStudents.filter(s => keys.includes(s.group));
      const grpSessions = completedSessions.filter(r => keys.includes(r.group));
      const grpTotals = { present: 0, late: 0, excused: 0, absent: 0 };
      grpSessions.forEach(s => (s.entries || []).forEach(e => {
        if (grpTotals[e.status] !== undefined) grpTotals[e.status]++;
      }));
      const grpCheckins = grpTotals.present + grpTotals.late + grpTotals.excused + grpTotals.absent;
      const rate = grpCheckins > 0 ? Math.round(((grpTotals.present + grpTotals.late) / grpCheckins) * 100) : null;
      return {
        group: g.name,
        schedule: typeof SettingsManager !== "undefined" ? `${SettingsManager.formatGroupDays(g.days)} · ${g.hours}` : g.hours,
        activeCount: members.length,
        sharePct: activeStudents.length > 0 ? Math.round((members.length / activeStudents.length) * 100) : 0,
        completedCount: grpSessions.length,
        plannedOrCancelled: sessionsInPeriod.filter(r => keys.includes(r.group) && r.sessionStatus !== "completed").length,
        rate,
        totals: grpTotals
      };
    });

    // Payment methods breakdown
    const methodMap = new Map();
    paymentsInPeriod.forEach(p => {
      const m = p.method || "Non renseigné";
      const cur = methodMap.get(m) || { method: m, count: 0, amount: 0 };
      cur.count++;
      cur.amount += p.amount;
      methodMap.set(m, cur);
    });
    const paymentMethods = [...methodMap.values()].sort((a, b) => b.amount - a.amount);

    // Expense categories breakdown
    const expenseCatMap = new Map();
    expensesInPeriod.forEach(e => {
      const cat = String(e.category || "Sans catégorie").trim() || "Sans catégorie";
      const cur = expenseCatMap.get(cat) || { category: cat, count: 0, amount: 0 };
      cur.count++;
      cur.amount += e.amount;
      expenseCatMap.set(cat, cur);
    });
    const expenseCategories = [...expenseCatMap.values()].sort((a, b) => b.amount - a.amount);

    return {
      range,
      students,
      activeStudents,
      archivedStudents,
      enrolledInPeriod,
      chargesInPeriod,
      paymentsInPeriod,
      refundsInPeriod,
      creditsInPeriod,
      creditAppsInPeriod,
      expensesInPeriod,
      inflowsInPeriod,
      billedPeriod,
      paidGrossPeriod,
      refundedPeriod,
      paidNetPeriod,
      expensesPeriod,
      inflowsPeriod,
      netCashPeriod,
      recoveryRate,
      studentFinances,
      completedSessions,
      plannedSessions,
      cancelledSessions,
      attTotals,
      totalCheckins,
      attendanceRate,
      perStudentAttendance: [...perStudentAttendance.values()],
      prospectsInPeriod,
      convertedInPeriod,
      conversionRate,
      byLevel,
      byGroup,
      paymentMethods,
      expenseCategories
    };
  }

  function downloadFile(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function toCsv(headers, rows) {
    const escapeCell = value => {
      let text = String(value ?? "");
      if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
      }
      return `"${text.replace(/"/g, '""')}"`;
    };
    return "\uFEFF" + [headers, ...rows].map(row => row.map(escapeCell).join(";")).join("\r\n");
  }

  function exportFinanceCsv(data) {
    const headers = ["Date", "Type", "Libellé / Élève", "Catégorie / Moyen", "Montant (FCFA)", "Référence"];
    const rows = [
      ...data.paymentsInPeriod.map(p => [formatDateDisplay(p.date), "Paiement", p.studentName || "", p.method || "", p.amount, p.reference || p.paperReceipt || ""]),
      ...data.refundsInPeriod.map(r => [formatDateDisplay(r.date), "Remboursement", r.studentName || "", r.method || "", -r.amount, r.reason || ""]),
      ...data.expensesInPeriod.map(e => [formatDateDisplay(e.date), "Dépense", e.label || "", `${e.category || ""} (${e.method || ""})`, -e.amount, ""]),
      ...data.inflowsInPeriod.map(i => [formatDateDisplay(i.date), "Autre recette", i.label || "", i.source || "", i.amount, ""])
    ];
    downloadFile(toCsv(headers, rows), `cap-savoir-rapport-financier-${todayDate()}.csv`, "text/csv;charset=utf-8");
  }

  function exportAttendanceCsv(data) {
    const headers = ["Date", "Groupe", "État séance", "Élève", "Statut", "Motif"];
    const statusLabels = { present: "Présent", late: "En retard", excused: "Absence justifiée", absent: "Absence non justifiée" };
    const rows = [];
    data.completedSessions.forEach(session => {
      (session.entries || []).forEach(entry => {
        rows.push([
          formatDateDisplay(session.date),
          session.group,
          "Réalisée",
          entry.studentName || "",
          statusLabels[entry.status] || entry.status,
          entry.reason || ""
        ]);
      });
    });
    downloadFile(toCsv(headers, rows), `cap-savoir-rapport-presences-${todayDate()}.csv`, "text/csv;charset=utf-8");
  }

  function exportStudentsFinanceCsv(data) {
    const headers = ["Nom", "Niveau", "Groupe", "Date début", "Statut", "Total facturé (FCFA)", "Réglé net (FCFA)", "Solde dû (FCFA)"];
    const rows = data.studentFinances.map(({ student, billed, settled, remaining }) => [
      student.name,
      student.level,
      student.group,
      formatDateDisplay(student.startDate),
      student.archived ? "Archivé" : "Actif",
      billed,
      settled,
      remaining
    ]);
    downloadFile(toCsv(headers, rows), `cap-savoir-bilan-eleves-${todayDate()}.csv`, "text/csv;charset=utf-8");
  }

  function exportJsonReport(data) {
    const payload = {
      application: "CAP SAVOIR MANAGER",
      type: "rapport_analytique",
      generatedAt: typeof AbidjanTime !== "undefined" ? AbidjanTime.nowIso() : new Date().toISOString(),
      timeZone: "Africa/Abidjan",
      period: data.range,
      summary: {
        activeStudents: data.activeStudents.length,
        archivedStudents: data.archivedStudents.length,
        enrolledInPeriod: data.enrolledInPeriod.length,
        completedSessions: data.completedSessions.length,
        attendanceRatePct: data.attendanceRate,
        billedPeriodXOF: data.billedPeriod,
        paidGrossPeriodXOF: data.paidGrossPeriod,
        refundedPeriodXOF: data.refundedPeriod,
        expensesPeriodXOF: data.expensesPeriod,
        inflowsPeriodXOF: data.inflowsPeriod,
        netCashPeriodXOF: data.netCashPeriod
      },
      byLevel: data.byLevel,
      byGroup: data.byGroup,
      paymentMethods: data.paymentMethods,
      expenseCategories: data.expenseCategories
    };
    downloadFile(JSON.stringify(payload, null, 2), `cap-savoir-rapport-${todayDate()}.json`, "application/json");
  }

  function metricCard(value, label, tone, sub) {
    const card = document.createElement("article");
    card.className = "metric-card";
    if (tone) card.dataset.tone = tone;
    const strong = document.createElement("strong");
    strong.textContent = value;
    const caption = document.createElement("span");
    caption.textContent = label;
    card.append(strong, caption);
    if (sub) {
      const small = document.createElement("small");
      small.textContent = sub;
      card.appendChild(small);
    }
    return card;
  }

  function renderPanelContent(host, data) {
    host.replaceChildren();

    if (activeTab === "overview") {
      const grid = document.createElement("div");
      grid.className = "metrics-grid";
      grid.append(
        metricCard(String(data.activeStudents.length), "Élèves actifs", "navy", `${data.enrolledInPeriod.length} inscrit(s) sur la période · ${data.archivedStudents.length} archivé(s)`),
        metricCard(data.attendanceRate !== null ? `${data.attendanceRate} %` : "—", "Taux de présence", "positive", `${data.completedSessions.length} séance(s) réalisée(s) sur la période`),
        metricCard(formatAmount(data.paidNetPeriod), "Encaissements nets", "positive", data.recoveryRate !== null ? `Recouvrement : ${data.recoveryRate} % sur ${formatAmount(data.billedPeriod)}` : `${data.paymentsInPeriod.length} paiement(s)`),
        metricCard(formatAmount(data.netCashPeriod), "Résultat net de période", "accent", `Dépenses : ${formatAmount(data.expensesPeriod)} · Autres entrées : ${formatAmount(data.inflowsPeriod)}`)
      );
      host.appendChild(grid);

      const cols = document.createElement("div");
      cols.className = "dashboard-columns";

      const highlightsCard = document.createElement("section");
      highlightsCard.className = "surface";
      highlightsCard.innerHTML = `<div class="section-heading"><div><p class="eyebrow">AIDE À LA DÉCISION</p><h3>Points clés de la période</h3></div></div>`;
      const highlightsList = document.createElement("div");
      highlightsList.className = "dashboard-list";

      const unpaidStudents = data.studentFinances.filter(f => !f.student.archived && f.remaining > 0);
      const totalOutstanding = unpaidStudents.reduce((s, f) => s + f.remaining, 0);
      const absAlertStudents = data.perStudentAttendance.filter(s => s.absent >= 2);
      const items = [
        ["Soldes élèves en attente", `${unpaidStudents.length} élève(s) actif(s) avec solde dû`, formatAmount(totalOutstanding)],
        ["Assiduité à surveiller", `${absAlertStudents.length} élève(s) avec 2+ absences non justifiées`, `${data.attTotals.absent} abs. non just.`],
        ["Prospection sur la période", `${data.prospectsInPeriod.length} nouveau(x) contact(s)`, data.conversionRate !== null ? `${data.conversionRate} % inscrits` : "Aucun contact"],
        ["Rapprochement & charges", `${data.chargesInPeriod.length} échéance(s) sur la période`, formatAmount(data.billedPeriod)]
      ];
      items.forEach(([titleText, subText, rightText]) => {
        const row = document.createElement("div");
        row.className = "dashboard-list-item";
        const left = document.createElement("div");
        const st = document.createElement("strong"); st.textContent = titleText;
        const sm = document.createElement("small"); sm.textContent = subText;
        left.append(st, sm);
        const right = document.createElement("span");
        right.className = "dashboard-list-amount";
        right.textContent = rightText;
        row.append(left, right);
        highlightsList.appendChild(row);
      });
      highlightsCard.appendChild(highlightsList);

      const groupsMiniCard = document.createElement("section");
      groupsMiniCard.className = "surface";
      groupsMiniCard.innerHTML = `<div class="section-heading"><div><p class="eyebrow">ACTIVITÉ DES GROUPES</p><h3>Effectifs &amp; séances</h3></div><button type="button" class="text-action" data-report-tab="groups">Détailler</button></div>`;
      const grpList = document.createElement("div");
      grpList.className = "dashboard-list";
      data.byGroup.forEach(g => {
        const row = document.createElement("div");
        row.className = "dashboard-list-item";
        const left = document.createElement("div");
        const st = document.createElement("strong"); st.textContent = `${g.group} (${g.activeCount} élève${g.activeCount > 1 ? "s" : ""})`;
        const sm = document.createElement("small"); sm.textContent = `${g.completedCount} séance(s) réalisée(s) · ${g.schedule}`;
        left.append(st, sm);
        const right = document.createElement("span");
        right.className = "dashboard-list-amount";
        right.textContent = g.rate !== null ? `${g.rate} %` : "—";
        row.append(left, right);
        grpList.appendChild(row);
      });
      groupsMiniCard.appendChild(grpList);
      groupsMiniCard.querySelector("[data-report-tab]")?.addEventListener("click", () => setActiveTab("groups"));

      cols.append(highlightsCard, groupsMiniCard);
      host.appendChild(cols);
      return;
    }

    if (activeTab === "students") {
      const lvlCard = document.createElement("section");
      lvlCard.className = "surface";
      lvlCard.innerHTML = `<div class="section-heading"><div><p class="eyebrow">RAPPORTS SCOLAIRES</p><h3>Répartition et bilan financier par niveau</h3></div></div>`;
      if (!data.byLevel.length) {
        lvlCard.innerHTML += `<p class="empty-state">Aucun élève enregistré pour produire un rapport par niveau.</p>`;
      } else {
        const list = document.createElement("div");
        list.className = "dashboard-list";
        data.byLevel.forEach(row => {
          const item = document.createElement("div");
          item.className = "dashboard-list-item";
          const left = document.createElement("div");
          const title = document.createElement("strong");
          title.textContent = `${row.level} · ${row.activeCount} actif(s)${row.archivedCount ? ` · ${row.archivedCount} archivé(s)` : ""}`;
          const sub = document.createElement("small");
          sub.textContent = `Facturé : ${formatAmount(row.billed)} · Réglé net : ${formatAmount(row.settled)} · Nouveaux sur la période : ${row.newInPeriod}`;
          left.append(title, sub);
          const right = document.createElement("span");
          right.className = "dashboard-list-amount";
          right.textContent = `Dû : ${formatAmount(row.remaining)}`;
          item.append(left, right);
          list.appendChild(item);
        });
        lvlCard.appendChild(list);
      }

      const dueCard = document.createElement("section");
      dueCard.className = "surface";
      dueCard.innerHTML = `<div class="section-heading"><div><p class="eyebrow">SUIVI INDIVIDUEL</p><h3>Élèves avec solde restant dû</h3></div></div>`;
      const dueRows = data.studentFinances.filter(f => !f.student.archived && f.remaining > 0).sort((a, b) => b.remaining - a.remaining);
      if (!dueRows.length) {
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = "Aucun solde impayé sur les échéances générées.";
        dueCard.appendChild(empty);
      } else {
        const list = document.createElement("div");
        list.className = "dashboard-list";
        dueRows.forEach(({ student, billed, settled, remaining }) => {
          const item = document.createElement("div");
          item.className = "dashboard-list-item";
          const left = document.createElement("div");
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "report-link-btn";
          btn.textContent = `${student.name} (${student.level} · ${student.group})`;
          btn.addEventListener("click", () => StudentManager?.showDetails?.(student.id));
          const sub = document.createElement("small");
          sub.textContent = `Facturé : ${formatAmount(billed)} · Réglé : ${formatAmount(settled)}`;
          left.append(btn, sub);
          const right = document.createElement("span");
          right.className = "dashboard-list-amount";
          right.textContent = formatAmount(remaining);
          item.append(left, right);
          list.appendChild(item);
        });
        dueCard.appendChild(list);
      }
      host.append(lvlCard, dueCard);
      return;
    }

    if (activeTab === "groups") {
      const grpCard = document.createElement("section");
      grpCard.className = "surface";
      grpCard.innerHTML = `<div class="section-heading"><div><p class="eyebrow">ORGANISATION &amp; CAPACITÉ</p><h3>Analyse détaillée par groupe</h3></div></div>`;
      const list = document.createElement("div");
      list.className = "dashboard-list";
      data.byGroup.forEach(g => {
        const item = document.createElement("div");
        item.className = "dashboard-list-item";
        const left = document.createElement("div");
        const st = document.createElement("strong");
        st.textContent = `${g.group} · ${g.activeCount} élève(s) (${g.sharePct} %)`;
        const sm = document.createElement("small");
        sm.textContent = `${g.schedule} · ${g.completedCount} séance(s) réalisée(s) · ${g.totals.present} présents, ${g.totals.late} retards, ${g.totals.excused + g.totals.absent} absences`;
        left.append(st, sm);
        const right = document.createElement("span");
        right.className = "dashboard-list-amount";
        right.textContent = g.rate !== null ? `${g.rate} % assiduité` : "Aucune séance";
        item.append(left, right);
        list.appendChild(item);
      });
      grpCard.appendChild(list);
      host.appendChild(grpCard);
      return;
    }

    if (activeTab === "attendance") {
      const grid = document.createElement("div");
      grid.className = "metrics-grid";
      grid.append(
        metricCard(String(data.completedSessions.length), "Séances réalisées", "navy", `${data.plannedSessions.length} prévue(s) · ${data.cancelledSessions.length} annulée(s)`),
        metricCard(String(data.attTotals.present), "Présents", "positive", data.totalCheckins ? `${Math.round((data.attTotals.present / data.totalCheckins) * 100)} % des pointages` : "Aucun pointage"),
        metricCard(String(data.attTotals.late), "En retard", "accent", data.totalCheckins ? `${Math.round((data.attTotals.late / data.totalCheckins) * 100)} % des pointages` : "Aucun pointage"),
        metricCard(`${data.attTotals.excused} / ${data.attTotals.absent}`, "Abs. justifiées / non just.", "", data.attendanceRate !== null ? `Assiduité globale : ${data.attendanceRate} %` : "Non calculable")
      );

      const stuAttCard = document.createElement("section");
      stuAttCard.className = "surface";
      stuAttCard.innerHTML = `<div class="section-heading"><div><p class="eyebrow">SUIVI INDIVIDUEL DES PRÉSENCES</p><h3>Synthèse par élève sur la période</h3></div></div>`;
      if (!data.perStudentAttendance.length) {
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = "Aucune séance réalisée enregistrée sur la période sélectionnée.";
        stuAttCard.appendChild(empty);
      } else {
        const sorted = [...data.perStudentAttendance].sort((a, b) => (b.absent + b.late) - (a.absent + a.late) || a.name.localeCompare(b.name, "fr"));
        const list = document.createElement("div");
        list.className = "dashboard-list";
        sorted.forEach(s => {
          const total = s.present + s.late + s.excused + s.absent;
          const rate = total > 0 ? Math.round(((s.present + s.late) / total) * 100) : 0;
          const item = document.createElement("div");
          item.className = "dashboard-list-item";
          const left = document.createElement("div");
          const st = document.createElement("strong"); st.textContent = s.name;
          const sm = document.createElement("small");
          sm.textContent = `${s.present} présent(s) · ${s.late} retard(s) · ${s.excused} abs. justifiée(s) · ${s.absent} abs. non justifiée(s)`;
          left.append(st, sm);
          const right = document.createElement("span");
          right.className = "dashboard-list-amount";
          right.textContent = `${rate} % (${total})`;
          item.append(left, right);
          list.appendChild(item);
        });
        stuAttCard.appendChild(list);
      }
      host.append(grid, stuAttCard);
      return;
    }

    if (activeTab === "finance") {
      const grid = document.createElement("div");
      grid.className = "metrics-grid";
      grid.append(
        metricCard(formatAmount(data.paidGrossPeriod), "Paiements bruts", "positive", `${data.paymentsInPeriod.length} encaissement(s)`),
        metricCard(formatAmount(data.refundedPeriod), "Remboursements", "", `${data.refundsInPeriod.length} opération(s)`),
        metricCard(formatAmount(data.expensesPeriod), "Dépenses décaissées", "", `${data.expensesInPeriod.length} décaissement(s)`),
        metricCard(formatAmount(data.netCashPeriod), "Solde net de période", "navy", `Autres recettes : ${formatAmount(data.inflowsPeriod)}`)
      );

      const cols = document.createElement("div");
      cols.className = "dashboard-columns";

      const payCard = document.createElement("section");
      payCard.className = "surface";
      payCard.innerHTML = `<div class="section-heading"><div><p class="eyebrow">ANALYSE DES PAIEMENTS</p><h3>Répartition par moyen d’encaissement</h3></div></div>`;
      if (!data.paymentMethods.length) {
        payCard.innerHTML += `<p class="empty-state">Aucun paiement enregistré sur cette période.</p>`;
      } else {
        const list = document.createElement("div");
        list.className = "dashboard-list";
        data.paymentMethods.forEach(m => {
          const share = data.paidGrossPeriod > 0 ? Math.round((m.amount / data.paidGrossPeriod) * 100) : 0;
          const item = document.createElement("div");
          item.className = "dashboard-list-item";
          const left = document.createElement("div");
          const st = document.createElement("strong"); st.textContent = m.method;
          const sm = document.createElement("small"); sm.textContent = `${m.count} encaissement(s) · ${share} % du total`;
          left.append(st, sm);
          const right = document.createElement("span");
          right.className = "dashboard-list-amount";
          right.textContent = formatAmount(m.amount);
          item.append(left, right);
          list.appendChild(item);
        });
        payCard.appendChild(list);
      }

      const expCard = document.createElement("section");
      expCard.className = "surface";
      expCard.innerHTML = `<div class="section-heading"><div><p class="eyebrow">ANALYSE DES DÉPENSES</p><h3>Répartition par catégorie</h3></div></div>`;
      if (!data.expenseCategories.length) {
        expCard.innerHTML += `<p class="empty-state">Aucune dépense enregistrée sur cette période.</p>`;
      } else {
        const list = document.createElement("div");
        list.className = "dashboard-list";
        data.expenseCategories.forEach(c => {
          const share = data.expensesPeriod > 0 ? Math.round((c.amount / data.expensesPeriod) * 100) : 0;
          const item = document.createElement("div");
          item.className = "dashboard-list-item";
          const left = document.createElement("div");
          const st = document.createElement("strong"); st.textContent = c.category;
          const sm = document.createElement("small"); sm.textContent = `${c.count} décaissement(s) · ${share} % des dépenses`;
          left.append(st, sm);
          const right = document.createElement("span");
          right.className = "dashboard-list-amount";
          right.textContent = formatAmount(c.amount);
          item.append(left, right);
          list.appendChild(item);
        });
        expCard.appendChild(list);
      }

      cols.append(payCard, expCard);
      host.append(grid, cols);
      return;
    }

    if (activeTab === "exports") {
      const exportCard = document.createElement("section");
      exportCard.className = "surface";
      exportCard.innerHTML = `
        <div class="section-heading">
          <div>
            <p class="eyebrow">EXPORTS DE LA PÉRIODE</p>
            <h3>Télécharger les rapports (${data.range.label})</h3>
            <p class="muted-copy">Fichiers générés directement depuis les données réelles, avec dates au format JJ-MM-AAAA.</p>
          </div>
        </div>
        <div class="backup-actions">
          <button type="button" class="button button-primary" id="report-export-finance-csv">Rapport financier (CSV)</button>
          <button type="button" class="button button-secondary" id="report-export-attendance-csv">Rapport des présences (CSV)</button>
          <button type="button" class="button button-secondary" id="report-export-students-csv">Bilan élèves &amp; soldes (CSV)</button>
          <button type="button" class="button button-quiet" id="report-export-json">Synthèse analytique complète (JSON)</button>
        </div>
      `;
      exportCard.querySelector("#report-export-finance-csv")?.addEventListener("click", () => exportFinanceCsv(data));
      exportCard.querySelector("#report-export-attendance-csv")?.addEventListener("click", () => exportAttendanceCsv(data));
      exportCard.querySelector("#report-export-students-csv")?.addEventListener("click", () => exportStudentsFinanceCsv(data));
      exportCard.querySelector("#report-export-json")?.addEventListener("click", () => exportJsonReport(data));
      host.appendChild(exportCard);
    }
  }

  function render() {
    const section = document.getElementById("reports-section");
    if (!section) return;
    const host = document.getElementById("reports-content-host");
    const msg = document.getElementById("reports-message");
    const periodLabel = document.getElementById("reports-period-label");
    if (!host) return;

    section.querySelectorAll(".reports-tab").forEach(btn => {
      btn.setAttribute("aria-selected", btn.dataset.reportTab === activeTab ? "true" : "false");
    });

    try {
      const data = computeAnalytics();
      if (periodLabel) periodLabel.textContent = data.range.label;
      if (msg) msg.textContent = "";
      renderPanelContent(host, data);
    } catch (error) {
      if (msg) {
        msg.textContent = `Rapports indisponibles : ${error.message}`;
        msg.className = "inline-message message-error";
      }
    }
  }

  function setActiveTab(tab) {
    const allowed = ["overview", "students", "groups", "attendance", "finance", "exports"];
    activeTab = allowed.includes(tab) ? tab : "overview";
    render();
    if (typeof App !== "undefined") App.updateContextChrome?.();
  }

  function getActiveTabLabel() {
    const labels = {
      overview: "Synthèse",
      students: "Élèves & scolarité",
      groups: "Groupes",
      attendance: "Présences",
      finance: "Analyse financière",
      exports: "Exports"
    };
    return labels[activeTab] || "Synthèse";
  }

  function init() {
    const section = document.getElementById("reports-section");
    if (!section) return;

    const today = todayDate();
    customFrom = `${today.slice(0, 7)}-01`;
    customTo = today;

    section.innerHTML = `
      <div class="view-intro">
        <div>
          <p class="eyebrow">ANALYSES &amp; DÉCISION</p>
          <h2>Rapports</h2>
          <p>Analysez les effectifs, les groupes, les présences et la situation financière par période, distinctement du tableau de bord.</p>
        </div>
      </div>

      <section class="surface reports-period-bar" aria-label="Période d'analyse">
        <div class="reports-period-controls">
          <label class="field">
            <span>Période</span>
            <select id="reports-preset">
              <option value="month">Ce mois-ci</option>
              <option value="prev-month">Mois précédent</option>
              <option value="quarter">3 derniers mois</option>
              <option value="year">Année en cours</option>
              <option value="all">Tout l’historique</option>
              <option value="custom">Période personnalisée</option>
            </select>
          </label>
          <label class="field" id="reports-from-wrap" hidden><span>Du</span><input type="date" id="reports-from" value="${customFrom}"></label>
          <label class="field" id="reports-to-wrap" hidden><span>Au</span><input type="date" id="reports-to" value="${customTo}"></label>
        </div>
        <p id="reports-period-label" class="muted-copy"></p>
      </section>

      <div class="ops-tabs" role="tablist" aria-label="Catégories de rapports">
        <button type="button" class="ops-tab reports-tab" role="tab" data-report-tab="overview" aria-selected="true">Synthèse</button>
        <button type="button" class="ops-tab reports-tab" role="tab" data-report-tab="students" aria-selected="false">Élèves</button>
        <button type="button" class="ops-tab reports-tab" role="tab" data-report-tab="groups" aria-selected="false">Groupes</button>
        <button type="button" class="ops-tab reports-tab" role="tab" data-report-tab="attendance" aria-selected="false">Présences</button>
        <button type="button" class="ops-tab reports-tab" role="tab" data-report-tab="finance" aria-selected="false">Finances</button>
        <button type="button" class="ops-tab reports-tab" role="tab" data-report-tab="exports" aria-selected="false">Exports</button>
      </div>

      <p id="reports-message" class="inline-message" role="status" aria-live="polite"></p>
      <div id="reports-content-host" class="settings-stack"></div>
    `;

    const presetEl = document.getElementById("reports-preset");
    const fromWrap = document.getElementById("reports-from-wrap");
    const toWrap = document.getElementById("reports-to-wrap");
    const fromEl = document.getElementById("reports-from");
    const toEl = document.getElementById("reports-to");

    presetEl?.addEventListener("change", () => {
      periodPreset = presetEl.value;
      const isCustom = periodPreset === "custom";
      if (fromWrap) fromWrap.hidden = !isCustom;
      if (toWrap) toWrap.hidden = !isCustom;
      render();
    });
    fromEl?.addEventListener("change", () => { customFrom = fromEl.value; render(); });
    toEl?.addEventListener("change", () => { customTo = toEl.value; render(); });

    section.querySelectorAll(".reports-tab").forEach(btn => {
      btn.addEventListener("click", () => setActiveTab(btn.dataset.reportTab));
    });

    render();
  }

  return {
    init,
    render,
    setActiveTab,
    getActiveTab: () => activeTab,
    getActiveTabLabel
  };
})();
