"use strict";

// Configuration centralisée de CAP SAVOIR MANAGER
const SettingsManager = (() => {
  const storageKey = "cap-savoir-settings-v1";
  const WEEKDAYS = [
    { day: 1, label: "Lundi", short: "Lun" },
    { day: 2, label: "Mardi", short: "Mar" },
    { day: 3, label: "Mercredi", short: "Mer" },
    { day: 4, label: "Jeudi", short: "Jeu" },
    { day: 5, label: "Vendredi", short: "Ven" },
    { day: 6, label: "Samedi", short: "Sam" },
    { day: 0, label: "Dimanche", short: "Dim" }
  ];

  const DEFAULT_SETTINGS = () => ({
    version: 1,
    regional: {
      country: "Côte d'Ivoire",
      timeZone: "Africa/Abidjan",
      locale: "fr-CI",
      dateFormat: "JJ-MM-AAAA",
      timeFormat: "HH:mm",
      currencyCode: "XOF",
      currencyLabel: "FCFA"
    },
    school: {
      name: "CAP SAVOIR",
      location: "Yopougon Siporex, Abidjan",
      phone: "",
      currency: "FCFA",
      receiptFooter: "Document généré depuis CAP SAVOIR MANAGER."
    },
    finance: {
      initialCashBalance: 0,
      initialCashNote: "",
      registrationFee: 2000,
      graceDays: 15
    },
    groups: [
      { id: "G1", name: "G1", aliases: ["Groupe 1"], days: [0, 3, 6], hours: "16 h–18 h", active: true },
      { id: "G2", name: "G2", aliases: ["Groupe 2"], days: [1, 3, 5], hours: "19 h–21 h", active: true },
      { id: "G3", name: "G3", aliases: ["Groupe 3"], days: [6], hours: "19 h–21 h", active: true }
    ],
    levels: [
      { name: "CP1", monthlyFee: 5000, active: true },
      { name: "CP2", monthlyFee: 5000, active: true },
      { name: "CE1", monthlyFee: 5000, active: true },
      { name: "CE2", monthlyFee: 5000, active: true },
      { name: "CM1", monthlyFee: 5000, active: true },
      { name: "CM2", monthlyFee: 5000, active: true },
      { name: "6e", monthlyFee: 10000, active: true },
      { name: "5e", monthlyFee: 10000, active: true },
      { name: "4e", monthlyFee: 10000, active: true }
    ]
  });

  function readStored() {
    const defaults = DEFAULT_SETTINGS();
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw || !raw.trim()) return defaults;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return defaults;

      const regional = defaults.regional;
      const school = {
        ...defaults.school,
        ...(parsed.school && typeof parsed.school === "object" ? parsed.school : {}),
        currency: "FCFA"
      };
      const finance = { ...defaults.finance, ...(parsed.finance && typeof parsed.finance === "object" ? parsed.finance : {}) };
      finance.initialCashBalance = Number.isSafeInteger(Number(finance.initialCashBalance)) && Number(finance.initialCashBalance) >= 0
        ? Number(finance.initialCashBalance)
        : defaults.finance.initialCashBalance;
      finance.registrationFee = Number.isSafeInteger(Number(finance.registrationFee)) && Number(finance.registrationFee) >= 0
        ? Number(finance.registrationFee)
        : defaults.finance.registrationFee;
      finance.graceDays = Number.isSafeInteger(Number(finance.graceDays)) && Number(finance.graceDays) >= 0
        ? Number(finance.graceDays)
        : defaults.finance.graceDays;

      const groups = Array.isArray(parsed.groups) && parsed.groups.length
        ? parsed.groups
            .filter(g => g && typeof g.name === "string" && g.name.trim())
            .map(g => ({
              id: String(g.id || g.name).trim(),
              name: String(g.name).trim(),
              aliases: Array.isArray(g.aliases) ? g.aliases.map(String) : [],
              days: Array.isArray(g.days) ? g.days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : [],
              hours: String(g.hours || "").trim() || "À définir",
              active: g.active !== false
            }))
        : defaults.groups;

      const levels = Array.isArray(parsed.levels) && parsed.levels.length
        ? parsed.levels
            .filter(l => l && typeof l.name === "string" && l.name.trim())
            .map(l => ({
              name: String(l.name).trim(),
              monthlyFee: Number.isSafeInteger(Number(l.monthlyFee)) && Number(l.monthlyFee) >= 0 ? Number(l.monthlyFee) : 5000,
              active: l.active !== false
            }))
        : defaults.levels;

      return { version: 1, regional, school, finance, groups, levels };
    } catch {
      return defaults;
    }
  }

  async function save(nextSettings) {
    const serialized = JSON.stringify(nextSettings);
    const write = () => {
      localStorage.setItem(storageKey, serialized);
      if (localStorage.getItem(storageKey) !== serialized) {
        throw new Error("La vérification des paramètres enregistrés a échoué.");
      }
      globalThis.CloudSync?.scheduleSync?.();
    };
    if (typeof DataRestoreRecovery !== "undefined" && DataRestoreRecovery.withLock) {
      await DataRestoreRecovery.withLock(write);
    } else if (typeof navigator !== "undefined" && navigator.locks?.request) {
      await navigator.locks.request("cap-savoir-data-write", write);
    } else {
      write();
    }
    notifyModules();
  }

  function notifyModules() {
    try {
      if (typeof StudentManager !== "undefined") {
        StudentManager.refreshConfigSelectors?.();
        StudentManager.render?.();
      }
      if (typeof AttendanceManager !== "undefined") {
        AttendanceManager.populateGroups?.();
        AttendanceManager.renderHistory?.();
      }
      if (typeof OperationsManager !== "undefined") {
        OperationsManager.refreshConfigSelectors?.();
        OperationsManager.render?.();
      }
      if (typeof ReportsManager !== "undefined") {
        ReportsManager.render?.();
      }
      if (typeof App !== "undefined") {
        App.updateSchoolIdentity?.();
        App.renderDashboard?.();
        App.renderGroups?.();
      }
    } catch (error) {
      console.error("Erreur de synchronisation des paramètres :", error);
    }
  }

  function formatGroupDays(days) {
    if (!Array.isArray(days) || !days.length) return "Aucun jour défini";
    const order = WEEKDAYS.map(item => item.day);
    const labels = [...new Set(days)]
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
      .map(d => WEEKDAYS.find(w => w.day === d)?.label.toLowerCase())
      .filter(Boolean);
    if (!labels.length) return "Aucun jour défini";
    const formatted = labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(", ")} et ${labels[labels.length - 1]}`;
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }

  function getGroups(includeInactive = false) {
    const groups = readStored().groups;
    return includeInactive ? groups : groups.filter(g => g.active !== false);
  }

  function findGroup(groupValue) {
    const target = String(groupValue || "").trim();
    if (!target) return null;
    return readStored().groups.find(
      g => g.id === target || g.name === target || (Array.isArray(g.aliases) && g.aliases.includes(target))
    ) || null;
  }

  function isScheduledGroupDay(groupValue, dateValue) {
    const group = findGroup(groupValue);
    if (!group) return false;
    const day = typeof AbidjanTime !== "undefined"
      ? AbidjanTime.getDayOfWeek(dateValue)
      : new Date(`${dateValue}T12:00:00Z`).getUTCDay();
    return group.days.includes(day);
  }

  function getLevels(includeInactive = false) {
    const levels = readStored().levels;
    return includeInactive ? levels : levels.filter(l => l.active !== false);
  }

  function getFeeForLevel(levelName) {
    const found = readStored().levels.find(l => l.name === levelName);
    return found ? found.monthlyFee : null;
  }

  async function upsertGroup(groupData, previousId = null) {
    const settings = readStored();
    const name = String(groupData.name || "").trim();
    const hours = String(groupData.hours || "").trim();
    const days = Array.isArray(groupData.days) ? groupData.days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    if (!name) throw new Error("Indiquez le nom du groupe.");
    if (!days.length) throw new Error("Sélectionnez au moins un jour de cours.");
    if (!hours) throw new Error("Indiquez les horaires du groupe.");

    const existingIndex = previousId
      ? settings.groups.findIndex(g => g.id === previousId || g.name === previousId)
      : -1;

    const duplicate = settings.groups.some((g, idx) => idx !== existingIndex && g.name.toLowerCase() === name.toLowerCase());
    if (duplicate) throw new Error(`Un groupe nommé « ${name} » existe déjà.`);

    if (existingIndex >= 0) {
      const current = settings.groups[existingIndex];
      const aliases = Array.isArray(current.aliases) ? [...current.aliases] : [];
      if (current.name !== name && !aliases.includes(current.name)) {
        aliases.push(current.name);
      }
      settings.groups[existingIndex] = {
        ...current,
        name,
        aliases,
        days,
        hours,
        active: groupData.active !== false
      };
    } else {
      settings.groups.push({
        id: name,
        name,
        aliases: [],
        days,
        hours,
        active: true
      });
    }
    await save(settings);
  }

  function showMessage(text, isError = false) {
    const msg = document.getElementById("settings-message");
    if (!msg) return;
    msg.textContent = text;
    msg.className = isError ? "inline-message message-error" : "inline-message";
  }

  async function withSubmitLock(form, fn, loadingText = "Enregistrement…") {
    const btn = form?.querySelector?.('button[type="submit"]');
    if (btn?.disabled) return;
    const prevText = btn ? btn.textContent : "";
    if (btn) {
      btn.disabled = true;
      btn.setAttribute?.("aria-busy", "true");
      btn.textContent = loadingText;
    }
    try {
      return await fn();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.removeAttribute?.("aria-busy");
        btn.textContent = prevText;
      }
    }
  }

  function render() {
    const container = document.getElementById("settings-dynamic-host");
    if (!container) return;
    const settings = readStored();

    container.replaceChildren();

    // 1. Informations générales & trésorerie initiale
    const generalCard = document.createElement("section");
    generalCard.className = "surface settings-card";
    generalCard.id = "settings-card-general";
    generalCard.innerHTML = `
      <div class="section-heading">
        <div><p class="eyebrow">ÉTABLISSEMENT &amp; TRÉSORERIE</p><h3>Informations générales du centre</h3></div>
      </div>
      <form id="settings-general-form" class="form-grid">
        <label class="field"><span>Nom du centre</span><input name="schoolName" required maxlength="80"></label>
        <label class="field"><span>Localisation</span><input name="location" required maxlength="120"></label>
        <label class="field"><span>Téléphone du centre</span><input name="phone" type="tel" maxlength="30"></label>
        <label class="field"><span>Solde initial de trésorerie (FCFA)</span><input name="initialCashBalance" type="number" min="0" step="1" required></label>
        <label class="field field-wide"><span>Note sur le solde initial</span><input name="initialCashNote" maxlength="140" placeholder="Ex. Solde d’ouverture vérifié au cahier"></label>
        <label class="field field-wide"><span>Mention de pied de reçu</span><input name="receiptFooter" maxlength="160"></label>
        <div class="form-actions field-wide">
          <button class="button button-primary" type="submit">Enregistrer les informations</button>
        </div>
      </form>
    `;
    const generalForm = generalCard.querySelector("#settings-general-form");
    generalForm.elements.schoolName.value = settings.school.name;
    generalForm.elements.location.value = settings.school.location;
    generalForm.elements.phone.value = settings.school.phone || "";
    generalForm.elements.initialCashBalance.value = String(settings.finance.initialCashBalance || 0);
    generalForm.elements.initialCashNote.value = settings.finance.initialCashNote || "";
    generalForm.elements.receiptFooter.value = settings.school.receiptFooter || "";

    generalForm.addEventListener("submit", (e) => {
      e.preventDefault();
      withSubmitLock(generalForm, async () => {
        try {
          const latest = readStored();
          const initialCash = Number(generalForm.elements.initialCashBalance.value);
          if (!Number.isSafeInteger(initialCash) || initialCash < 0) {
            throw new Error("Le solde initial doit être un entier positif ou nul.");
          }
          latest.school = {
            name: generalForm.elements.schoolName.value.trim() || "CAP SAVOIR",
            location: generalForm.elements.location.value.trim() || "Yopougon Siporex, Abidjan",
            phone: generalForm.elements.phone.value.trim(),
            currency: "FCFA",
            receiptFooter: generalForm.elements.receiptFooter.value.trim() || "Document généré depuis CAP SAVOIR MANAGER."
          };
          latest.finance.initialCashBalance = initialCash;
          latest.finance.initialCashNote = generalForm.elements.initialCashNote.value.trim();
          await save(latest);
          showMessage("Paramètres généraux et trésorerie initiale enregistrés.");
          render();
        } catch (error) {
          showMessage(error.message, true);
        }
      });
    });

    // 1b. Paramètres régionaux automatiques (Côte d'Ivoire)
    const regionalCard = document.createElement("section");
    regionalCard.className = "surface settings-card";
    regionalCard.id = "settings-card-regional";
    const liveClock = typeof AbidjanTime !== "undefined"
      ? AbidjanTime.formatHeaderClock()
      : "Heure d’Abidjan (UTC+0)";
    regionalCard.innerHTML = `
      <div class="section-heading">
        <div>
          <p class="eyebrow">RÉGION &amp; HORODATAGE AUTOMATIQUES</p>
          <h3>Paramètres régionaux (Côte d’Ivoire)</h3>
          <p class="muted-copy">Appliqués automatiquement dans toute l’application, indépendamment du réglage de l’appareil.</p>
        </div>
      </div>
      <div class="regional-grid">
        <div class="regional-item"><span>Pays</span><strong>Côte d’Ivoire</strong></div>
        <div class="regional-item"><span>Fuseau horaire</span><strong>Africa/Abidjan (UTC+0)</strong></div>
        <div class="regional-item"><span>Langue</span><strong>Français (fr-CI)</strong></div>
        <div class="regional-item"><span>Format de date</span><strong>JJ-MM-AAAA</strong></div>
        <div class="regional-item"><span>Format horaire</span><strong>24 heures (HH:mm)</strong></div>
        <div class="regional-item"><span>Devise</span><strong>Franc CFA BCEAO (XOF · FCFA)</strong></div>
      </div>
      <p class="muted-copy" style="margin:12px 0 0">Référence actuelle : <strong>${liveClock}</strong></p>
    `;

    // 2. Tarifs, niveaux et inscription
    const tariffCard = document.createElement("section");
    tariffCard.className = "surface settings-card";
    tariffCard.id = "settings-card-tariffs";
    const levelRowsHtml = settings.levels.map((lvl, index) => `
      <div class="settings-level-row" data-level-index="${index}">
        <label class="checkbox-field"><input type="checkbox" name="levelActive" ${lvl.active ? "checked" : ""}><strong>${lvl.name}</strong></label>
        <label class="field"><span>Scolarité mensuelle (FCFA)</span><input type="number" name="levelFee" min="0" step="100" value="${lvl.monthlyFee}" required></label>
      </div>
    `).join("");

    tariffCard.innerHTML = `
      <div class="section-heading">
        <div><p class="eyebrow">FACTURATION &amp; SCOLARITÉ</p><h3>Niveaux, tarifs et frais d’inscription</h3></div>
      </div>
      <form id="settings-tariffs-form" class="form-grid">
        <label class="field"><span>Frais d’inscription (FCFA)</span><input name="registrationFee" type="number" min="0" step="100" required></label>
        <label class="field"><span>Délai de tolérance (jours)</span><input name="graceDays" type="number" min="0" max="90" step="1" required></label>
        <div class="field-wide settings-levels-grid">${levelRowsHtml}</div>
        <div class="form-actions field-wide">
          <button class="button button-primary" type="submit">Enregistrer les tarifs et niveaux</button>
        </div>
      </form>
      <form id="settings-add-level-form" class="settings-inline-add">
        <label class="field"><span>Nouveau niveau</span><input name="newLevelName" placeholder="Ex. 3e" maxlength="20" required></label>
        <label class="field"><span>Tarif mensuel (FCFA)</span><input name="newLevelFee" type="number" min="0" step="100" value="10000" required></label>
        <button class="button button-secondary" type="submit">＋ Ajouter un niveau</button>
      </form>
    `;
    const tariffsForm = tariffCard.querySelector("#settings-tariffs-form");
    tariffsForm.elements.registrationFee.value = String(settings.finance.registrationFee);
    tariffsForm.elements.graceDays.value = String(settings.finance.graceDays);

    tariffsForm.addEventListener("submit", (e) => {
      e.preventDefault();
      withSubmitLock(tariffsForm, async () => {
        try {
          const latest = readStored();
          const regFee = Number(tariffsForm.elements.registrationFee.value);
          const graceDays = Number(tariffsForm.elements.graceDays.value);
          if (!Number.isSafeInteger(regFee) || regFee < 0) throw new Error("Frais d'inscription invalides.");
          if (!Number.isSafeInteger(graceDays) || graceDays < 0) throw new Error("Délai de tolérance invalide.");
          latest.finance.registrationFee = regFee;
          latest.finance.graceDays = graceDays;

          const rows = [...tariffCard.querySelectorAll(".settings-level-row")];
          rows.forEach((row, idx) => {
            const active = row.querySelector('[name="levelActive"]').checked;
            const fee = Number(row.querySelector('[name="levelFee"]').value);
            if (!Number.isSafeInteger(fee) || fee < 0) throw new Error("Un tarif de niveau est invalide.");
            if (latest.levels[idx]) {
              latest.levels[idx].active = active;
              latest.levels[idx].monthlyFee = fee;
            }
          });
          await save(latest);
          showMessage("Tarifs et niveaux mis à jour. Les échéances déjà émises restent figées.");
          render();
        } catch (error) {
          showMessage(error.message, true);
        }
      });
    });

    const addLevelForm = tariffCard.querySelector("#settings-add-level-form");
    addLevelForm.addEventListener("submit", (e) => {
      e.preventDefault();
      withSubmitLock(addLevelForm, async () => {
        try {
          const latest = readStored();
          const name = addLevelForm.elements.newLevelName.value.trim();
          const fee = Number(addLevelForm.elements.newLevelFee.value);
          if (!name) throw new Error("Saisissez un nom de niveau.");
          if (!Number.isSafeInteger(fee) || fee < 0) throw new Error("Tarif mensuel invalide.");
          if (latest.levels.some(l => l.name.toLowerCase() === name.toLowerCase())) {
            throw new Error(`Le niveau « ${name} » existe déjà.`);
          }
          latest.levels.push({ name, monthlyFee: fee, active: true });
          await save(latest);
          showMessage(`Niveau « ${name} » ajouté.`);
          render();
        } catch (error) {
          showMessage(error.message, true);
        }
      }, "Ajout…");
    });

    // 3. Résumé rapide des groupes configurés (lien direct vers Groupes)
    const groupsSummaryCard = document.createElement("section");
    groupsSummaryCard.className = "surface settings-card";
    groupsSummaryCard.id = "settings-card-groups";
    const groupRows = settings.groups.map(g => `
      <div class="dashboard-list-item">
        <div>
          <strong>${g.name}${g.active === false ? " (inactif)" : ""}</strong>
          <small>${formatGroupDays(g.days)} · ${g.hours}</small>
        </div>
        <button type="button" class="button button-quiet" data-view="groups">Modifier dans Groupes</button>
      </div>
    `).join("");
    groupsSummaryCard.innerHTML = `
      <div class="section-heading">
        <div><p class="eyebrow">ORGANISATION DES COURS</p><h3>Groupes et horaires enregistrés</h3></div>
        <button type="button" class="text-action" data-view="groups">Gérer les groupes</button>
      </div>
      <div class="dashboard-list">${groupRows}</div>
    `;
    groupsSummaryCard.querySelectorAll("[data-view='groups']").forEach(btn => {
      btn.addEventListener("click", () => App?.showView?.("groups"));
    });

    // 4. Règles d'inscription, exemptions, reçus et sécurité
    const securityCard = document.createElement("section");
    securityCard.className = "surface settings-card";
    securityCard.id = "settings-card-security";
    const regFeeText = typeof AbidjanTime !== "undefined"
      ? AbidjanTime.formatMoney(settings.finance.registrationFee || 0)
      : `${settings.finance.registrationFee || 0} FCFA`;
    securityCard.innerHTML = `
      <div class="section-heading">
        <div>
          <p class="eyebrow">RÈGLES MÉTIER &amp; SÉCURITÉ</p>
          <h3>Inscriptions, reçus et protection des écritures</h3>
          <p class="muted-copy">Garanties actives dans l’application pour éviter toute erreur comptable ou perte de données.</p>
        </div>
      </div>
      <div class="dashboard-list">
        <div class="dashboard-list-item">
          <div>
            <strong>Règles d’inscription &amp; exemptions</strong>
            <small>Frais configurés à ${regFeeText} · exonération explicite par fiche élève · tolérance de ${settings.finance.graceDays} jour(s) · aucune facturation rétroactive automatique sur les anciens élèves.</small>
          </div>
        </div>
        <div class="dashboard-list-item">
          <div>
            <strong>Configuration des reçus</strong>
            <small>Identifiant numérique unique (DIG-…) · contrôle manuel du cahier physique obligatoire pour les reçus papier · pied de reçu : « ${settings.school.receiptFooter || "Document généré depuis CAP SAVOIR MANAGER."} ».</small>
          </div>
        </div>
        <div class="dashboard-list-item">
          <div>
            <strong>Paramètres de sécurité disponibles</strong>
            <small>Verrouillage exclusif des écritures (Web Locks) · vérification lecture/écriture après chaque enregistrement · sauvegarde préalable complète vérifiée avant toute restauration · historique des révisions de présences conservé.</small>
          </div>
        </div>
      </div>
    `;

    const syncState = globalThis.CloudSync?.getStatus?.();
    if (syncState) {
      const syncRow = document.createElement("div");
      syncRow.className = "dashboard-list-item";
      const syncInfo = document.createElement("div");
      const syncTitle = document.createElement("strong");
      syncTitle.textContent = "État de la synchronisation distante";
      const syncDetail = document.createElement("small");
      if (!syncState.signedIn) {
        syncDetail.textContent = "Mode local actif (aucun compte Google connecté). Vos données sont enregistrées uniquement dans ce navigateur.";
      } else if (syncState.status === "synced" && syncState.lastSyncedAt) {
        const formattedSync = typeof AbidjanTime !== "undefined"
          ? AbidjanTime.formatDateTime(syncState.lastSyncedAt)
          : syncState.lastSyncedAt;
        syncDetail.textContent = `Connecté (${syncState.userEmail || "compte Google"}) · dernière confirmation serveur : ${formattedSync}.`;
      } else if (syncState.status === "pending") {
        syncDetail.textContent = `Connecté (${syncState.userEmail || "compte Google"}) · modifications locales en attente d’envoi au serveur.`;
      } else if (syncState.status === "error") {
        syncDetail.textContent = syncState.lastError || "Synchronisation distante en erreur ; données conservées localement.";
      } else if (syncState.status === "syncing") {
        syncDetail.textContent = "Synchronisation avec le serveur en cours…";
      } else {
        syncDetail.textContent = `Connecté (${syncState.userEmail || "compte Google"}) · prêt à synchroniser.`;
      }
      syncInfo.append(syncTitle, syncDetail);
      syncRow.appendChild(syncInfo);
      if (syncState.signedIn && typeof globalThis.CloudSync?.pushNow === "function") {
        const syncBtn = document.createElement("button");
        syncBtn.type = "button";
        syncBtn.className = "button button-quiet";
        syncBtn.textContent = syncState.status === "syncing" ? "Synchronisation…" : "Synchroniser maintenant";
        syncBtn.disabled = syncState.status === "syncing";
        syncBtn.addEventListener("click", () => { void globalThis.CloudSync.pushNow(); });
        syncRow.appendChild(syncBtn);
      }
      securityCard.querySelector(".dashboard-list")?.appendChild(syncRow);
    }

    const pwaState = typeof App !== "undefined" ? App.getPwaInstallState?.() : null;
    if (pwaState && !pwaState.isStandalone && (pwaState.canInstall || pwaState.isIosSafari)) {
      const pwaRow = document.createElement("div");
      pwaRow.className = "dashboard-list-item";
      const pwaInfo = document.createElement("div");
      const pwaTitle = document.createElement("strong");
      pwaTitle.textContent = "Application hors ligne (PWA)";
      const pwaHint = document.createElement("small");
      pwaHint.textContent = pwaState.canInstall
        ? "Installez CAP SAVOIR MANAGER sur l’écran d’accueil de ce téléphone ou ordinateur."
        : "Sur Safari iOS : touchez Partager puis « Sur l’écran d’accueil » pour installer l’application.";
      pwaInfo.append(pwaTitle, pwaHint);
      pwaRow.appendChild(pwaInfo);
      if (pwaState.canInstall) {
        const installBtn = document.createElement("button");
        installBtn.type = "button";
        installBtn.className = "button button-secondary";
        installBtn.textContent = "Installer l’application";
        installBtn.addEventListener("click", () => App.promptPwaInstall?.());
        pwaRow.appendChild(installBtn);
      }
      securityCard.querySelector(".dashboard-list")?.appendChild(pwaRow);
    }

    container.append(generalCard, regionalCard, tariffCard, groupsSummaryCard, securityCard);
  }

  let activeSectionId = "settings-card-general";

  function scrollToSection(sectionId) {
    activeSectionId = sectionId || "settings-card-general";
    const target = document.getElementById(activeSectionId);
    if (target) {
      requestAnimationFrame?.(() => {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    if (typeof App !== "undefined") App.updateContextChrome?.();
  }

  function getSectionLabel(sectionId = activeSectionId) {
    const labels = {
      "settings-card-general": "Centre & reçus",
      "settings-card-regional": "Paramètres régionaux",
      "settings-card-tariffs": "Niveaux & tarifs",
      "settings-card-groups": "Groupes",
      "settings-card-security": "Règles & sécurité",
      "settings-backup-panel": "Sauvegardes"
    };
    return labels[sectionId] || "Centre & reçus";
  }

  function init() {
    render();
  }

  return {
    storageKey,
    WEEKDAYS,
    get: readStored,
    save,
    getGroups,
    findGroup,
    formatGroupDays,
    isScheduledGroupDay,
    getLevels,
    getFeeForLevel,
    upsertGroup,
    scrollToSection,
    getActiveSection: () => activeSectionId,
    getSectionLabel,
    render,
    init
  };
})();
