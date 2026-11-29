
"use strict";

// Gestion des fiches élèves de CAP SAVOIR
const StudentManager = (() => {
  const storageKey = "cap-savoir-students-v1";

  function readRaw() {
    if (typeof DataRestoreRecovery !== "undefined") DataRestoreRecovery.assertReadable();
    try {
      return localStorage.getItem(storageKey);
    } catch (cause) {
      const error = new Error("Stockage des élèves inaccessible.");
      error.code = "STORAGE_ACCESS";
      error.cause = cause;
      throw error;
    }
  }

  function readStored() {
    const raw = readRaw();
    if (raw === null) return { records: [], raw: null };

    if (raw.trim() === "") {
      const error = new Error("Les données des élèves sont vides et invalides.");
      error.code = "STORAGE_EMPTY";
      throw error;
    }

    let records;
    try {
      records = JSON.parse(raw);
    } catch (cause) {
      const error = new Error("Les données des élèves contiennent un JSON invalide.");
      error.code = "STORAGE_INVALID_JSON";
      error.cause = cause;
      throw error;
    }

    if (!Array.isArray(records)) {
      const error = new Error("Les données des élèves ne sont pas une liste JSON.");
      error.code = "STORAGE_INVALID_ROOT";
      throw error;
    }

    return { records, raw };
  }


  function commit(records, expectedRaw) {
    const write = () => {
      if (!Array.isArray(records)) {
        throw new TypeError("Les données des élèves doivent être une liste.");
      }

      if (readRaw() !== expectedRaw) {
        const error = new Error(
          "Les données des élèves ont changé depuis leur lecture. Écriture annulée."
        );
        error.code = "STORAGE_CHANGED";
        throw error;
      }

      let serialized;
      try {
        serialized = JSON.stringify(records);
      } catch (cause) {
        const error = new Error("Impossible de préparer l'enregistrement des élèves.");
        error.code = "STORAGE_SERIALIZATION";
        error.cause = cause;
        throw error;
      }

      try {
        localStorage.setItem(storageKey, serialized);
      } catch (cause) {
        const error = new Error("Impossible d'enregistrer les élèves. L'écriture a échoué.");
        error.code = "STORAGE_WRITE";
        error.cause = cause;
        throw error;
      }

      let written;
      try {
        written = readRaw();
      } catch (cause) {
        const error = new Error(
          "Écriture effectuée, mais vérification impossible. L'état des données est incertain."
        );
        error.code = "STORAGE_WRITE_UNCERTAIN";
        error.cause = cause;
        throw error;
      }

      if (written !== serialized) {
        const error = new Error(
          "Écriture effectuée, mais la vérification a échoué. L'état des données est incertain."
        );
        error.code = "STORAGE_WRITE_UNCERTAIN";
        throw error;
      }

      globalThis.CloudSync?.scheduleSync?.();
    };

    if (typeof navigator !== "undefined" && navigator.locks?.request) {
      return navigator.locks.request("cap-savoir-data-write", write);
    }

    throw new Error(
      "Verrouillage indisponible. Écriture refusée pour protéger les données."
    );
  }


  function todayDate() {
    if (typeof AbidjanTime !== "undefined") return AbidjanTime.todayDate();
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Abidjan", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date()).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function nowIso() {
    return typeof AbidjanTime !== "undefined" ? AbidjanTime.nowIso() : new Date().toISOString();
  }

  function formatDateDisplay(value) {
    if (typeof AbidjanTime !== "undefined") return AbidjanTime.formatDate(value);
    if (!value) return "Date non renseignée";
    const text = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      const [year, month, day] = text.split("-");
      return `${day}-${month}-${year}`;
    }
    const parsed = new Date(text);
    if (Number.isNaN(parsed.getTime())) return text;
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Abidjan", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(parsed).map(part => [part.type, part.value]));
    return `${parts.day}-${parts.month}-${parts.year}`;
  }

  function formatDateTimeDisplay(value) {
    if (typeof AbidjanTime !== "undefined") return AbidjanTime.formatDateTime(value);
    if (!value) return "Date non renseignée";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return String(value);
    const timeParts = Object.fromEntries(new Intl.DateTimeFormat("fr-CI", {
      timeZone: "Africa/Abidjan", hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(parsed).map(part => [part.type, part.value]));
    const hour = timeParts.hour === "24" ? "00" : timeParts.hour;
    return `${formatDateDisplay(parsed.toISOString())} ${hour}:${timeParts.minute}`;
  }

  function formatAmount(value) {
    return typeof AbidjanTime !== "undefined"
      ? AbidjanTime.formatMoney(value)
      : `${Math.round(Number(value || 0)).toLocaleString("fr-CI")} FCFA`;
  }

  let hasRenderedStudents = false;
  let activeSubTab = "directory";

  function syncSubtabButtons() {
    if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
    document.querySelectorAll(".students-subtab").forEach(btn => {
      btn.setAttribute("aria-selected", btn.dataset.studentsTab === activeSubTab ? "true" : "false");
    });
  }

  return {
  storageKey,
  editingId: null,

  getAll() {
    return readStored().records;
  },

  showStorageError(error) {
    const message = document.getElementById("student-message");
    if (message) {
      message.textContent =
        `Lecture ou écriture impossible : ${error.message} ` +
        (hasRenderedStudents
          ? "Les données affichées proviennent du dernier chargement réussi et peuvent ne plus être à jour."
          : "Aucune donnée n'a été déclarée vide.");
    }
  },

  async add(student) {
    const state = readStored();
    const students = state.records;

    students.push({
      id: crypto.randomUUID(),
      name: student.name.trim(),
      level: student.level,
      parent: student.parent.trim(),
      phone: student.phone.trim(),
      group: student.group,
      startDate: student.startDate,
      createdAt: nowIso(),
      levelHistory: [{ level: student.level, effectiveFrom: student.startDate }],
      groupHistory: [{ group: student.group, effectiveFrom: student.startDate }],
      billingHistoryVerified: true,
      archived: false,
      archivedAt: null,
      registrationExempted: Boolean(student.registrationExempted)
    });

    await commit(students, state.raw);
  },

  async update(id, data) {
    const state = readStored();
    const students = state.records;
    const index = students.findIndex(student => student.id === id);

    if (index === -1) return false;

    const current = students[index];
    const levelHistory = Array.isArray(current.levelHistory)
      ? [...current.levelHistory]
      : [{ level: current.level, effectiveFrom: current.startDate }];
    const effectiveFrom = todayDate();
    if (data.level !== current.level && !levelHistory.some(entry => entry.effectiveFrom === effectiveFrom && entry.level === data.level)) {
      levelHistory.push({ level: data.level, effectiveFrom });
    }

    const groupHistory = Array.isArray(current.groupHistory)
      ? [...current.groupHistory]
      : [{ group: current.group, effectiveFrom: current.startDate }];
    if (data.group !== current.group) {
      groupHistory.push({
        group: data.group,
        previousGroup: current.group,
        effectiveFrom,
        changedAt: nowIso()
      });
    }

    students[index] = {
      ...students[index],
      name: data.name.trim(),
      level: data.level,
      levelHistory,
      groupHistory,
      parent: data.parent.trim(),
      phone: data.phone.trim(),
      group: data.group,
      startDate: current.startDate,
      registrationExempted: Boolean(current.registrationExempted)
    };

    await commit(students, state.raw);
    return true;
  },

  async setArchived(id, archived) {
    const state = readStored();
    const students = state.records;
    const student = students.find(item => item.id === id);

    if (!student) return;

    student.archived = archived;
    student.archivedAt = archived
      ? nowIso()
      : null;

    await commit(students, state.raw);
  },

  async setGroup(id, newGroup) {
    const groupValue = String(newGroup || "").trim();
    if (!groupValue) throw new Error("Choisissez un groupe valide.");
    const state = readStored();
    const students = state.records;
    const student = students.find(item => item.id === id);
    if (!student) return false;
    if (student.group !== groupValue) {
      const groupHistory = Array.isArray(student.groupHistory)
        ? [...student.groupHistory]
        : [{ group: student.group, effectiveFrom: student.startDate }];
      groupHistory.push({
        group: groupValue,
        previousGroup: student.group,
        effectiveFrom: todayDate(),
        changedAt: nowIso()
      });
      student.groupHistory = groupHistory;
      student.group = groupValue;
    }
    await commit(students, state.raw);
    return true;
  },

  refreshConfigSelectors() {
    if (typeof SettingsManager === "undefined") return;
    const settings = SettingsManager.get();
    const levels = SettingsManager.getLevels(false);
    const allLevels = SettingsManager.getLevels(true);
    const groups = SettingsManager.getGroups(false);
    const allGroups = SettingsManager.getGroups(true);

    const levelSelect = document.getElementById("student-level");
    if (levelSelect) {
      const prev = levelSelect.value;
      levelSelect.replaceChildren(new Option("Choisir un niveau", ""));
      levels.forEach(lvl => levelSelect.add(new Option(`${lvl.name} (${formatAmount(lvl.monthlyFee)}/mois)`, lvl.name)));
      if (prev && !levels.some(l => l.name === prev)) levelSelect.add(new Option(prev, prev));
      levelSelect.value = prev;
    }

    const filterLevel = document.getElementById("student-filter-level");
    if (filterLevel) {
      const prev = filterLevel.value;
      filterLevel.replaceChildren(new Option("Tous les niveaux", ""));
      allLevels.forEach(lvl => filterLevel.add(new Option(lvl.name, lvl.name)));
      filterLevel.value = prev;
    }

    const groupSelect = document.getElementById("student-group");
    if (groupSelect) {
      const prev = groupSelect.value;
      groupSelect.replaceChildren(new Option("Choisir un groupe", ""));
      groups.forEach(g => {
        const label = `${g.name} · ${SettingsManager.formatGroupDays(g.days).toLowerCase()} · ${g.hours}`;
        groupSelect.add(new Option(label, g.name));
      });
      ["Groupe 1", "Groupe 2"].forEach(legacy => {
        if (!groups.some(g => g.name === legacy)) groupSelect.add(new Option(`${legacy} (ancien libellé)`, legacy));
      });
      if (prev && ![...groupSelect.options].some(o => o.value === prev)) {
        groupSelect.add(new Option(prev, prev));
      }
      groupSelect.value = prev;
    }

    const filterGroup = document.getElementById("student-filter-group");
    if (filterGroup) {
      const prev = filterGroup.value;
      filterGroup.replaceChildren(new Option("Tous les groupes", ""));
      allGroups.forEach(g => filterGroup.add(new Option(g.name, g.name)));
      ["Groupe 1", "Groupe 2"].forEach(legacy => filterGroup.add(new Option(`${legacy} (ancien)`, legacy)));
      filterGroup.value = prev;
    }

    const regLabel = document.getElementById("registration-fee-label");
    if (regLabel) {
      regLabel.textContent = `Exonérer les frais d’inscription (${formatAmount(settings.finance.registrationFee || 0)})`;
    }
  },

  resetForm() {
    const form = document.getElementById("student-form");
    const button = form?.querySelector('button[type="submit"]');

    if (form) form.reset();
    if (form?.elements.startDate) {
      form.elements.startDate.readOnly = false;
      form.elements.startDate.value = todayDate();
    }
    if (form?.elements.registrationExempted) form.elements.registrationExempted.disabled = false;

    this.editingId = null;

    const formPanel = document.getElementById("student-form-panel");
    if (formPanel) formPanel.open = false;

    if (button) {
      button.textContent = "Enregistrer l'élève";
    }
  },

  setSubTab(tab = "directory") {
    const allowed = ["directory", "register", "archives"];
    activeSubTab = allowed.includes(tab) ? tab : "directory";
    syncSubtabButtons();

    const statusSelect = document.getElementById("student-filter-status");
    const formPanel = document.getElementById("student-form-panel");

    if (activeSubTab === "archives") {
      if (statusSelect) statusSelect.value = "archived";
      if (formPanel) formPanel.open = false;
    } else if (activeSubTab === "register") {
      if (statusSelect && statusSelect.value === "archived") statusSelect.value = "active";
      if (formPanel) formPanel.open = true;
      requestAnimationFrame?.(() => {
        document.getElementById("student-name")?.focus({ preventScroll: true });
      });
    } else {
      if (statusSelect) statusSelect.value = "active";
    }

    this.render();
    if (typeof App !== "undefined") App.updateContextChrome?.();
  },

  getActiveSubTab() {
    return activeSubTab;
  },

  getActiveSubTabLabel() {
    const labels = {
      directory: "Annuaire",
      register: "Nouvelle inscription",
      archives: "Anciens élèves & archives"
    };
    return labels[activeSubTab] || "Annuaire";
  },

  render() {
    const list = document.getElementById("student-list");
    const count = document.getElementById("student-count");

    if (!list || !count) return;

    let students;
    try {
      students = this.getAll();
    } catch (error) {
      if (!hasRenderedStudents) {
        list.textContent = "Données des élèves indisponibles.";
        count.textContent = "Données indisponibles";
      }
      this.showStorageError(error);
      return;
    }
    const active = students.filter(s => !s.archived);
    const archived = students.filter(s => s.archived);
    const query = (document.getElementById("student-search")?.value || "").trim().toLocaleLowerCase("fr");
    const level = document.getElementById("student-filter-level")?.value || "";
    const group = document.getElementById("student-filter-group")?.value || "";
    const status = document.getElementById("student-filter-status")?.value || "active";
    const matches = student => {
      const searchable = [student.name, student.parent, student.phone, student.level, student.group]
        .filter(Boolean).join(" ").toLocaleLowerCase("fr");
      return (!query || searchable.includes(query)) && (!level || student.level === level) &&
        (!group || student.group === group) &&
        (status === "all" || (status === "archived" ? Boolean(student.archived) : !student.archived));
    };
    const visible = students.filter(matches);

    count.textContent = `${active.length} actif(s) · ${archived.length} archivé(s) · affichage ${visible.length}/${students.length}`;

    list.replaceChildren();

    if (visible.length === 0) {
      list.textContent = students.length ? "Aucun élève ne correspond à ces critères." : "Aucun élève enregistré.";
      list.classList.add("empty-state");
      hasRenderedStudents = true;
      return;
    }
    list.classList.remove("empty-state");

    const createSection = (title, items, isArchived) => {
      const section = document.createElement("section");
      const heading = document.createElement("h3");
      heading.textContent = title;
      section.appendChild(heading);

      if (items.length === 0) {
        const empty = document.createElement("p");
        empty.textContent = "Aucun élève dans cette catégorie.";
        section.appendChild(empty);
      }

      items.forEach(student => {
        const card = document.createElement("article");
        card.className = "student-card";

       const name = document.createElement("button");
name.type = "button";
name.className = "student-name-button";
name.textContent = student.name;
name.dataset.action = "view";
name.dataset.id = student.id;

        const details = document.createElement("p");
        details.textContent =
          `${student.level} • ${student.group} • Début : ${formatDateDisplay(student.startDate)}`;

        const regFeeText = typeof SettingsManager !== "undefined"
          ? formatAmount(SettingsManager.get().finance.registrationFee || 0)
          : "2 000 FCFA";
        const enrollment = document.createElement("p");
        enrollment.textContent = student.registrationExempted
          ? "Inscription : exonérée"
          : `Inscription : ${regFeeText}`;

        const parent = document.createElement("p");
        parent.textContent =
          `Responsable : ${student.parent || "Non renseigné"}`;

        const phone = document.createElement("p");
        phone.textContent =
          `Téléphone : ${student.phone || "Non renseigné"}`;

        const status = document.createElement("p");
        status.className = isArchived ? "student-status archived" : "student-status";
        status.textContent = isArchived
          ? "Statut : Archivé"
          : "Statut : Actif";

        const actions = document.createElement("div");
        actions.className = "student-actions";

        if (!isArchived) {
          const viewButton = document.createElement("button");
          viewButton.type = "button";
          viewButton.textContent = "Fiche complète";
          viewButton.dataset.action = "view";
          viewButton.dataset.id = student.id;
          actions.appendChild(viewButton);

          const payButton = document.createElement("button");
          payButton.type = "button";
          payButton.textContent = "Paiement";
          payButton.dataset.action = "pay";
          payButton.dataset.id = student.id;
          actions.appendChild(payButton);

          const editButton = document.createElement("button");
          editButton.type = "button";
          editButton.textContent = "Modifier";
          editButton.dataset.action = "edit";
          editButton.dataset.id = student.id;
          actions.appendChild(editButton);

          const archiveButton = document.createElement("button");
          archiveButton.type = "button";
          archiveButton.textContent = "Archiver";
          archiveButton.dataset.action = "archive";
          archiveButton.dataset.id = student.id;
          actions.appendChild(archiveButton);
        } else {
          const viewButton = document.createElement("button");
          viewButton.type = "button";
          viewButton.textContent = "Fiche complète";
          viewButton.dataset.action = "view";
          viewButton.dataset.id = student.id;
          actions.appendChild(viewButton);

          const restoreButton = document.createElement("button");
          restoreButton.type = "button";
          restoreButton.textContent = "Restaurer";
          restoreButton.dataset.action = "restore";
          restoreButton.dataset.id = student.id;
          actions.appendChild(restoreButton);
        }

        card.append(name, details, enrollment, parent, phone, status, actions);
        section.appendChild(card);
      });

      list.appendChild(section);
    };

    if (status !== "archived") createSection("Élèves actifs", visible.filter(student => !student.archived), false);
    if (status !== "active") createSection("Élèves archivés", visible.filter(student => student.archived), true);
    hasRenderedStudents = true;
  },
showDetails(id) {
  const student = this.getAll().find(item => item.id === id);
  if (!student) return;

  const oldDialog = document.getElementById("student-details-dialog");
  if (oldDialog) oldDialog.remove();

  const dialog = document.createElement("dialog");
  dialog.id = "student-details-dialog";

  const title = document.createElement("h2");
  title.textContent = "Fiche individuelle";
  title.className = "dialog-title";
  const closeTop = document.createElement("button");
  closeTop.type = "button";
  closeTop.className = "dialog-close";
  closeTop.setAttribute("aria-label", "Fermer la fiche");
  closeTop.textContent = "Fermer";
  closeTop.addEventListener("click", () => dialog.close());

  const regFeeText = typeof SettingsManager !== "undefined"
    ? formatAmount(SettingsManager.get().finance.registrationFee || 0)
    : "2 000 FCFA";

  const fields = [
    ["Nom complet", student.name],
    ["Niveau scolaire", student.level],
    ["Groupe", student.group],
    ["Date de début", formatDateDisplay(student.startDate)],
    ["Frais d'inscription", student.registrationExempted ? "Exonérés" : regFeeText],
    ["Parent / responsable", student.parent || "Non renseigné"],
    ["Téléphone", student.phone || "Non renseigné"],
    ["Statut", student.archived ? "Archivé" : "Actif"],
    [
      "Date de création",
      student.createdAt
        ? formatDateTimeDisplay(student.createdAt)
        : "Non renseignée"
    ]
  ];

  dialog.append(title, closeTop);

  fields.forEach(([label, value]) => {
    const line = document.createElement("p");
    line.textContent = `${label} : ${value}`;
    dialog.appendChild(line);
  });

  const levelTitle = document.createElement("h3");
  levelTitle.textContent = "Historique des niveaux";
  dialog.appendChild(levelTitle);
  const levelHistory = Array.isArray(student.levelHistory) ? [...student.levelHistory].sort((a, b) => String(a.effectiveFrom || "").localeCompare(String(b.effectiveFrom || ""))) : [];
  if (levelHistory.length) {
    levelHistory.forEach(change => {
      const line = document.createElement("p");
      line.textContent = `${change.level || "Niveau non renseigné"} — à partir du ${change.effectiveFrom ? formatDateDisplay(change.effectiveFrom) : "date non renseignée"}`;
      dialog.appendChild(line);
    });
  } else {
    const line = document.createElement("p");
    line.textContent = "Aucun historique de changement de niveau enregistré.";
    dialog.appendChild(line);
  }

  const groupTitle = document.createElement("h3");
  groupTitle.textContent = "Historique des groupes et transferts";
  dialog.appendChild(groupTitle);
  const groupHistory = Array.isArray(student.groupHistory) && student.groupHistory.length
    ? [...student.groupHistory].sort((a, b) => String(a.effectiveFrom || "").localeCompare(String(b.effectiveFrom || "")))
    : [{ group: student.group, effectiveFrom: student.startDate }];
  groupHistory.forEach(entry => {
    const line = document.createElement("p");
    const fromPrefix = entry.previousGroup ? `Transfert depuis ${entry.previousGroup} → ` : "";
    line.textContent = `${fromPrefix}${entry.group || "Groupe non renseigné"} — à partir du ${entry.effectiveFrom ? formatDateDisplay(entry.effectiveFrom) : "date non renseignée"}`;
    dialog.appendChild(line);
  });

  const attendanceTitle = document.createElement("h3");
  attendanceTitle.textContent = "Historique des présences";
  dialog.appendChild(attendanceTitle);

  const attendance = AttendanceManager.getAll();
  const sessions = attendance.filter(record =>
    (record.sessionStatus || "completed") === "completed" &&
    (record.entries || []).some(entry => entry.studentId === student.id)
  );
  const presenceCounts = { present: 0, absent: 0, late: 0, excused: 0 };
  sessions.forEach(record => record.entries.forEach(entry => {
    if (entry.studentId === student.id && presenceCounts[entry.status] !== undefined) presenceCounts[entry.status]++;
  }));
  const attendanceLabels = {
    present: "✓ Présent",
    late: "◷ En retard",
    excused: "ⓘ Absence justifiée",
    absent: "✕ Absence non justifiée"
  };
  const attendanceLine = document.createElement("p");
  attendanceLine.textContent = sessions.length
    ? `Séances réalisées : ${sessions.length} — ✓ ${presenceCounts.present} présent(s), ◷ ${presenceCounts.late} en retard, ⓘ ${presenceCounts.excused} abs. justifiée(s), ✕ ${presenceCounts.absent} abs. non justifiée(s).`
    : "Présences : Non disponible (aucune séance réalisée enregistrée).";
  dialog.appendChild(attendanceLine);
  sessions.slice(-5).reverse().forEach(record => {
    const entry = (record.entries || []).find(item => item.studentId === student.id);
    if (!entry) return;
    const line = document.createElement("p");
    line.textContent = `${formatDateDisplay(record.date)} · ${record.group} · ${attendanceLabels[entry.status] || entry.status}${entry.reason ? ` · ${entry.reason}` : ""}`;
    dialog.appendChild(line);
  });

  const ledger = OperationsManager.getAll();
  const charges = ledger.charges.filter(item => item.studentId === student.id);
  const payments = ledger.payments.filter(item => item.studentId === student.id);
  const refunds = ledger.refunds.filter(item => item.studentId === student.id);
  const creditApps = ledger.creditApplications.filter(item => item.studentId === student.id);
  const totalBilled = charges.reduce((sum, item) => sum + item.amount, 0);
  const totalPaid = payments.reduce((sum, item) => sum + item.amount, 0);
  const totalApplied = payments.reduce((sum, item) => sum + (item.appliedAmount ?? item.amount), 0)
    + creditApps.reduce((sum, item) => sum + item.amount, 0)
    - refunds.reduce((sum, item) => sum + (item.chargeAmount ?? item.amount), 0);
  const totalRefunded = refunds.reduce((sum, item) => sum + item.amount, 0);
  const remainingDue = Math.max(0, totalBilled - Math.max(0, totalApplied));

  const financeTitle = document.createElement("h3");
  financeTitle.textContent = "Situation financière";
  dialog.appendChild(financeTitle);
  const financeLine = document.createElement("p");
  financeLine.textContent = charges.length
    ? `Facturé : ${formatAmount(totalBilled)} · Réglé net : ${formatAmount(Math.max(0, totalApplied))} · Solde dû : ${formatAmount(remainingDue)}.`
    : "Aucune échéance préparée pour cet élève pour le moment.";
  dialog.appendChild(financeLine);

  const paymentTitle = document.createElement("h3");
  paymentTitle.textContent = "Historique des paiements et reçus";
  dialog.appendChild(paymentTitle);
  const paymentLine = document.createElement("p");
  paymentLine.textContent = payments.length
    ? `Paiements enregistrés : ${formatAmount(totalPaid)} · remboursements : ${formatAmount(totalRefunded)}.`
    : "Aucun paiement enregistré.";
  dialog.appendChild(paymentLine);
  [...payments].sort((a, b) => String(b.date).localeCompare(String(a.date))).forEach(payment => {
    const row = document.createElement("div");
    row.className = "student-payment-row";
    const info = document.createElement("span");
    info.textContent = `${formatDateDisplay(payment.date)} · ${formatAmount(payment.amount)} · ${payment.method || "moyen non renseigné"} · Reçu DIG-${payment.id.slice(0, 8)}${payment.reference ? ` · réf. ${payment.reference}` : ""}${payment.paperReceipt ? ` · papier ${payment.paperReceipt}` : ""}`;
    row.appendChild(info);
    if (typeof OperationsManager.printReceiptById === "function") {
      const receiptBtn = document.createElement("button");
      receiptBtn.type = "button";
      receiptBtn.textContent = "Imprimer le reçu";
      receiptBtn.addEventListener("click", () => OperationsManager.printReceiptById(payment.id));
      row.appendChild(receiptBtn);
    }
    dialog.appendChild(row);
  });

  if (!student.archived) {
    const payNowButton = document.createElement("button");
    payNowButton.type = "button";
    payNowButton.textContent = "Enregistrer un paiement";
    payNowButton.addEventListener("click", () => {
      dialog.close();
      if (typeof App !== "undefined") App.showView?.("operations", { openTarget: "payment-form" });
      const studentSelect = document.querySelector('#payment-form [name="studentId"]');
      if (studentSelect) {
        studentSelect.value = student.id;
        studentSelect.dispatchEvent(new Event("change"));
      }
    });
    dialog.appendChild(payNowButton);
  }

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.textContent = "Fermer";
  closeButton.addEventListener("click", () => dialog.close());

  dialog.appendChild(closeButton);
  document.body.appendChild(dialog);

  dialog.addEventListener("close", () => dialog.remove());
  dialog.showModal();
},
  edit(id) {
    const student = this.getAll().find(item => item.id === id);
    if (!student || student.archived) return;

    const panel = document.getElementById("student-form-panel");
    if (panel) panel.open = true;
    const form = document.getElementById("student-form");
    if (!form) return;

    form.elements.name.value = student.name;
    form.elements.level.value = student.level;
    form.elements.parent.value = student.parent;
    form.elements.phone.value = student.phone;
    form.elements.group.value = student.group;
    form.elements.startDate.value = student.startDate;
    form.elements.startDate.readOnly = true;
    form.elements.registrationExempted.checked =
      Boolean(student.registrationExempted);
    form.elements.registrationExempted.disabled = true;
    document.getElementById("student-name")?.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("student-name")?.focus({ preventScroll: true });

    this.editingId = id;

    const button = form.querySelector('button[type="submit"]');
    if (button) button.textContent = "Enregistrer les modifications";

    document.getElementById("student-message").textContent =
      `Modification de la fiche de ${student.name}.`;

    form.scrollIntoView({ behavior: "smooth", block: "start" });
  },

  exportBackup() {
  const backup = {
    application: "CAP SAVOIR MANAGER",
    version: 4,
    exportedAt: nowIso(),
    students: this.getAll(),
    attendance: AttendanceManager.getAll(),
    operations: OperationsManager.getAll()
  };

  const content = JSON.stringify(backup, null, 2);

  this.downloadFile(
    content,
    `cap-savoir-sauvegarde-${todayDate()}.json`,
    "application/json"
  );
},

  exportCSV() {
    const students = this.getAll();

    const columns = [
      "Nom complet",
      "Niveau",
      "Parent",
      "Téléphone",
      "Groupe",
      "Date de début",
      "Statut",
      "Date de création"
    ];

    const escapeCSV = value => {
      let text = String(value ?? "");
      if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
      }
      return `"${text.replace(/"/g, '""')}"`;
    };

    const rows = students.map(student => [
      student.name,
      student.level,
      student.parent,
      student.phone,
      student.group,
      formatDateDisplay(student.startDate),
      student.archived ? "Archivé" : "Actif",
      student.createdAt ? formatDateTimeDisplay(student.createdAt) : ""
    ]);

    const csv = [
      columns,
      ...rows
    ].map(row => row.map(escapeCSV).join(";")).join("\r\n");

    this.downloadFile(
      "\uFEFF" + csv,
      `cap-savoir-eleves-${todayDate()}.csv`,
      "text/csv;charset=utf-8"
    );
  },

  downloadFile(content, filename, type) {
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
  },

async restoreBackup(file) {
  try {
    const backup = JSON.parse(await file.text());
    const imported = OperationsManager.validateBackup(backup);
    const current = OperationsManager.captureRestoreSnapshot();

    const preRestoreBackup = {
      application: "CAP SAVOIR MANAGER",
      version: 4,
      exportedAt: nowIso(),
      students: current.students,
      attendance: current.attendance,
      operations: current.operations
    };

    const preRestoreContent = JSON.stringify(preRestoreBackup, null, 2);
    const checked = OperationsManager.validateBackup(
      JSON.parse(preRestoreContent)
    );

    if (
      JSON.stringify(checked.students) !== JSON.stringify(current.students) ||
      JSON.stringify(checked.attendance) !== JSON.stringify(current.attendance) ||
      JSON.stringify(checked.operations) !== JSON.stringify(current.operations)
    ) {
      throw new Error(
        "La sauvegarde préalable complète n'a pas passé la vérification."
      );
    }

    this.downloadFile(
      preRestoreContent,
      `cap-savoir-avant-restauration-${todayDate()}.json`,
      "application/json"
    );

    const retained = confirm(
      "La sauvegarde préalable complète (élèves, présences et opérations) " +
      "a été préparée, vérifiée et son téléchargement a été déclenché. " +
      "L'application ne peut pas vérifier que le fichier a été conservé " +
      "sur votre appareil. Confirmez que vous l'avez retrouvé et conservé."
    );

    if (!retained) return;

    const confirmed = confirm(
      `La sauvegarde contient ${imported.students.length} élève(s), ` +
      `${imported.attendance.length} séance(s), ` +
      `${imported.operations.payments.length} paiement(s), ` +
      `${imported.operations.expenses.length} dépense(s) et ` +
      `${imported.operations.prospects.length} prospect(s).\n\n` +
      "La restauration remplacera les trois registres locaux. Confirmez-vous ?"
    );

    if (!confirmed) return;

    await OperationsManager.restoreAll(backup, current.raw);

    this.resetForm();
    this.render();
    AttendanceManager.renderHistory();
    OperationsManager.refresh();
    if (typeof ReportsManager !== "undefined") ReportsManager.render?.();
    if (typeof App !== "undefined") {
      App.renderDashboard?.();
      App.renderGroups?.();
    }

    const message = document.getElementById("student-message");
    const settingsMessage = document.getElementById("settings-message");
    const okText = "Restauration complète vérifiée : élèves, présences et opérations.";
    if (message) {
      message.className = "inline-message";
      message.textContent = okText;
    }
    if (settingsMessage) {
      settingsMessage.className = "inline-message";
      settingsMessage.textContent = okText;
    }
  } catch (error) {
    console.error("Erreur de restauration :", error);

    const message = document.getElementById("student-message");
    const settingsMessage = document.getElementById("settings-message");
    let errText;
    if (
      error.code === "RESTORE_PARTIAL" ||
      error.code === "RESTORE_ROLLED_BACK"
    ) {
      errText = error.message;
    } else if (error.code && error.code.startsWith("STORAGE_")) {
      this.showStorageError(error);
      errText = error.message;
    } else {
      errText = `Restauration impossible : ${error.message}`;
    }

    if (message) {
      message.className = "inline-message message-error";
      message.textContent = errText;
    }
    if (settingsMessage) {
      settingsMessage.className = "inline-message message-error";
      settingsMessage.textContent = errText;
    }
  }
},
  init() {
    const form = document.getElementById("student-form");
    const message = document.getElementById("student-message");
    const list = document.getElementById("student-list");
const exportButton = document.getElementById("export-backup");
const csvButton = document.getElementById("export-csv");
const restoreInput = document.getElementById("restore-backup");

exportButton?.addEventListener("click", () => {
  try {
    this.exportBackup();
  } catch (error) {
    this.showStorageError(error);
  }
});

csvButton?.addEventListener("click", () => {
  try {
    this.exportCSV();
  } catch (error) {
    this.showStorageError(error);
  }
});

restoreInput?.addEventListener("change", async () => {
  const file = restoreInput.files[0];

  if (file) {
    await this.restoreBackup(file);
  }

  restoreInput.value = "";
});
    if (!form || !list) return;

    this.refreshConfigSelectors();
    if (form.elements.startDate && !form.elements.startDate.value) {
      form.elements.startDate.value = todayDate();
    }
    if (typeof document.querySelectorAll === "function") {
      document.querySelectorAll(".students-subtab").forEach(btn => {
        btn.addEventListener("click", () => this.setSubTab(btn.dataset.studentsTab));
      });
    }
    document.getElementById("student-search")?.addEventListener("input", () => this.render());
    ["student-filter-level", "student-filter-group"].forEach(id => {
      document.getElementById(id)?.addEventListener("change", () => this.render());
    });
    document.getElementById("student-filter-status")?.addEventListener("change", event => {
      const val = event.target.value;
      activeSubTab = val === "archived" ? "archives" : "directory";
      syncSubtabButtons();
      this.render();
      if (typeof App !== "undefined") App.updateContextChrome?.();
    });

    this.render();

    form.addEventListener("submit", async event => {
      event.preventDefault();

      if (!form.reportValidity()) return;

      const submitBtn = form.querySelector?.('button[type="submit"]');
      if (submitBtn?.disabled) return;
      const originalLabel = submitBtn?.textContent || "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute?.("aria-busy", "true");
        submitBtn.textContent = "Enregistrement…";
      }

      const formData = new FormData(form);

      const data = {
        name: formData.get("name"),
        level: formData.get("level"),
        parent: formData.get("parent") || "",
        phone: formData.get("phone") || "",
        group: formData.get("group"),
        startDate: formData.get("startDate"),
        registrationExempted: formData.get("registrationExempted") === "on"
      };

      try {
        if (this.editingId) {
          const updated = await this.update(this.editingId, data);

          if (!updated) {
            message.textContent = "Fiche introuvable.";
            return;
          }

          message.textContent = "Fiche modifiée avec succès.";
          message.className = "inline-message";
        } else {
          await this.add(data);
          message.textContent = "Élève enregistré avec succès.";
          message.className = "inline-message";
        }

        this.resetForm();
        activeSubTab = "directory";
        syncSubtabButtons();
        this.render();
        if (typeof AttendanceManager !== "undefined") AttendanceManager.populateGroups?.();
        if (typeof OperationsManager !== "undefined") OperationsManager.refresh?.();
        if (typeof ReportsManager !== "undefined") ReportsManager.render?.();
        if (typeof App !== "undefined") {
          App.renderDashboard?.();
          App.renderGroups?.();
          App.updateContextChrome?.();
        }
      } catch (error) {
        console.error("Erreur :", error);
        this.showStorageError(error);
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.removeAttribute?.("aria-busy");
          if (this.editingId && originalLabel === "Enregistrer les modifications") {
            submitBtn.textContent = "Enregistrer les modifications";
          } else if (submitBtn.textContent === "Enregistrement…") {
            submitBtn.textContent = originalLabel || "Enregistrer l’élève";
          }
        }
      }
    });

    list.addEventListener("click", async event => {
      const button = event.target.closest("button[data-action]");
      if (!button) return;

      try {
        const id = button.dataset.id;
        const action = button.dataset.action;
        const student = this.getAll().find(item => item.id === id);

        if (!student) return;
        if (action === "view") {
          this.showDetails(id);
        }
        if (action === "pay") {
          if (typeof App !== "undefined") App.showView?.("operations", { subTab: "payments", openTarget: "payment-form" });
          const studentSelect = document.querySelector('#payment-form [name="studentId"]');
          if (studentSelect) {
            studentSelect.value = student.id;
            studentSelect.dispatchEvent(new Event("change"));
          }
        }
        if (action === "edit") {
          this.edit(id);
        }

        if (action === "archive") {
          const confirmed = confirm(
            `Archiver la fiche de ${student.name} ?`
          );

          if (confirmed) {
            await this.setArchived(id, true);
            message.textContent = "Élève archivé. Sa fiche est conservée.";
            this.resetForm();
            this.render();
            if (typeof OperationsManager !== "undefined") OperationsManager.refresh?.();
            if (typeof ReportsManager !== "undefined") ReportsManager.render?.();
            if (typeof App !== "undefined") {
              App.renderDashboard?.();
              App.renderGroups?.();
            }
          }
        }

        if (action === "restore") {
          await this.setArchived(id, false);
          message.textContent = "Élève restauré avec succès.";
          this.render();
          if (typeof OperationsManager !== "undefined") OperationsManager.refresh?.();
          if (typeof ReportsManager !== "undefined") ReportsManager.render?.();
          if (typeof App !== "undefined") {
            App.renderDashboard?.();
            App.renderGroups?.();
          }
        }
      } catch (error) {
        console.error("Erreur de lecture ou d'enregistrement :", error);
        this.showStorageError(error);
      }
    });
  }
  };
})();
