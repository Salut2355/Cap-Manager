"use strict";

const App = {
  name: "CAP SAVOIR MANAGER",
  version: "1.0.0",
  uiStorageKey: "cap-savoir-ui-state-v1",
  currentView: "dashboard",
  viewHistory: [{ view: "dashboard", subTab: null }],
  isGoingBack: false,
  deferredInstallPrompt: null,
  titles: {
    dashboard: "Accueil",
    students: "Élèves",
    groups: "Groupes et horaires",
    attendance: "Présences",
    operations: "Finances",
    prospects: "Prospects",
    reports: "Rapports",
    settings: "Paramètres"
  },

  init() {
    console.log(this.name + " — Version " + this.version);
    this.initConnectivityMonitor();
    this.initPwaInstall();
    this.initSidebarToggle();
    this.initMoreSheet();
    this.initBackButtons();
    this.initNavigation();
    this.initQuickActions();
    this.initGroupManagement();
    if (typeof GlobalSearch !== "undefined") GlobalSearch.init();
    this.updateSchoolIdentity();
    this.renderDashboard();
    this.renderGroups();
    this.registerServiceWorker();
  },

  updateConnectivityStatus() {
    const banner = document.getElementById("connection-status-banner");
    if (!banner) return;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const syncState = globalThis.CloudSync?.getStatus?.() || null;

    if (offline) {
      banner.hidden = false;
      banner.dataset.tone = "warning";
      banner.textContent = syncState?.signedIn && syncState?.pendingChanges
        ? "Connexion indisponible — Mode hors ligne actif. Modifications enregistrées localement et en attente de synchronisation dès le retour du réseau."
        : "Connexion indisponible — Mode hors ligne actif. Les données locales restent consultables ; aucune synchronisation distante n’est confirmée tant que le réseau est coupé.";
      return;
    }

    if (syncState?.signedIn && syncState.status === "error") {
      banner.hidden = false;
      banner.dataset.tone = "error";
      banner.textContent = syncState.lastError || "La dernière synchronisation distante a échoué ; vos données restent enregistrées localement.";
      return;
    }

    if (syncState?.signedIn && syncState.status === "pending") {
      banner.hidden = false;
      banner.dataset.tone = "warning";
      banner.textContent = "Modifications locales enregistrées — synchronisation distante en attente de confirmation serveur.";
      return;
    }

    if (syncState?.signedIn && syncState.status === "syncing") {
      banner.hidden = false;
      banner.dataset.tone = "info";
      banner.textContent = "Synchronisation avec le serveur en cours…";
      return;
    }

    banner.hidden = true;
    banner.removeAttribute?.("data-tone");
    banner.textContent = "";
  },

  initConnectivityMonitor() {
    const syncUi = () => this.updateConnectivityStatus();
    syncUi();
    window.addEventListener("online", syncUi);
    window.addEventListener("offline", syncUi);
    window.addEventListener("cap-savoir:sync-status", syncUi);
  },

  initPwaInstall() {
    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault();
      this.deferredInstallPrompt = event;
      if (typeof SettingsManager !== "undefined") SettingsManager.render?.();
    });
    window.addEventListener("appinstalled", () => {
      this.deferredInstallPrompt = null;
      if (typeof SettingsManager !== "undefined") SettingsManager.render?.();
    });
  },

  getPwaInstallState() {
    const isStandalone = Boolean(
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      window.navigator?.standalone === true
    );
    const ua = navigator.userAgent || "";
    const isIosSafari = /iphone|ipad|ipod/i.test(ua) && /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
    return {
      isStandalone,
      isIosSafari,
      canInstall: Boolean(this.deferredInstallPrompt && !isStandalone)
    };
  },

  async promptPwaInstall() {
    if (!this.deferredInstallPrompt) return;
    const promptEvent = this.deferredInstallPrompt;
    this.deferredInstallPrompt = null;
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch (error) {
      console.warn("Installation PWA annulée ou impossible :", error);
    } finally {
      if (typeof SettingsManager !== "undefined") SettingsManager.render?.();
    }
  },

  updateSchoolIdentity() {
    if (typeof SettingsManager === "undefined") return;
    const school = SettingsManager.get().school;
    const eyebrow = document.getElementById("school-eyebrow");
    if (eyebrow) eyebrow.textContent = `${school.name} · ${school.location}`;
    const welcomeLoc = document.getElementById("welcome-school-location");
    if (welcomeLoc) welcomeLoc.textContent = `${school.name.toUpperCase()} · ${school.location.toUpperCase()}`;
    const footerSchool = document.getElementById("footer-school-line");
    if (footerSchool) footerSchool.textContent = `${school.name} MANAGER · Version ${this.version}`;
    const footerLoc = document.getElementById("footer-location-line");
    if (footerLoc) footerLoc.textContent = school.location || "Yopougon Siporex, Abidjan";
  },

  initSidebarToggle() {
    const shell = document.getElementById("app-shell");
    const toggleBtn = document.getElementById("sidebar-toggle-btn");
    if (!shell || !toggleBtn) return;

    const applyState = collapsed => {
      shell.classList.toggle("is-sidebar-collapsed", collapsed);
      toggleBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
    };

    try {
      const saved = JSON.parse(localStorage.getItem(this.uiStorageKey) || "{}");
      if (saved && saved.sidebarCollapsed === true) applyState(true);
    } catch {
      // Ignorer si le stockage UI n'est pas lisible
    }

    toggleBtn.addEventListener("click", () => {
      const next = !shell.classList.contains("is-sidebar-collapsed");
      applyState(next);
      try {
        localStorage.setItem(this.uiStorageKey, JSON.stringify({ sidebarCollapsed: next }));
      } catch {
        // Ignorer si l'écriture UI échoue
      }
    });
  },

  openMoreSheet() {
    const sheet = document.getElementById("mobile-more-sheet");
    const backdrop = document.getElementById("mobile-more-backdrop");
    const trigger = document.getElementById("mobile-more-trigger");
    if (!sheet || !backdrop) return;
    backdrop.hidden = false;
    sheet.hidden = false;
    trigger?.setAttribute("aria-expanded", "true");
    document.getElementById("mobile-more-close")?.focus({ preventScroll: true });
  },

  closeMoreSheet() {
    const sheet = document.getElementById("mobile-more-sheet");
    const backdrop = document.getElementById("mobile-more-backdrop");
    const trigger = document.getElementById("mobile-more-trigger");
    if (sheet) sheet.hidden = true;
    if (backdrop) backdrop.hidden = true;
    trigger?.setAttribute("aria-expanded", "false");
  },

  initMoreSheet() {
    const trigger = document.getElementById("mobile-more-trigger");
    const closeBtn = document.getElementById("mobile-more-close");
    const backdrop = document.getElementById("mobile-more-backdrop");
    const sheet = document.getElementById("mobile-more-sheet");
    if (!trigger || !sheet) return;

    trigger.addEventListener("click", () => {
      if (sheet.hidden) this.openMoreSheet();
      else this.closeMoreSheet();
    });
    closeBtn?.addEventListener("click", () => this.closeMoreSheet());
    backdrop?.addEventListener("click", () => this.closeMoreSheet());
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !sheet.hidden) this.closeMoreSheet();
    });
  },

  initBackButtons() {
    [document.getElementById("mobile-back-btn"), document.getElementById("topbar-back-btn")].forEach(btn => {
      btn?.addEventListener("click", () => this.goBack());
    });
  },

  goBack() {
    if (this.viewHistory.length > 1) {
      this.viewHistory.pop();
      const target = this.viewHistory[this.viewHistory.length - 1] || { view: "dashboard", subTab: null };
      this.isGoingBack = true;
      try {
        this.showView(target.view, { subTab: target.subTab || undefined });
      } finally {
        this.isGoingBack = false;
      }
      return;
    }
    this.showView("dashboard");
  },

  getActiveSubTabInfo(view = this.currentView) {
    if (view === "students" && typeof StudentManager !== "undefined") {
      return { key: StudentManager.getActiveSubTab?.() || "directory", label: StudentManager.getActiveSubTabLabel?.() || "Annuaire" };
    }
    if (view === "operations" && typeof OperationsManager !== "undefined") {
      return { key: OperationsManager.getActiveTab?.() || "all", label: OperationsManager.getActiveTabLabel?.() || "Vue complète" };
    }
    if (view === "reports" && typeof ReportsManager !== "undefined") {
      return { key: ReportsManager.getActiveTab?.() || "overview", label: ReportsManager.getActiveTabLabel?.() || "Synthèse" };
    }
    if (view === "settings" && typeof SettingsManager !== "undefined") {
      return { key: SettingsManager.getActiveSection?.() || "settings-card-general", label: SettingsManager.getSectionLabel?.() || "Centre & reçus" };
    }
    return null;
  },

  updateContextChrome() {
    const view = this.currentView;
    const subInfo = this.getActiveSubTabInfo(view);

    // Sidebar sub-menus open/active state
    document.querySelectorAll(".nav-sublist[data-nav-parent]").forEach(list => {
      list.classList.toggle("is-open", list.dataset.navParent === view);
    });
    document.querySelectorAll(".nav-subitem").forEach(btn => {
      const isMatch = btn.dataset.view === view && subInfo && btn.dataset.subtab === subInfo.key;
      btn.classList.toggle("is-active", Boolean(isMatch));
    });

    // Back button visibility
    const showBack = this.viewHistory.length > 1 || view !== "dashboard";
    const mobileBack = document.getElementById("mobile-back-btn");
    const topbarBack = document.getElementById("topbar-back-btn");
    if (mobileBack) mobileBack.hidden = !showBack;
    if (topbarBack) topbarBack.hidden = !showBack;

    // Breadcrumb (shown when exploring outside Dashboard)
    const crumb = document.getElementById("app-breadcrumb");
    if (!crumb) return;
    if (view === "dashboard") {
      crumb.hidden = true;
      crumb.replaceChildren();
      return;
    }

    crumb.hidden = false;
    crumb.replaceChildren();

    const homeBtn = document.createElement("button");
    homeBtn.type = "button";
    homeBtn.className = "breadcrumb-link";
    homeBtn.textContent = "Accueil";
    homeBtn.addEventListener("click", () => this.showView("dashboard"));
    crumb.appendChild(homeBtn);

    const sep1 = document.createElement("span");
    sep1.className = "breadcrumb-sep";
    sep1.textContent = "/";
    crumb.appendChild(sep1);

    const domainLabel = this.titles[view] || view;
    if (subInfo && subInfo.key !== "all") {
      const domainBtn = document.createElement("button");
      domainBtn.type = "button";
      domainBtn.className = "breadcrumb-link";
      domainBtn.textContent = domainLabel;
      domainBtn.addEventListener("click", () => this.showView(view));
      crumb.appendChild(domainBtn);

      const sep2 = document.createElement("span");
      sep2.className = "breadcrumb-sep";
      sep2.textContent = "/";
      const currentSub = document.createElement("span");
      currentSub.className = "breadcrumb-current";
      currentSub.textContent = subInfo.label;
      crumb.append(sep2, currentSub);
    } else {
      const currentDomain = document.createElement("span");
      currentDomain.className = "breadcrumb-current";
      currentDomain.textContent = domainLabel;
      crumb.appendChild(currentDomain);
    }
  },

  showView(view, options = {}) {
    const panels = [...document.querySelectorAll("[data-app-panel]")];
    const controls = [...document.querySelectorAll("[data-view]:not(.nav-subitem)")];
    const panel = panels.find(item => item.dataset.appPanel === view);
    if (!panel) return;

    this.closeMoreSheet();
    this.currentView = view;

    if (!this.isGoingBack) {
      const last = this.viewHistory[this.viewHistory.length - 1];
      const nextSub = options.subTab || null;
      if (!last || last.view !== view || last.subTab !== nextSub) {
        this.viewHistory.push({ view, subTab: nextSub });
        if (this.viewHistory.length > 25) this.viewHistory.shift();
      }
    }

    panels.forEach(item => { item.hidden = item !== panel; });
    controls.forEach(item => {
      if (item.dataset.view === view) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });

    const moreTrigger = document.getElementById("mobile-more-trigger");
    if (moreTrigger) {
      const isSecondary = ["groups", "prospects", "reports", "settings"].includes(view);
      if (isSecondary) moreTrigger.setAttribute("aria-current", "page");
      else moreTrigger.removeAttribute("aria-current");
    }

    const title = document.getElementById("view-title");
    if (title) title.textContent = this.titles[view] || "CAP SAVOIR MANAGER";

    if (view === "dashboard") this.renderDashboard();
    if (view === "groups") this.renderGroups();
    if (view === "reports" && typeof ReportsManager !== "undefined") ReportsManager.render?.();
    if (view === "settings" && typeof SettingsManager !== "undefined") SettingsManager.render();

    if (options.subTab) {
      if (view === "students" && typeof StudentManager !== "undefined") StudentManager.setSubTab?.(options.subTab);
      if (view === "operations" && typeof OperationsManager !== "undefined") OperationsManager.setActiveTab?.(options.subTab);
      if (view === "reports" && typeof ReportsManager !== "undefined") ReportsManager.setActiveTab?.(options.subTab);
      if (view === "settings" && typeof SettingsManager !== "undefined") SettingsManager.scrollToSection?.(options.subTab);
    }

    if (options.openTarget) {
      if (view === "operations" && typeof OperationsManager !== "undefined") {
        if (options.openTarget === "payment-form") OperationsManager.setActiveTab?.("payments");
        if (options.openTarget === "expense-form") OperationsManager.setActiveTab?.("expenses");
      }
      this.openTarget(options.openTarget);
    }

    this.updateContextChrome();
    document.getElementById("app")?.focus({ preventScroll: true });
    if (!options.subTab || view !== "settings") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  },

  initNavigation() {
    const controls = [...document.querySelectorAll("[data-view]")];
    const panels = [...document.querySelectorAll("[data-app-panel]")];
    if (!controls.length || !panels.length) return;

    controls.forEach(control => control.addEventListener("click", event => {
      if (control.tagName === "A") event.preventDefault();
      this.showView(control.dataset.view, {
        openTarget: control.dataset.open || null,
        subTab: control.dataset.subtab || null
      });
    }));
    const initial = controls.find(item => item.getAttribute("aria-current") === "page")?.dataset.view || "dashboard";
    this.viewHistory = [];
    this.showView(initial);
  },

  initQuickActions() {
    document.addEventListener("click", event => {
      const action = event.target.closest("[data-action]");
      if (!action) return;
      if (action.dataset.action === "focus-student-form") {
        event.preventDefault();
        this.closeMoreSheet();
        if (typeof StudentManager !== "undefined") {
          StudentManager.setSubTab?.("register");
        } else {
          const panel = document.getElementById("student-form-panel");
          if (panel) panel.open = true;
        }
        this.openTarget("student-name");
      }
      if (action.dataset.action === "view-student") {
        try {
          StudentManager.showDetails(action.dataset.studentId);
        } catch (error) {
          const message = document.getElementById("dashboard-message");
          if (message) {
            message.textContent = "Fiche indisponible : " + error.message;
            message.className = "inline-message message-error";
          }
        }
      }
    });
  },

  initGroupManagement() {
    const toggleBtn = document.getElementById("toggle-group-form");
    const cancelBtn = document.getElementById("cancel-group-edit");
    const panel = document.getElementById("group-form-panel");
    const form = document.getElementById("group-form");
    const msg = document.getElementById("groups-message");
    if (!form) return;

    const resetGroupForm = () => {
      form.reset();
      form.elements.previousId.value = "";
      form.elements.active.checked = true;
      const title = document.getElementById("group-form-title");
      if (title) title.textContent = "Créer ou modifier un groupe";
      if (panel) panel.open = false;
    };

    toggleBtn?.addEventListener("click", () => {
      resetGroupForm();
      if (panel) panel.open = true;
      document.getElementById("group-name-input")?.focus({ preventScroll: true });
    });

    cancelBtn?.addEventListener("click", () => {
      resetGroupForm();
      if (msg) msg.textContent = "";
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (typeof SettingsManager === "undefined") return;
      if (!form.reportValidity()) return;
      const submitBtn = form.querySelector?.('button[type="submit"]');
      if (submitBtn?.disabled) return;
      const prevText = submitBtn ? submitBtn.textContent : "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute?.("aria-busy", "true");
        submitBtn.textContent = "Enregistrement…";
      }
      const previousId = form.elements.previousId.value || null;
      const name = form.elements.name.value.trim();
      const hours = form.elements.hours.value.trim();
      const active = form.elements.active.checked;
      const days = [...form.querySelectorAll('input[name="days"]:checked')].map(el => Number(el.value));
      try {
        await SettingsManager.upsertGroup({ name, days, hours, active }, previousId);
        resetGroupForm();
        if (msg) {
          msg.textContent = previousId ? `Groupe « ${name} » mis à jour.` : `Groupe « ${name} » créé.`;
          msg.className = "inline-message";
        }
      } catch (error) {
        if (msg) {
          msg.textContent = error.message;
          msg.className = "inline-message message-error";
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.removeAttribute?.("aria-busy");
          submitBtn.textContent = prevText || "Enregistrer le groupe";
        }
      }
    });
  },

  openTarget(id) {
    const target = document.getElementById(id);
    if (!target) return;
    const details = target.closest("details");
    if (details) details.open = true;
    requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      if (target.matches("input, select, textarea")) target.focus({ preventScroll: true });
    });
  },

  formatMoney(value) {
    if (typeof AbidjanTime !== "undefined") return AbidjanTime.formatMoney(value);
    const currency = typeof SettingsManager !== "undefined" ? SettingsManager.get().school.currency || "FCFA" : "FCFA";
    return Math.round(Number(value || 0)).toLocaleString("fr-CI") + " " + currency;
  },

  formatDate(value) {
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
  },

  formatDateTime(value) {
    if (typeof AbidjanTime !== "undefined") return AbidjanTime.formatDateTime(value);
    if (!value) return "Date non renseignée";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return String(value);
    const timeParts = Object.fromEntries(new Intl.DateTimeFormat("fr-CI", {
      timeZone: "Africa/Abidjan", hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(parsed).map(part => [part.type, part.value]));
    const hour = timeParts.hour === "24" ? "00" : timeParts.hour;
    return `${this.formatDate(parsed.toISOString())} ${hour}:${timeParts.minute}`;
  },

  renderDashboard() {
    const container = document.getElementById("dashboard-metrics");
    const message = document.getElementById("dashboard-message");
    const groupList = document.getElementById("dashboard-groups");
    const regSummary = document.getElementById("dashboard-registration-summary");
    const remindersList = document.getElementById("dashboard-reminders");
    const attendanceList = document.getElementById("dashboard-attendance");
    const recentList = document.getElementById("dashboard-recent");
    if (!container || !message) return;

    try {
      const students = StudentManager.getAll();
      const attendance = AttendanceManager.getAll();
      const ledger = OperationsManager.getAll();
      const activeStudents = students.filter(student => !student.archived);
      const archivedStudents = students.filter(student => student.archived);
      const completedSessions = attendance.filter(record => (record.sessionStatus || "completed") === "completed");
      const received = ledger.payments.reduce((sum, item) => sum + item.amount, 0);
      const refunds = ledger.refunds.reduce((sum, item) => sum + item.amount, 0);
      const expenses = ledger.expenses.reduce((sum, item) => sum + item.amount, 0);
      const inflows = ledger.inflows.reduce((sum, item) => sum + item.amount, 0);
      const cashOperations = received - refunds + inflows - expenses;
      const initialCash = typeof SettingsManager !== "undefined" ? Number(SettingsManager.get().finance.initialCashBalance || 0) : 0;
      const remainingDue = ledger.charges.reduce((total, charge) => {
        const applied = ledger.payments.filter(p => p.chargeId === charge.id).reduce((s, p) => s + (p.appliedAmount ?? p.amount), 0);
        const refundsOnCharge = ledger.refunds.filter(r => r.chargeId === charge.id).reduce((s, r) => s + (r.chargeAmount ?? r.amount), 0);
        const creditsApplied = ledger.creditApplications.filter(a => a.chargeId === charge.id).reduce((s, a) => s + a.amount, 0);
        return total + Math.max(0, charge.amount - applied + refundsOnCharge - creditsApplied);
      }, 0);

      const metrics = [
        [String(activeStudents.length), "Élèves actifs", "accent", `${students.length} au total · ${archivedStudents.length} ancien(s)`],
        [this.formatMoney(received), "Paiements réellement reçus", "positive", `Cumul à ce jour · ${ledger.payments.length} encaissement(s)`],
        [this.formatMoney(remainingDue), "Montants restant à payer", remainingDue > 0 ? "warning" : "positive", ledger.charges.length ? `Sur ${ledger.charges.length} échéance(s) préparée(s)` : "Aucune échéance préparée"],
        [this.formatMoney(expenses), "Dépenses enregistrées", "", `Cumul à ce jour · ${ledger.expenses.length} décaissement(s)`],
        [
          this.formatMoney(initialCash > 0 ? initialCash + cashOperations : cashOperations),
          initialCash > 0 ? "Trésorerie totale (solde initial inclus)" : "Trésorerie nette déclarée",
          "navy",
          initialCash > 0
            ? `À ce jour · solde initial : ${this.formatMoney(initialCash)}`
            : `Cumul à ce jour · opérations : ${this.formatMoney(cashOperations)}`
        ]
      ];
      container.replaceChildren(...metrics.map(([value, label, tone, sub]) => {
        const card = document.createElement("article");
        card.className = "metric-card";
        if (tone) card.dataset.tone = tone;
        const number = document.createElement("strong");
        number.textContent = value;
        const caption = document.createElement("span");
        caption.textContent = label;
        const detail = document.createElement("small");
        detail.textContent = sub;
        card.append(number, caption, detail);
        return card;
      }));

      if (groupList) this.renderDashboardGroups(activeStudents, groupList);
      if (regSummary) this.renderRegistrationSummary(activeStudents, ledger, regSummary);
      if (remindersList) this.renderDashboardReminders(OperationsManager.getReminders(), remindersList);
      if (attendanceList) this.renderDashboardAttendance(completedSessions, attendanceList);
      if (recentList) this.renderRecent(ledger, recentList);

      message.textContent = `${completedSessions.length} séance(s) réalisée(s) · ${ledger.prospects.filter(p => p.status !== "Inscrit" && p.status !== "Non retenu").length} prospect(s) à suivre.`;
      message.className = "inline-message";
    } catch (error) {
      message.textContent = "Tableau de bord indisponible : " + error.message + ". Les données précédemment visibles peuvent ne plus être à jour.";
      message.className = "inline-message message-warning";
    }
  },

  renderRegistrationSummary(activeStudents, ledger, container) {
    if (!activeStudents.length) {
      container.textContent = "Aucun élève actif enregistré.";
      return;
    }
    const exempted = activeStudents.filter(s => s.registrationExempted).length;
    const regCharges = ledger.charges.filter(c => c.kind === "registration");
    const pendingReg = regCharges.filter(c => {
      const paid = ledger.payments.filter(p => p.chargeId === c.id).reduce((s, p) => s + (p.appliedAmount ?? p.amount), 0);
      const credits = ledger.creditApplications.filter(a => a.chargeId === c.id).reduce((s, a) => s + a.amount, 0);
      const refunds = ledger.refunds.filter(r => r.chargeId === c.id).reduce((s, r) => s + (r.chargeAmount ?? r.amount), 0);
      return paid + credits - refunds < c.amount;
    }).length;
    const settledReg = Math.max(0, regCharges.length - pendingReg);
    container.textContent = `Inscriptions : ${settledReg} réglée(s) · ${pendingReg} en attente · ${exempted} exonérée(s).`;
  },

  renderDashboardAttendance(completedSessions, container) {
    container.replaceChildren();
    if (!completedSessions.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "Aucune séance réalisée enregistrée pour le moment.";
      container.appendChild(empty);
      return;
    }
    completedSessions
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .slice(0, 4)
      .forEach(record => {
        const counts = { present: 0, late: 0, excused: 0, absent: 0 };
        (record.entries || []).forEach(e => {
          if (counts[e.status] !== undefined) counts[e.status]++;
        });
        const row = document.createElement("div");
        row.className = "dashboard-list-item";
        const info = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = `${record.group} · ${this.formatDate(record.date)}`;
        const detail = document.createElement("small");
        detail.textContent = `${counts.present} présent(s) · ${counts.late} retard(s) · ${counts.excused + counts.absent} absence(s)`;
        info.append(title, detail);
        row.appendChild(info);
        container.appendChild(row);
      });
  },

  getGroupDefinitions() {
    if (typeof SettingsManager !== "undefined") {
      return SettingsManager.getGroups(true).map(g => ({
        id: g.id,
        keys: [g.name, ...(Array.isArray(g.aliases) ? g.aliases : [])],
        name: g.name,
        days: g.days,
        schedule: SettingsManager.formatGroupDays(g.days),
        hours: g.hours,
        active: g.active !== false
      }));
    }
    return [
      { id: "G1", keys: ["G1", "Groupe 1"], name: "G1", days: [0, 3, 6], schedule: "Mercredi, samedi et dimanche", hours: "16 h–18 h", active: true },
      { id: "G2", keys: ["G2", "Groupe 2"], name: "G2", days: [1, 3, 5], schedule: "Lundi, mercredi et vendredi", hours: "19 h–21 h", active: true },
      { id: "G3", keys: ["G3", "Groupe 3"], name: "G3", days: [6], schedule: "Samedi", hours: "19 h–21 h", active: true }
    ];
  },

  renderDashboardGroups(students, container) {
    const definitions = this.getGroupDefinitions().filter(g => g.active);
    container.replaceChildren();
    definitions.forEach(group => {
      const members = students.filter(student => group.keys.includes(student.group));
      const row = document.createElement("div");
      row.className = "dashboard-group-row";
      const info = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = group.name;
      const schedule = document.createElement("small");
      schedule.textContent = `${group.schedule} · ${group.hours}`;
      info.append(name, schedule);
      const count = document.createElement("span");
      count.className = "dashboard-group-count";
      count.textContent = members.length + " élève(s)";
      row.append(info, count);
      container.appendChild(row);
    });
    const otherGroups = [...new Set(students.map(student => student.group).filter(group => !definitions.some(item => item.keys.includes(group))))];
    otherGroups.forEach(group => {
      const count = students.filter(student => student.group === group).length;
      const row = document.createElement("div");
      row.className = "dashboard-group-row";
      const name = document.createElement("strong");
      name.textContent = group || "Groupe non renseigné";
      const amount = document.createElement("span");
      amount.className = "dashboard-group-count";
      amount.textContent = count + " élève(s)";
      row.append(name, amount);
      container.appendChild(row);
    });
  },

  renderDashboardReminders(charges, container) {
    container.replaceChildren();
    if (!charges.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "Aucune échéance impayée à surveiller dans les prochains jours.";
      container.appendChild(empty);
      return;
    }
    charges.slice(0, 5).forEach(charge => {
      const row = document.createElement("div");
      row.className = "dashboard-list-item";
      const info = document.createElement("div");
      const student = document.createElement("strong");
      student.textContent = charge.studentName || "Élève";
      const detail = document.createElement("small");
      detail.textContent = charge.label + " · échéance " + this.formatDate(charge.dueDate);
      info.append(student, detail);
      row.appendChild(info);
      container.appendChild(row);
    });
  },

  renderRecent(ledger, container) {
    const entries = [
      ...ledger.payments.map(item => ({ date: item.date, label: "Paiement reçu · " + (item.studentName || "Élève"), amount: item.amount, kind: "Paiement" })),
      ...ledger.refunds.map(item => ({ date: item.date, label: "Remboursement · " + (item.studentName || "Élève"), amount: -item.amount, kind: "Remboursement" })),
      ...ledger.expenses.map(item => ({ date: item.date, label: "Dépense · " + item.label, amount: -item.amount, kind: "Dépense" })),
      ...ledger.inflows.map(item => ({ date: item.date, label: "Autre entrée · " + item.label, amount: item.amount, kind: "Entrée" }))
    ].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 5);
    container.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "Aucun mouvement financier enregistré.";
      container.appendChild(empty);
      return;
    }
    entries.forEach(entry => {
      const row = document.createElement("div");
      row.className = "dashboard-list-item";
      const info = document.createElement("div");
      const label = document.createElement("strong");
      label.textContent = entry.label;
      const date = document.createElement("small");
      date.textContent = entry.kind + " · " + this.formatDate(entry.date);
      info.append(label, date);
      const amount = document.createElement("span");
      amount.className = "dashboard-list-amount";
      amount.textContent = (entry.amount < 0 ? "−" : "+") + this.formatMoney(Math.abs(entry.amount));
      row.append(info, amount);
      container.appendChild(row);
    });
  },

  renderGroups() {
    const container = document.getElementById("groups-overview");
    if (!container) return;
    try {
      const students = StudentManager.getAll().filter(student => !student.archived);
      const attendanceRecords = typeof AttendanceManager !== "undefined" ? AttendanceManager.getAll() : [];
      const definitions = typeof SettingsManager !== "undefined"
        ? this.getGroupDefinitions()
        : [
            { id: "G1", keys: ["G1", "Groupe 1"], name: "G1", days: [0, 3, 6], schedule: "Mercredi, samedi et dimanche", hours: "16 h – 18 h", active: true },
            { id: "G2", keys: ["G2", "Groupe 2"], name: "G2", days: [1, 3, 5], schedule: "Lundi, mercredi et vendredi", hours: "19 h – 21 h", active: true },
            { id: "G3", keys: ["G3", "Groupe 3"], name: "G3", days: [6], schedule: "Samedi", hours: "19 h – 21 h", active: true }
          ];

      const cards = definitions.map(group => {
        const members = students.filter(student => group.keys.includes(student.group));
        const groupSessions = attendanceRecords
          .filter(r => (r.sessionStatus || "completed") === "completed" && group.keys.includes(r.group))
          .sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const article = document.createElement("article");
        article.className = "surface group-card";
        const header = document.createElement("div");
        header.className = "group-card-heading";
        const heading = document.createElement("div");
        const title = document.createElement("h3");
        title.textContent = group.name + (group.active === false ? " (inactif)" : "");
        const schedule = document.createElement("p");
        schedule.className = "group-schedule";
        schedule.textContent = `${group.schedule} · ${group.hours}`;
        const sessionMeta = document.createElement("p");
        sessionMeta.className = "group-session-meta";
        sessionMeta.textContent = groupSessions.length
          ? `${groupSessions.length} séance(s) réalisée(s) · dernière le ${this.formatDate(groupSessions[0].date)}`
          : "Aucune séance réalisée enregistrée";
        heading.append(title, schedule, sessionMeta);

        const meta = document.createElement("div");
        meta.className = "group-card-meta";
        const count = document.createElement("span");
        count.className = "group-count-tag";
        count.textContent = members.length + " élève(s)";
        meta.appendChild(count);

        if (typeof SettingsManager !== "undefined") {
          const editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.className = "group-edit-btn";
          editBtn.textContent = "Modifier";
          editBtn.addEventListener("click", () => {
            const form = document.getElementById("group-form");
            const panel = document.getElementById("group-form-panel");
            if (!form) return;
            form.elements.previousId.value = group.id || group.name;
            form.elements.name.value = group.name;
            form.elements.hours.value = group.hours;
            form.elements.active.checked = group.active !== false;
            form.querySelectorAll('input[name="days"]').forEach(cb => {
              cb.checked = Array.isArray(group.days) && group.days.includes(Number(cb.value));
            });
            const formTitle = document.getElementById("group-form-title");
            if (formTitle) formTitle.textContent = `Modifier le groupe ${group.name}`;
            if (panel) panel.open = true;
            document.getElementById("group-name-input")?.focus({ preventScroll: true });
          });
          meta.appendChild(editBtn);
        }

        header.append(heading, meta);
        article.appendChild(header);

        const list = document.createElement("ul");
        list.className = "group-member-list";
        if (!members.length) {
          const empty = document.createElement("li");
          empty.className = "muted-copy";
          empty.textContent = "Aucun élève actif dans ce groupe.";
          list.appendChild(empty);
        } else {
          members.forEach(student => list.appendChild(this.createMemberItem(student)));
        }
        article.appendChild(list);

        const assignable = students.filter(student => !group.keys.includes(student.group));
        if (assignable.length) {
          const assignRow = document.createElement("div");
          assignRow.className = "group-assign-row";
          const select = document.createElement("select");
          select.setAttribute("aria-label", `Transférer ou affecter un élève à ${group.name}`);
          select.add(new Option(`Transférer un élève vers ${group.name}…`, ""));
          assignable
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name, "fr"))
            .forEach(s => select.add(new Option(`${s.name} (${s.group || "sans groupe"})`, s.id)));
          const assignBtn = document.createElement("button");
          assignBtn.type = "button";
          assignBtn.textContent = "Affecter";
          assignBtn.addEventListener("click", async () => {
            if (!select.value || assignBtn.disabled) return;
            const prevText = assignBtn.textContent;
            assignBtn.disabled = true;
            assignBtn.setAttribute?.("aria-busy", "true");
            assignBtn.textContent = "Affectation…";
            try {
              await StudentManager.setGroup(select.value, group.name);
              const msg = document.getElementById("groups-message");
              if (msg) {
                msg.textContent = `Élève affecté au groupe ${group.name}.`;
                msg.className = "inline-message";
              }
              StudentManager.render?.();
              AttendanceManager.populateGroups?.();
              if (typeof ReportsManager !== "undefined") ReportsManager.render?.();
              this.renderGroups();
              this.renderDashboard();
            } catch (error) {
              const msg = document.getElementById("groups-message");
              if (msg) {
                msg.textContent = error.message;
                msg.className = "inline-message message-error";
              }
            } finally {
              assignBtn.disabled = false;
              assignBtn.removeAttribute?.("aria-busy");
              assignBtn.textContent = prevText;
            }
          });
          assignRow.append(select, assignBtn);
          article.appendChild(assignRow);
        }

        const quickFooter = document.createElement("div");
        quickFooter.className = "group-quick-footer";
        const callBtn = document.createElement("button");
        callBtn.type = "button";
        callBtn.className = "button button-quiet";
        callBtn.textContent = "Faire l’appel";
        callBtn.addEventListener("click", () => {
          this.showView("attendance");
          const attGroup = document.getElementById("attendance-group");
          if (attGroup) attGroup.value = group.name;
          AttendanceManager?.loadStudents?.();
        });
        quickFooter.appendChild(callBtn);
        article.appendChild(quickFooter);

        return article;
      });

      const legacy = [...new Set(students.map(student => student.group).filter(group => group && !definitions.some(item => item.keys.includes(group))))];
      legacy.forEach(group => {
        const members = students.filter(student => student.group === group);
        const article = document.createElement("article");
        article.className = "surface group-card";
        const header = document.createElement("div");
        header.className = "group-card-heading";
        const title = document.createElement("h3");
        title.textContent = group;
        const count = document.createElement("span");
        count.className = "group-count-tag";
        count.textContent = members.length + " élève(s)";
        header.append(title, count);
        article.appendChild(header);
        const list = document.createElement("ul");
        list.className = "group-member-list";
        members.forEach(student => list.appendChild(this.createMemberItem(student)));
        article.appendChild(list);
        cards.push(article);
      });
      container.replaceChildren(...cards);
    } catch (error) {
      container.textContent = "Groupes indisponibles : " + error.message;
    }
  },

  createMemberItem(student) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = student.name;
    button.dataset.action = "view-student";
    button.dataset.studentId = student.id;
    const level = document.createElement("small");
    level.textContent = student.level;
    item.append(button, level);
    return item;
  },

  updateFooter() {},
  async registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      console.warn("Service Worker non pris en charge.");
      return;
    }
    try {
      const registration = await navigator.serviceWorker.register("./service-worker.js");
      console.log("Service Worker enregistré :", registration.scope);
    } catch (error) {
      console.error("Erreur d'enregistrement du Service Worker :", error);
    }
  }
};

document.addEventListener("DOMContentLoaded", async () => {
  try {
    await DataRestoreRecovery.ready;
  } catch (error) {
    DataRestoreRecovery.showBlocked(error);
    return;
  }

  if (typeof AbidjanTime !== "undefined") AbidjanTime.init("#abidjan-clock");
  if (typeof SettingsManager !== "undefined") SettingsManager.init();
  StudentManager.init();
  AttendanceManager.init();
  OperationsManager.init();
  if (typeof ReportsManager !== "undefined") ReportsManager.init();
  App.init();

  const recoveryNotice = DataRestoreRecovery.consumeNotice();
  if (recoveryNotice) {
    const message = document.getElementById("dashboard-message");
    if (message) {
      message.textContent = recoveryNotice;
      message.className = "inline-message message-warning";
    }
  }
});
