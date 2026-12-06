import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, CalendarOff, Edit2, History, Layers, Trash2, Users, X } from 'lucide-react';
import { formatDate, formatDateTime, todayDate } from '../core/abidjan-time.ts';
import {
  WEEKDAYS,
  addScheduleException,
  formatGroupDays,
  removeScheduleException,
  upsertGroup,
} from '../core/settings-store.ts';
import {
  LEVELS,
  checkGroupAssignmentCompatibility,
  getStudentMatricule,
  matchesGroup,
  setStudentGroup,
} from '../core/students-store.ts';
import type { GroupConfig, ScheduleExceptionType, Student } from '../core/types.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

const EXCEPTION_TYPE_LABELS: Record<ScheduleExceptionType, string> = {
  closure: 'Fermeture / Jour férié',
  cancelled: 'Séance annulée',
  extra: 'Séance exceptionnelle',
  rescheduled: 'Séance reportée',
};

const GROUP_BADGE_TINTS = [
  'bg-[#DCE8F0] text-[#172B46]',
  'bg-[#E9E5F2] text-[#29445F]',
  'bg-emerald-50 text-[#27856F]',
];

export function GroupsView() {
  const {
    students,
    settings,
    cloud,
    canWriteDomain,
    syncDomain,
    setView,
    setAttendanceJump,
    confirmDialog,
    notify,
  } = useWorkspace();

  const canModifySettings = canWriteDomain('settings');
  const canTransferStudents = canWriteDomain('students');

  const [sectionTab, setSectionTab] = useState<'groups' | 'exceptions'>('groups');
  const [editingGroup, setEditingGroup] = useState<GroupConfig | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [name, setName] = useState('');
  const [hours, setHours] = useState('');
  const [room, setRoom] = useState('Salle 1');
  const [capacity, setCapacity] = useState('20');
  const [allowedLevels, setAllowedLevels] = useState<string[]>([]);
  const [days, setDays] = useState<number[]>([1, 3, 5]);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [historyGroup, setHistoryGroup] = useState<GroupConfig | null>(null);

  // Quick transfer override dialog
  const [pendingTransfer, setPendingTransfer] = useState<{
    student: Student;
    newGroup: string;
    warningMessage: string;
  } | null>(null);
  const [transferOverrideReason, setTransferOverrideReason] = useState('');
  const transferDialogRef = useRef<HTMLDialogElement>(null);

  // Schedule exception form
  const [exDate, setExDate] = useState(todayDate());
  const [exEndDate, setExEndDate] = useState('');
  const [exGroup, setExGroup] = useState(settings.groups[0]?.name || 'G1');
  const [exType, setExType] = useState<ScheduleExceptionType>('cancelled');
  const [exHours, setExHours] = useState('');
  const [exReason, setExReason] = useState('');
  const [savingEx, setSavingEx] = useState(false);

  useEffect(() => {
    const dlg = transferDialogRef.current;
    if (!dlg) return;
    if (pendingTransfer && !dlg.open) dlg.showModal();
    else if (!pendingTransfer && dlg.open) dlg.close();
  }, [pendingTransfer]);

  const activeStudents = useMemo(() => students.filter((s) => !s.archived), [students]);

  const availableLevels = useMemo(
    () => (settings.levels.length ? settings.levels.map((l) => l.name) : [...LEVELS]),
    [settings.levels]
  );

  const openCreate = () => {
    setEditingGroup(null);
    setName('');
    setHours('16 h–18 h');
    setRoom('Salle 1');
    setCapacity('20');
    setAllowedLevels([]);
    setDays([1, 3, 5]);
    setActive(true);
    setDrawerOpen(true);
  };

  useEffect(() => {
    const handler = () => openCreate();
    window.addEventListener('cap-savoir:new-group', handler);
    return () => window.removeEventListener('cap-savoir:new-group', handler);
  }, []);

  useEffect(() => {
    if (!drawerOpen && !historyGroup) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (historyGroup) setHistoryGroup(null);
        else if (drawerOpen) setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen, historyGroup]);

  const openEdit = (g: GroupConfig) => {
    setEditingGroup(g);
    setName(g.name);
    setHours(g.hours);
    setRoom(g.room || 'Salle 1');
    setCapacity(String(g.capacity || 20));
    setAllowedLevels(Array.isArray(g.allowedLevels) ? g.allowedLevels : []);
    setDays(g.days);
    setActive(g.active !== false);
    setDrawerOpen(true);
  };

  const toggleDay = (dayVal: number) => {
    setDays((prev) =>
      prev.includes(dayVal) ? prev.filter((d) => d !== dayVal) : [...prev, dayVal]
    );
  };

  const toggleAllowedLevel = (lvl: string) => {
    setAllowedLevels((prev) =>
      prev.includes(lvl) ? prev.filter((l) => l !== lvl) : [...prev, lvl]
    );
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await upsertGroup(
        {
          name,
          hours,
          days,
          room,
          capacity: Number(capacity || 20),
          allowedLevels,
          active,
        },
        editingGroup?.id || null,
        canModifySettings,
        () => syncDomain('settings'),
        cloud.userEmail || undefined
      );
      notify(editingGroup ? `Groupe ${name} mis à jour.` : `Groupe ${name} créé.`, 'success');
      setDrawerOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sauvegarde impossible.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTransfer = async (stu: Student, newGroup: string) => {
    if (stu.group === newGroup) return;
    const compat = checkGroupAssignmentCompatibility(newGroup, stu.level, students, stu.id);
    if (compat.warningMessage) {
      setTransferOverrideReason('');
      setPendingTransfer({
        student: stu,
        newGroup,
        warningMessage: compat.warningMessage,
      });
      return;
    }
    try {
      const updated = await setStudentGroup(
        stu.id,
        newGroup,
        cloud.userEmail || undefined,
        () => syncDomain('students')
      );
      if (updated) {
        notify(`${updated.name} transféré(e) vers ${newGroup}.`, 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Transfert impossible.', 'error');
    }
  };

  const handleConfirmOverrideTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTransfer) return;
    if (!transferOverrideReason.trim()) {
      notify('Précisez un motif de dérogation.', 'error');
      return;
    }
    try {
      const updated = await setStudentGroup(
        pendingTransfer.student.id,
        pendingTransfer.newGroup,
        cloud.userEmail || undefined,
        () => syncDomain('students'),
        transferOverrideReason.trim()
      );
      if (updated) {
        notify(`${updated.name} transféré(e) vers ${pendingTransfer.newGroup} (dérogation tracée).`, 'success');
      }
      setPendingTransfer(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Transfert impossible.', 'error');
    }
  };

  const handleAddException = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEx(true);
    try {
      await addScheduleException(
        {
          date: exDate,
          endDate: exEndDate || undefined,
          group: exGroup,
          type: exType,
          hours: exHours || undefined,
          reason: exReason,
        },
        cloud.userEmail || undefined,
        canModifySettings,
        () => syncDomain('settings')
      );
      setExReason('');
      setExHours('');
      setExEndDate('');
      notify('Exception de planning enregistrée.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action impossible.', 'error');
    } finally {
      setSavingEx(false);
    }
  };

  const handleDeleteException = async (id: string) => {
    const ok = await confirmDialog({
      title: 'Supprimer cette exception',
      message: 'Retirer cette exception du planning des séances ?',
      confirmLabel: 'Supprimer',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await removeScheduleException(id, canModifySettings, () => syncDomain('settings'));
      notify('Exception retirée.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Suppression impossible.', 'error');
    }
  };

  const sortedExceptions = useMemo(
    () =>
      [...(settings.scheduleExceptions || [])].sort((a, b) => b.date.localeCompare(a.date)),
    [settings.scheduleExceptions]
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="hidden lg:flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          Capacités, salles, niveaux cibles, transferts tracés et exceptions de planning
        </p>
      </div>

      {/* Segmented View Toggle: Groupes | Exceptions planning */}
      <div
        role="tablist"
        aria-label="Affichage groupes et planning"
        className="grid grid-cols-2 sm:inline-flex gap-1 p-1 rounded-2xl bg-white border border-slate-200/80 shadow-2xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'groups'}
          onClick={() => setSectionTab('groups')}
          className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
            sectionTab === 'groups'
              ? 'bg-[#F28A45] text-white'
              : 'text-slate-600 hover:text-[#172B46]'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Groupes ({settings.groups.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'exceptions'}
          onClick={() => setSectionTab('exceptions')}
          className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
            sectionTab === 'exceptions'
              ? 'bg-[#F28A45] text-white'
              : 'text-slate-600 hover:text-[#172B46]'
          }`}
        >
          <CalendarOff className="w-4 h-4" />
          <span>Exceptions planning ({sortedExceptions.length})</span>
        </button>
      </div>

      {/* Groups Cards */}
      {sectionTab === 'groups' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
          {settings.groups.map((group, idx) => {
            const members = activeStudents
              .filter((s) => matchesGroup(s.group, group.name))
              .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
            const cap = Math.max(1, Number(group.capacity || 20));
            const pct = Math.min(100, Math.round((members.length / cap) * 100));
            const overCapacity = members.length >= cap;
            const allowed = Array.isArray(group.allowedLevels) ? group.allowedLevels : [];
            const badgeTint = GROUP_BADGE_TINTS[idx % GROUP_BADGE_TINTS.length];

            return (
              <section
                key={group.id}
                className="rounded-2xl border border-slate-200/80 bg-white flex flex-col overflow-hidden shadow-2xs"
              >
                <div className="p-5 border-b border-slate-100 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0 ${badgeTint}`}>
                        <Users className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-[#172B46] truncate">
                          {group.name}
                          {group.active === false ? ' (inactif)' : ''}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                          {formatGroupDays(group.days)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAttendanceJump({ group: group.name, date: todayDate() });
                          setView('attendance');
                        }}
                        title="Prendre l'appel"
                        aria-label={`Prendre l'appel pour ${group.name}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-[#172B46] hover:bg-[#F5F4F0]"
                      >
                        <CalendarCheck className="w-4 h-4" />
                      </button>
                      {Array.isArray(group.history) && group.history.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setHistoryGroup(group)}
                          title="Historique du groupe"
                          aria-label={`Historique du groupe ${group.name}`}
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-[#F5F4F0]"
                        >
                          <History className="w-4 h-4" />
                        </button>
                      )}
                      {canModifySettings && (
                        <button
                          type="button"
                          onClick={() => openEdit(group)}
                          title="Modifier"
                          aria-label={`Modifier le groupe ${group.name}`}
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-[#F5F4F0]"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Room, Hours & Capacity Bar */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-slate-600 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {group.hours} · {group.room || 'Salle 1'}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          overCapacity ? 'text-[#D97706]' : 'text-[#27856F]'
                        }`}
                      >
                        {members.length}/{cap} élèves
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#F5F4F0] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          overCapacity ? 'bg-[#D97706]' : 'bg-[#27856F]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {allowed.length === 0 || allowed.length >= availableLevels.length ? (
                      <span className="font-medium text-slate-500">Tous niveaux autorisés</span>
                    ) : (
                      <span>
                        <span className="font-semibold text-[#172B46]">Niveaux : </span>
                        {allowed.join(' · ')}
                      </span>
                    )}
                  </p>
                </div>

                <div className="divide-y divide-slate-100 flex-1 max-h-[340px] overflow-y-auto">
                  {members.length === 0 ? (
                    <div className="px-4 py-4 flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400">0 élève affecté</span>
                      <button
                        type="button"
                        onClick={() => setView('students')}
                        className="min-h-[36px] px-2.5 rounded-lg font-semibold text-[#172B46] hover:text-[#F28A45] hover:bg-[#F5F4F0]"
                      >
                        Inscrire / affecter →
                      </button>
                    </div>
                  ) : (
                    members.map((stu) => (
                      <div
                        key={stu.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#172B46] truncate">{stu.name}</div>
                          <div className="text-slate-500">
                            {stu.level} · <span className="font-mono">{getStudentMatricule(stu)}</span>
                          </div>
                        </div>
                        {canTransferStudents && (
                          <select
                            aria-label={`Changer le groupe de ${stu.name}`}
                            value={stu.group}
                            onChange={(e) => void handleTransfer(stu, e.target.value)}
                            className="min-h-[40px] rounded-xl border border-slate-200 bg-[#F5F4F0] px-2.5 text-xs font-semibold text-[#172B46]"
                          >
                            {settings.groups.map((gOpt) => (
                              <option key={gOpt.id} value={gOpt.name}>
                                {gOpt.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Exceptions de planning */}
      {sectionTab === 'exceptions' && (
        <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2.5">
            <CalendarOff className="w-4 h-4 text-[#F28A45]" />
            <div>
              <h3 className="text-base font-bold text-[#172B46]">Exceptions de planning &amp; jours fériés</h3>
              <p className="text-xs text-slate-500">
                Annulations, reports, séances supplémentaires ou fermetures exceptionnelles
              </p>
            </div>
          </div>

          {canModifySettings && (
            <form
              onSubmit={handleAddException}
              className="p-5 border-b border-slate-100 bg-[#F5F4F0]/60 grid grid-cols-1 md:grid-cols-6 gap-3 items-end"
            >
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Date (début)</span>
                <input
                  type="date"
                  required
                  value={exDate}
                  onChange={(e) => setExDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Date fin (opt.)</span>
                <input
                  type="date"
                  value={exEndDate}
                  onChange={(e) => setExEndDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Groupe</span>
                <select
                  value={exGroup}
                  onChange={(e) => setExGroup(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                >
                  <option value="ALL">Tous les groupes</option>
                  {settings.groups.map((g) => (
                    <option key={g.id} value={g.name}>{g.name}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Type</span>
                <select
                  value={exType}
                  onChange={(e) => setExType(e.target.value as ScheduleExceptionType)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                >
                  {Object.entries(EXCEPTION_TYPE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Motif / Horaire</span>
                <input
                  type="text"
                  required
                  value={exReason}
                  onChange={(e) => setExReason(e.target.value)}
                  placeholder="Ex. Jour férié, rattrapage…"
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                />
              </label>
              <button
                type="submit"
                disabled={savingEx}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#172B46] text-xs font-semibold text-white hover:bg-[#29445F] disabled:opacity-50"
              >
                {savingEx ? 'Ajout…' : 'Ajouter'}
              </button>
            </form>
          )}

          {sortedExceptions.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">Aucune exception enregistrée.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {sortedExceptions.map((ex) => (
                <div key={ex.id} className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-[#172B46]">
                      {EXCEPTION_TYPE_LABELS[ex.type]} · {ex.group === 'ALL' ? 'Tous groupes' : ex.group} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatDate(ex.date)}{ex.endDate ? ` → ${formatDate(ex.endDate)}` : ''}
                      </span>
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {ex.reason}
                      {ex.hours ? ` (${ex.hours})` : ''}
                      {ex.createdByEmail ? ` · par ${ex.createdByEmail}` : ''}
                    </div>
                  </div>
                  {canModifySettings && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteException(ex.id)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:text-[#DC2626] hover:bg-red-50 shrink-0"
                      title="Supprimer"
                      aria-label="Supprimer cette exception"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Transfer Override Dialog */}
      <dialog
        ref={transferDialogRef}
        onCancel={(e) => {
          e.preventDefault();
          setPendingTransfer(null);
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
      >
        <form onSubmit={handleConfirmOverrideTransfer} className="p-5 space-y-4">
          <h3 className="text-base font-bold text-[#172B46]">
            Confirmer une dérogation de groupe
          </h3>
          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
            {pendingTransfer?.warningMessage}
          </p>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700">
              Motif de dérogation pour transférer {pendingTransfer?.student.name} vers {pendingTransfer?.newGroup}
            </span>
            <input
              type="text"
              required
              value={transferOverrideReason}
              onChange={(e) => setTransferOverrideReason(e.target.value)}
              placeholder="Ex. Niveau renforcé / demande parent…"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingTransfer(null)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F28A45] text-xs font-semibold text-white"
            >
              Confirmer le transfert
            </button>
          </div>
        </form>
      </dialog>

      {/* Group History Modal */}
      {historyGroup && (
        <div
          className="fixed inset-0 z-50 bg-[#172B46]/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setHistoryGroup(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="group-history-title"
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 space-y-4 max-h-[80vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 id="group-history-title" className="text-base font-bold text-[#172B46]">
                Historique · {historyGroup.name}
              </h4>
              <button
                type="button"
                onClick={() => setHistoryGroup(null)}
                aria-label="Fermer l’historique"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-[#F5F4F0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              {[...(historyGroup.history || [])].reverse().map((h, i) => (
                <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-1">
                  <div className="font-semibold text-[#172B46]">{h.summary}</div>
                  <div className="text-slate-500 font-mono">
                    {formatDateTime(h.changedAt)}
                    {h.actorEmail ? ` · ${h.actorEmail}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Group Create/Edit Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#172B46]/50 backdrop-blur-xs flex justify-end"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="group-drawer-title"
            className="w-full max-w-md bg-white h-full overflow-y-auto p-6 border-l border-slate-200 rounded-l-none sm:rounded-l-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
              <h3 id="group-drawer-title" className="text-lg font-bold text-[#172B46]">
                {editingGroup ? `Modifier ${editingGroup.name}` : 'Créer un groupe'}
              </h3>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fermer le formulaire groupe"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-[#F5F4F0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGroup} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Nom du groupe</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex. G4"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-[#F28A45] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Horaires</span>
                  <input
                    type="text"
                    required
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    placeholder="Ex. 16 h–18 h"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-[#F28A45] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Salle</span>
                  <input
                    type="text"
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    placeholder="Ex. Salle 1"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-[#F28A45] focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Capacité maximale (places)</span>
                <input
                  type="number"
                  min="1"
                  required
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </label>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700 block">Jours de cours</span>
                <div className="grid grid-cols-4 gap-2">
                  {WEEKDAYS.map((w) => {
                    const selected = days.includes(w.day);
                    return (
                      <button
                        key={w.day}
                        type="button"
                        onClick={() => toggleDay(w.day)}
                        className={`min-h-[42px] rounded-xl border text-xs font-semibold transition-colors ${
                          selected
                            ? 'border-[#172B46] bg-[#172B46] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F4F0]'
                        }`}
                      >
                        {w.short}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700 block">
                  Niveaux autorisés (laisser vide = tous niveaux)
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {availableLevels.map((lvl) => {
                    const checked = allowedLevels.includes(lvl);
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => toggleAllowedLevel(lvl)}
                        className={`min-h-[42px] rounded-xl border text-xs font-semibold transition-colors ${
                          checked
                            ? 'border-[#27856F] bg-[#27856F] text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F5F4F0]'
                        }`}
                      >
                        {lvl}
                      </button>
                    );
                  })}
                </div>
              </div>

              {editingGroup && (
                <label className="flex items-center gap-2 text-xs text-slate-700 pt-2">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="w-4 h-4 accent-[#F28A45]"
                  />
                  <span>Groupe actif dans les formulaires</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-4 pb-safe border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#F28A45] text-sm font-semibold text-white"
                >
                  {saving ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}
