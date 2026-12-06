import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  History,
  LogIn,
  LogOut,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  Users,
} from 'lucide-react';
import { formatDate, formatDateTime, formatMoney, todayDate } from '../core/abidjan-time.ts';
import {
  ROLE_LABELS,
  fetchAuditLogs,
  fetchTeam,
  inviteMember,
  pushNow,
  removeMember,
  signIn,
  signOutAccount,
  updateMember,
  type AuditLogEntry,
  type TeamMember,
} from '../core/cloud-sync.ts';
import {
  captureRestoreSnapshot,
  downloadTextFile,
  previewBackupBundle,
  restoreAllBackup,
} from '../core/finance-engine.ts';
import {
  recordBackupExportTimestamp,
  saveSettings,
  saveTariffSettings,
} from '../core/settings-store.ts';
import type { BackupPreviewSummary, TeamRole } from '../core/types.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';
import { BrandLogo } from '../components/BrandLogo.tsx';

type SettingsSectionId = 'team' | 'center' | 'tariffs' | 'backup' | 'audit';

export function SettingsView() {
  const {
    students,
    ledger,
    settings,
    cloud,
    clockText,
    canWriteDomain,
    syncDomain,
    confirmDialog,
    canInstallPwa,
    isIosSafari,
    promptPwaInstall,
    notify,
  } = useWorkspace();

  const canEdit = canWriteDomain('settings');
  const isDirection = !cloud.signedIn || cloud.role === 'direction';

  const [openSection, setOpenSection] = useState<SettingsSectionId | null>(null);
  const toggleSection = (id: SettingsSectionId) => {
    setOpenSection((prev) => (prev === id ? null : id));
  };

  const [schoolName, setSchoolName] = useState(settings.school.name);
  const [schoolLocation, setSchoolLocation] = useState(settings.school.location);
  const [schoolPhone, setSchoolPhone] = useState(settings.school.phone);
  const [initialCash, setInitialCash] = useState(String(settings.finance.initialCashBalance));
  const [initialNote, setInitialNote] = useState(settings.finance.initialCashNote);
  const [receiptFooter, setReceiptFooter] = useState(settings.school.receiptFooter);

  const [regFee, setRegFee] = useState(String(settings.finance.registrationFee));
  const [graceDays, setGraceDays] = useState(String(settings.finance.graceDays));
  const [tariffEffectiveDate, setTariffEffectiveDate] = useState(todayDate());
  const [levelsDraft, setLevelsDraft] = useState(settings.levels);
  const [newLvlName, setNewLvlName] = useState('');
  const [newLvlFee, setNewLvlFee] = useState('10000');

  // Team & Audit state
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TeamRole>('secretariat');
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  // Backup preview modal & hidden file input ref
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [backupPreview, setBackupPreview] = useState<{
    parsed: unknown;
    summary: BackupPreviewSummary;
  } | null>(null);
  const previewDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = previewDialogRef.current;
    if (!dlg) return;
    if (backupPreview && !dlg.open) dlg.showModal();
    else if (!backupPreview && dlg.open) dlg.close();
  }, [backupPreview]);

  useEffect(() => {
    setSchoolName(settings.school.name);
    setSchoolLocation(settings.school.location);
    setSchoolPhone(settings.school.phone);
    setInitialCash(String(settings.finance.initialCashBalance));
    setInitialNote(settings.finance.initialCashNote);
    setReceiptFooter(settings.school.receiptFooter);
    setRegFee(String(settings.finance.registrationFee));
    setGraceDays(String(settings.finance.graceDays));
    setLevelsDraft(settings.levels);
  }, [settings]);

  const loadTeamAndAudit = useCallback(async () => {
    if (!cloud.signedIn || cloud.role !== 'direction') return;
    setLoadingAudit(true);
    try {
      const [teamRes, logsRes] = await Promise.all([fetchTeam(), fetchAuditLogs(80)]);
      setMembers(teamRes.members);
      setAuditLogs(logsRes);
    } catch {
      // Handled gracefully
    } finally {
      setLoadingAudit(false);
    }
  }, [cloud.signedIn, cloud.role]);

  useEffect(() => {
    void loadTeamAndAudit();
  }, [loadTeamAndAudit]);

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const nextCash = Number(initialCash);
      if (!Number.isSafeInteger(nextCash) || nextCash < 0) {
        throw new Error('Le solde initial doit être un entier positif ou nul.');
      }
      await saveSettings(
        {
          ...settings,
          school: {
            name: schoolName.trim() || 'CAP SAVOIR',
            location: schoolLocation.trim() || 'Yopougon Siporex, Abidjan',
            phone: schoolPhone.trim(),
            currency: 'FCFA',
            receiptFooter: receiptFooter.trim() || 'Document généré depuis CAP SAVOIR MANAGER.',
          },
          finance: {
            ...settings.finance,
            initialCashBalance: nextCash,
            initialCashNote: initialNote.trim(),
          },
        },
        canEdit,
        () => syncDomain('settings')
      );
      notify('Paramètres du centre enregistrés.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Enregistrement impossible.', 'error');
    }
  };

  const handleSaveTariffs = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fee = Number(regFee);
      const grace = Number(graceDays);
      if (!Number.isSafeInteger(fee) || fee < 0) throw new Error("Frais d'inscription invalides.");
      if (!Number.isSafeInteger(grace) || grace < 0) throw new Error('Délai de tolérance invalide.');
      await saveTariffSettings(
        {
          registrationFee: fee,
          graceDays: grace,
          levels: levelsDraft,
          effectiveFrom: tariffEffectiveDate || todayDate(),
        },
        canEdit,
        () => syncDomain('settings')
      );
      notify(
        `Tarifs enregistrés (effet à partir du ${formatDate(tariffEffectiveDate || todayDate())}, historique conservé).`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur de sauvegarde.', 'error');
    }
  };

  const handleAddLevel = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newLvlName.trim();
    const fee = Number(newLvlFee);
    if (!clean || !Number.isSafeInteger(fee) || fee < 0) {
      notify('Nom et tarif valides requis.', 'error');
      return;
    }
    if (levelsDraft.some((l) => l.name.toLowerCase() === clean.toLowerCase())) {
      notify(`Le niveau « ${clean} » existe déjà.`, 'error');
      return;
    }
    const updatedLevels = [
      ...levelsDraft,
      {
        name: clean,
        monthlyFee: fee,
        active: true,
        tariffHistory: [{ monthlyFee: fee, effectiveFrom: tariffEffectiveDate || todayDate() }],
      },
    ];
    await saveTariffSettings(
      {
        registrationFee: Number(regFee || settings.finance.registrationFee),
        graceDays: Number(graceDays || settings.finance.graceDays),
        levels: updatedLevels,
        effectiveFrom: tariffEffectiveDate || todayDate(),
      },
      canEdit,
      () => syncDomain('settings')
    );
    setNewLvlName('');
    notify(`Niveau « ${clean} » ajouté.`, 'success');
  };

  const handleExportBackup = async () => {
    try {
      const snap = captureRestoreSnapshot();
      downloadTextFile(
        JSON.stringify(snap.bundle, null, 2),
        `cap-savoir-sauvegarde-${todayDate()}.json`,
        'application/json'
      );
      await recordBackupExportTimestamp(() => syncDomain('settings'));
      notify('Sauvegarde JSON complète exportée.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Export impossible.', 'error');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const summary = previewBackupBundle(parsed, {
        students,
        payments: ledger.payments,
      });
      setBackupPreview({ parsed, summary });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Fichier de sauvegarde invalide.', 'error');
    }
  };

  const handleConfirmRestore = async () => {
    if (!backupPreview) return;
    const parsed = backupPreview.parsed;
    setBackupPreview(null);
    const ok = await confirmDialog({
      title: 'Confirmer la restauration complète',
      message:
        'Une sauvegarde automatique de l’état actuel sera téléchargée juste avant le remplacement des données. Continuer ?',
      confirmLabel: 'Restaurer maintenant',
      tone: 'danger',
    });
    if (!ok) return;

    try {
      const before = captureRestoreSnapshot();
      await restoreAllBackup(parsed, before.raw, downloadTextFile, () =>
        syncDomain('all', true)
      );
      notify('Restauration complète vérifiée avec succès.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Restauration échouée.', 'error');
    }
  };

  const avatarInitials = (cloud.userEmail || settings.school.name || 'CS')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      {/* Compact Account & Sync Header Card */}
      <section className="rounded-3xl bg-[#172B46] text-white p-5 flex items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[#F28A45] text-white font-extrabold text-base flex items-center justify-center shrink-0">
            {avatarInitials}
          </div>
          <div className="min-w-0">
            <div className="text-sm sm:text-base font-extrabold truncate">
              {cloud.signedIn ? cloud.userEmail : 'Poste local hors ligne'}
            </div>
            <div className="text-xs text-slate-300 mt-0.5 truncate">
              {cloud.workspace
                ? `${ROLE_LABELS[cloud.workspace.role]} · Révision #${cloud.workspace.syncRevision}`
                : clockText}
            </div>
          </div>
        </div>

        {!cloud.signedIn ? (
          <button
            type="button"
            onClick={() => void signIn().catch(() => {})}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-xs font-semibold text-white inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <LogIn className="w-4 h-4" />
            <span>Connexion</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void pushNow()}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${cloud.status === 'syncing' ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Synchroniser</span>
          </button>
        )}
      </section>

      {!canEdit && cloud.signedIn && (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          <strong>Mode lecture seule ({ROLE_LABELS[cloud.role!]}):</strong> Les paramètres généraux, tarifs et restaurations sont réservés au rôle Direction.
        </div>
      )}

      {/* Clean Grouped Settings List */}
      <div className="rounded-2xl border border-slate-200/80 bg-white divide-y divide-slate-100 overflow-hidden shadow-2xs">
        {/* 1. Team & Roles */}
        <div>
          <button
            type="button"
            onClick={() => toggleSection('team')}
            className="w-full min-h-[68px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F4F0]/60 transition-colors"
            aria-expanded={openSection === 'team'}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-[#DCE8F0] text-[#172B46] inline-flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#172B46]">Équipe &amp; Rôles d’accès</div>
                <div className="text-xs text-slate-500 truncate mt-0.5">
                  {cloud.signedIn
                    ? `${members.length || 1} membre(s) · Rôle actif : ${ROLE_LABELS[cloud.role!]}`
                    : 'Connectez Google pour inviter votre équipe'}
                </div>
              </div>
            </div>
            {openSection === 'team' ? (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>

          {openSection === 'team' && (
            <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-slate-100 bg-[#F5F4F0]/40 space-y-4">
              {!cloud.signedIn ? (
                <p className="text-xs text-slate-600">
                  Connectez un compte Google en haut de cette page pour partager l’espace avec votre secrétariat et vos enseignants.
                </p>
              ) : !isDirection ? (
                <p className="text-xs text-slate-600">
                  La gestion des accès et invitations d’équipe est réservée au rôle Direction.
                </p>
              ) : (
                <>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const list = await inviteMember(inviteEmail.trim(), inviteRole);
                        setMembers(list);
                        setInviteEmail('');
                        notify('Membre invité / mis à jour.', 'success');
                      } catch (err) {
                        notify(err instanceof Error ? err.message : 'Invitation impossible.', 'error');
                      }
                    }}
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                  >
                    <input
                      type="email"
                      required
                      aria-label="Adresse e-mail du collaborateur"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="collaborateur@exemple.com"
                      className="min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    />
                    <select
                      aria-label="Rôle attribué"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as TeamRole)}
                      className="min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="secretariat">Secrétariat</option>
                      <option value="enseignant">Enseignant</option>
                      <option value="direction">Direction</option>
                    </select>
                    <button
                      type="submit"
                      className="min-h-[44px] sm:min-h-[42px] px-4 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-xs font-semibold text-white"
                    >
                      Inviter / Mettre à jour
                    </button>
                  </form>

                  <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200 bg-white px-3.5">
                    {members.map((m) => (
                      <div
                        key={m.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-[#172B46]">
                            {m.email}
                            {m.isOwner ? ' (Propriétaire)' : ''}
                          </div>
                          <div className="text-slate-500">
                            {ROLE_LABELS[m.role]} · {m.status}
                          </div>
                        </div>
                        {!m.isOwner && (
                          <div className="flex items-center gap-2">
                            <select
                              aria-label={`Rôle de ${m.email}`}
                              value={m.role}
                              onChange={async (e) => {
                                const list = await updateMember(m.id, { role: e.target.value as TeamRole });
                                setMembers(list);
                              }}
                              className="min-h-[44px] sm:min-h-[40px] rounded-xl border border-slate-200 bg-white px-2.5"
                            >
                              <option value="direction">Direction</option>
                              <option value="secretariat">Secrétariat</option>
                              <option value="enseignant">Enseignant</option>
                            </select>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await confirmDialog({
                                  title: 'Retirer ce collaborateur',
                                  message: `Retirer ${m.email} de l’espace partagé ?`,
                                  confirmLabel: 'Retirer',
                                  tone: 'danger',
                                });
                                if (!ok) return;
                                const list = await removeMember(m.id);
                                setMembers(list);
                              }}
                              className="min-h-[44px] sm:min-h-[40px] px-3 rounded-xl border border-slate-200 text-[#DC2626] hover:bg-red-50"
                            >
                              Retirer
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* 2. General Center Info */}
        <div>
          <button
            type="button"
            onClick={() => toggleSection('center')}
            className="w-full min-h-[68px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F4F0]/60 transition-colors"
            aria-expanded={openSection === 'center'}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-[#E9E5F2] text-[#172B46] inline-flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#172B46]">Identité du centre &amp; Reçus</div>
                <div className="text-xs text-slate-500 truncate mt-0.5">
                  {settings.school.name} · {settings.school.location}
                </div>
              </div>
            </div>
            {openSection === 'center' ? (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>

          {openSection === 'center' && (
            <form
              onSubmit={handleSaveGeneral}
              className="px-4 sm:px-5 pb-5 pt-3 border-t border-slate-100 bg-[#F5F4F0]/40 space-y-4"
            >
              <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <BrandLogo
                  variant="full"
                  size="md"
                  schoolName={schoolName || settings.school.name}
                />
                <div className="text-xs text-slate-500 sm:text-right">
                  <div className="font-semibold text-[#172B46]">
                    {schoolLocation || settings.school.location}
                  </div>
                  {schoolPhone && <div className="font-mono mt-0.5">{schoolPhone}</div>}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Nom du centre</span>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Localisation</span>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={schoolLocation}
                    onChange={(e) => setSchoolLocation(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Téléphone</span>
                  <input
                    type="tel"
                    disabled={!canEdit}
                    value={schoolPhone}
                    onChange={(e) => setSchoolPhone(e.target.value)}
                    placeholder="+225 …"
                    className="w-full min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono disabled:bg-slate-100"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Solde initial de caisse (FCFA)</span>
                  <input
                    type="number"
                    min="0"
                    disabled={!canEdit}
                    value={initialCash}
                    onChange={(e) => setInitialCash(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono tabular-nums disabled:bg-slate-100"
                  />
                </label>
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-semibold text-slate-700">Mention pied de reçu officiel</span>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
                  />
                </label>
              </div>
              {canEdit && (
                <button
                  type="submit"
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-[#172B46] hover:bg-[#29445F] text-xs font-semibold text-white"
                >
                  Enregistrer les informations
                </button>
              )}
            </form>
          )}
        </div>

        {/* 3. Tariffs & Levels */}
        <div>
          <button
            type="button"
            onClick={() => toggleSection('tariffs')}
            className="w-full min-h-[68px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F4F0]/60 transition-colors"
            aria-expanded={openSection === 'tariffs'}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-[#DCE8F0] text-[#F28A45] inline-flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#172B46]">Tarifs mensuels &amp; Inscription</div>
                <div className="text-xs text-slate-500 truncate mt-0.5 font-mono tabular-nums">
                  Inscription {formatMoney(settings.finance.registrationFee)} · Tolérance {settings.finance.graceDays} j · {levelsDraft.filter((l) => l.active).length} niveaux
                </div>
              </div>
            </div>
            {openSection === 'tariffs' ? (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>

          {openSection === 'tariffs' && (
            <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-slate-100 bg-[#F5F4F0]/40 space-y-5">
              <p className="text-xs text-slate-500">
                Les modifications s’appliquent aux nouvelles périodes sans altérer les échéances passées.
              </p>
              <form onSubmit={handleSaveTariffs} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Inscription (FCFA)</span>
                    <input
                      type="number"
                      min="0"
                      disabled={!canEdit}
                      value={regFee}
                      onChange={(e) => setRegFee(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono tabular-nums disabled:bg-slate-100"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Tolérance (jours)</span>
                    <input
                      type="number"
                      min="0"
                      disabled={!canEdit}
                      value={graceDays}
                      onChange={(e) => setGraceDays(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono tabular-nums disabled:bg-slate-100"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Date d’effet</span>
                    <input
                      type="date"
                      disabled={!canEdit}
                      value={tariffEffectiveDate}
                      onChange={(e) => setTariffEffectiveDate(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums disabled:bg-slate-100"
                    />
                  </label>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>Tarifs mensuels par niveau</span>
                    <span className="text-[11px] font-normal text-slate-500">Montant en FCFA / mois</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {levelsDraft.map((lvl, idx) => (
                      <div
                        key={lvl.name}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
                          lvl.active
                            ? 'border-slate-200 bg-white'
                            : 'border-slate-200/60 bg-slate-100/70 opacity-75'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 font-bold text-[#172B46] cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={lvl.active}
                            onChange={(e) =>
                              setLevelsDraft((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, active: e.target.checked } : item
                                )
                              )
                            }
                            className="w-4 h-4 accent-[#172B46]"
                          />
                          <span className="truncate">{lvl.name}</span>
                        </label>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min="0"
                            step="100"
                            disabled={!canEdit}
                            value={lvl.monthlyFee}
                            onChange={(e) =>
                              setLevelsDraft((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, monthlyFee: Number(e.target.value) } : item
                                )
                              )
                            }
                            aria-label={`Tarif mensuel ${lvl.name}`}
                            className="w-24 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-right text-sm font-mono tabular-nums disabled:bg-slate-100"
                          />
                          <span className="text-[11px] font-medium text-slate-400">FCFA</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {canEdit && (
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#172B46] hover:bg-[#29445F] text-xs font-semibold text-white"
                    >
                      Enregistrer les tarifs
                    </button>
                  </div>
                )}
              </form>

              {canEdit && (
                <form
                  onSubmit={handleAddLevel}
                  className="pt-4 border-t border-slate-200/70 space-y-2.5"
                >
                  <div className="text-xs font-semibold text-slate-700">
                    Ajouter un niveau personnalisé
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      aria-label="Nom du nouveau niveau"
                      placeholder="Nom du niveau (ex. 3e)"
                      value={newLvlName}
                      onChange={(e) => setNewLvlName(e.target.value)}
                      className="min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    />
                    <input
                      type="number"
                      min="0"
                      step="100"
                      aria-label="Tarif mensuel du nouveau niveau"
                      placeholder="Tarif mensuel (FCFA)"
                      value={newLvlFee}
                      onChange={(e) => setNewLvlFee(e.target.value)}
                      className="min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono tabular-nums"
                    />
                    <button
                      type="submit"
                      className="min-h-[44px] sm:min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B46]"
                    >
                      ＋ Ajouter niveau
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        {/* 4. Backups, Security & Offline PWA */}
        <div>
          <button
            type="button"
            onClick={() => toggleSection('backup')}
            className="w-full min-h-[68px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F4F0]/60 transition-colors"
            aria-expanded={openSection === 'backup'}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-[#DCE8F0] text-[#27856F] inline-flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#172B46]">Sauvegardes &amp; Mode hors ligne</div>
                <div className="text-xs text-slate-500 truncate mt-0.5">
                  {settings.finance.lastBackupExportAt
                    ? `Dernier export : ${formatDateTime(settings.finance.lastBackupExportAt)}`
                    : 'Export JSON · Protection SHA-256 active'}
                </div>
              </div>
            </div>
            {openSection === 'backup' ? (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>

          {openSection === 'backup' && (
            <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-slate-100 bg-[#F5F4F0]/40 space-y-3">
              <p className="text-xs text-slate-600">
                Fuseau : Africa/Abidjan (UTC+0) · Langue : fr-CI · Devise : FCFA (XOF) · Empreinte SHA-256 et verrouillage inter-onglets actifs.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleExportBackup()}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#172B46] hover:bg-[#29445F] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  <span>Exporter JSON</span>
                </button>
                {canEdit && (
                  <>
                    <button
                      type="button"
                      onClick={() => restoreInputRef.current?.click()}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#172B46] inline-flex items-center gap-1.5 hover:bg-slate-50"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Restaurer un fichier JSON</span>
                    </button>
                    <input
                      ref={restoreInputRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={handleRestoreFile}
                      hidden
                    />
                  </>
                )}
                {canInstallPwa && (
                  <button
                    type="button"
                    onClick={() => void promptPwaInstall()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Installer l’application</span>
                  </button>
                )}
              </div>
              {isIosSafari && (
                <p className="text-xs text-slate-500">
                  Sur iPhone/iPad : touchez Partager puis « Sur l’écran d’accueil ».
                </p>
              )}
            </div>
          )}
        </div>

        {/* 5. Audit Log (Direction) */}
        {cloud.signedIn && cloud.role === 'direction' && (
          <div>
            <button
              type="button"
              onClick={() => toggleSection('audit')}
              className="w-full min-h-[68px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F4F0]/60 transition-colors"
              aria-expanded={openSection === 'audit'}
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-[#E9E5F2] text-[#29445F] inline-flex items-center justify-center shrink-0">
                  <History className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#172B46]">Journal d’audit</div>
                  <div className="text-xs text-slate-500 truncate mt-0.5">
                    {auditLogs.length} action(s) récente(s) enregistrée(s)
                  </div>
                </div>
              </div>
              {openSection === 'audit' ? (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>

            {openSection === 'audit' && (
              <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-slate-100 bg-[#F5F4F0]/40 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">
                    Traçabilité des encaissements, appels et modifications
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadTeamAndAudit()}
                    className="min-h-[44px] sm:min-h-[40px] px-3 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172B46]"
                  >
                    {loadingAudit ? 'Chargement…' : 'Actualiser'}
                  </button>
                </div>
                {auditLogs.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500">
                    Aucune entrée d’audit enregistrée.
                  </p>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
                    {auditLogs.map((log) => (
                      <div key={log.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#172B46] truncate">{log.summary}</div>
                          <div className="text-slate-500 truncate">
                            <span className="font-mono tabular-nums">{formatDateTime(log.createdAt)}</span> ·{' '}
                            {log.actorEmail} ({log.actorRole})
                          </div>
                        </div>
                        <span className="text-[11px] text-slate-400 font-mono shrink-0">{log.domain}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dedicated Sign-Out Footer Action */}
      {cloud.signedIn && (
        <button
          type="button"
          onClick={() =>
            void signOutAccount().then(() => notify('Déconnecté de l’espace partagé.', 'info'))
          }
          className="w-full min-h-[48px] rounded-2xl border border-red-200 bg-white hover:bg-red-50 text-sm font-semibold text-[#DC2626] inline-flex items-center justify-center gap-2 transition-colors shadow-2xs"
        >
          <LogOut className="w-4 h-4" />
          <span>Se déconnecter</span>
        </button>
      )}

      {/* Backup Preview Dialog */}
      <dialog
        ref={previewDialogRef}
        aria-labelledby="backup-preview-title"
        onCancel={(e) => {
          e.preventDefault();
          setBackupPreview(null);
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
      >
        {backupPreview && (
          <div className="p-5 space-y-4">
            <h3 id="backup-preview-title" className="text-base font-bold text-[#172B46]">
              Aperçu de la sauvegarde avant restauration
            </h3>
            <div className="text-xs text-slate-600 space-y-1 rounded-xl border border-slate-200 bg-[#F5F4F0]/70 p-3">
              <div>Application : <strong>{backupPreview.summary.application}</strong> (v{backupPreview.summary.version})</div>
              <div>
                Date d’export :{' '}
                <strong>
                  {backupPreview.summary.exportedAt
                    ? formatDateTime(backupPreview.summary.exportedAt)
                    : 'Non datée'}
                </strong>
              </div>
              <div>Paramètres inclus : <strong>{backupPreview.summary.hasSettings ? 'Oui' : 'Non'}</strong></div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl border border-slate-200 p-2">
                <div className="text-slate-500">Élèves</div>
                <strong className="text-sm text-[#172B46] font-mono">
                  {backupPreview.summary.counts.students} ({backupPreview.summary.counts.activeStudents} act.)
                </strong>
              </div>
              <div className="rounded-xl border border-slate-200 p-2">
                <div className="text-slate-500">Séances</div>
                <strong className="text-sm text-[#172B46] font-mono">
                  {backupPreview.summary.counts.attendance}
                </strong>
              </div>
              <div className="rounded-xl border border-slate-200 p-2">
                <div className="text-slate-500">Encaissements</div>
                <strong className="text-sm text-[#172B46] font-mono">
                  {backupPreview.summary.counts.payments}
                </strong>
              </div>
              <div className="rounded-xl border border-slate-200 p-2">
                <div className="text-slate-500">Échéances</div>
                <strong className="text-sm text-[#172B46] font-mono">
                  {backupPreview.summary.counts.charges}
                </strong>
              </div>
              <div className="rounded-xl border border-slate-200 p-2">
                <div className="text-slate-500">Dép. / Rec.</div>
                <strong className="text-sm text-[#172B46] font-mono">
                  {backupPreview.summary.counts.expenses} / {backupPreview.summary.counts.inflows}
                </strong>
              </div>
              <div className="rounded-xl border border-slate-200 p-2">
                <div className="text-slate-500">Prospects</div>
                <strong className="text-sm text-[#172B46] font-mono">
                  {backupPreview.summary.counts.prospects}
                </strong>
              </div>
            </div>

            {backupPreview.summary.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-1 text-xs text-amber-900">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-[#D97706]" />
                  <span>Points d’attention détectés</span>
                </div>
                {backupPreview.summary.warnings.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBackupPreview(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRestore()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-red-700 text-xs font-semibold text-white"
              >
                Restaurer cette sauvegarde
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
