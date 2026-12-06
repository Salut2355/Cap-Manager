import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, History, MessageCircle, X } from 'lucide-react';
import { addCalendarDays, formatDate, formatDateTime, todayDate } from '../core/abidjan-time.ts';
import {
  ATTENDANCE_STATUS_META,
  buildAbsenceWhatsAppUrl,
  getGroupRoster,
  getSessionByDateAndGroup,
  saveAttendanceSession,
} from '../core/attendance-store.ts';
import { findGroup, getExceptionForGroupOnDate, isScheduledGroupDay } from '../core/settings-store.ts';
import type { AttendanceEntry, AttendanceSession, AttendanceStatus, SessionStatus } from '../core/types.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

const STATUS_BUTTONS: Array<{
  id: AttendanceStatus;
  symbol: string;
  shortLabel: string;
  activeClass: string;
}> = [
  { id: 'present', symbol: '✓', shortLabel: 'Présent', activeClass: 'bg-[#27856F] text-white' },
  { id: 'late', symbol: '◷', shortLabel: 'Retard', activeClass: 'bg-[#D97706] text-white' },
  { id: 'absent_justified', symbol: 'ⓘ', shortLabel: 'Justifiée', activeClass: 'bg-[#29445F] text-white' },
  { id: 'absent_unjustified', symbol: '✕', shortLabel: 'Absent', activeClass: 'bg-[#DC2626] text-white' },
];

export function AttendanceView() {
  const {
    students,
    attendance,
    settings,
    cloud,
    attendanceJump,
    setAttendanceJump,
    setView,
    syncDomain,
    notify,
  } = useWorkspace();

  const [date, setDate] = useState(todayDate());
  const [group, setGroup] = useState(settings.groups.find((g) => g.active)?.name || 'G1');
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>('completed');
  const [draftEntries, setDraftEntries] = useState<Record<string, { status: AttendanceStatus; reason: string }>>({});
  const [revisionNote, setRevisionNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [inspectSession, setInspectSession] = useState<AttendanceSession | null>(null);

  useEffect(() => {
    if (attendanceJump) {
      setDate(attendanceJump.date);
      setGroup(attendanceJump.group);
      setAttendanceJump(null);
    }
  }, [attendanceJump, setAttendanceJump]);

  useEffect(() => {
    if (!inspectSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectSession(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectSession]);

  const roster = useMemo(
    () => getGroupRoster(group, false).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [group, students]
  );

  const existingSession = useMemo(
    () => getSessionByDateAndGroup(date, group),
    [date, group, attendance]
  );

  useEffect(() => {
    if (existingSession) {
      setSessionStatus(existingSession.sessionStatus || 'completed');
      const map: Record<string, { status: AttendanceStatus; reason: string }> = {};
      for (const s of roster) {
        const prev = existingSession.entries?.find((e) => e.studentId === s.id);
        map[s.id] = {
          status: prev?.status || 'present',
          reason: prev?.reason || '',
        };
      }
      setDraftEntries(map);
    } else {
      setSessionStatus('completed');
      const map: Record<string, { status: AttendanceStatus; reason: string }> = {};
      for (const s of roster) {
        map[s.id] = { status: 'present', reason: '' };
      }
      setDraftEntries(map);
    }
  }, [existingSession, roster]);

  const today = todayDate();
  const isFutureDate = date > today;
  const futureCompletedBlocked = isFutureDate && sessionStatus !== 'cancelled';
  const isScheduled = isScheduledGroupDay(group, date);
  const activeException = getExceptionForGroupOnDate(group, date, settings.scheduleExceptions || []);
  const groupInfo = findGroup(group);

  const liveStats = useMemo(() => {
    let present = 0;
    let late = 0;
    let justified = 0;
    let absent = 0;
    for (const s of roster) {
      const st = draftEntries[s.id]?.status || 'present';
      if (st === 'present') present++;
      else if (st === 'late') late++;
      else if (st === 'absent_justified') justified++;
      else absent++;
    }
    const total = roster.length;
    const pct = total > 0 ? Math.round(((present + late) / total) * 100) : 0;
    return { present, late, justified, absent, total, pct };
  }, [roster, draftEntries]);

  const isDirty = useMemo(() => {
    if (!existingSession) {
      return (
        sessionStatus !== 'completed' ||
        roster.some((s) => {
          const cur = draftEntries[s.id];
          return cur && (cur.status !== 'present' || cur.reason.trim() !== '');
        })
      );
    }
    if ((existingSession.sessionStatus || 'completed') !== sessionStatus) return true;
    return roster.some((s) => {
      const prev = existingSession.entries?.find((e) => e.studentId === s.id);
      const cur = draftEntries[s.id];
      return (
        (cur?.status || 'present') !== (prev?.status || 'present') ||
        (cur?.reason || '').trim() !== (prev?.reason || '').trim()
      );
    });
  }, [existingSession, sessionStatus, roster, draftEntries]);

  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - liveStats.pct / 100);

  const handleMarkAllPresent = () => {
    const next: Record<string, { status: AttendanceStatus; reason: string }> = {};
    for (const s of roster) {
      next[s.id] = { status: 'present', reason: '' };
    }
    setDraftEntries(next);
    setSessionStatus('completed');
    notify('Tous les élèves du groupe ont été marqués présents.', 'info');
  };

  const updateEntry = (studentId: string, patch: Partial<{ status: AttendanceStatus; reason: string }>) => {
    setDraftEntries((prev) => ({
      ...prev,
      [studentId]: {
        status: prev[studentId]?.status || 'present',
        reason: prev[studentId]?.reason || '',
        ...patch,
      },
    }));
  };

  const handleSave = async () => {
    if (futureCompletedBlocked) {
      notify('Impossible de valider comme tenue une séance à une date future.', 'error');
      return;
    }
    setSaving(true);
    try {
      const entries: AttendanceEntry[] = roster.map((s) => ({
        studentId: s.id,
        studentName: s.name,
        status: draftEntries[s.id]?.status || 'present',
        reason: draftEntries[s.id]?.reason?.trim() || '',
      }));

      await saveAttendanceSession(
        {
          date,
          group,
          sessionStatus,
          entries,
          note: revisionNote,
        },
        cloud.userEmail || undefined,
        () => syncDomain('attendance')
      );
      setRevisionNote('');
      notify(`Appel du ${formatDate(date)} (${group}) enregistré.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Enregistrement impossible.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const historySessions = useMemo(
    () =>
      [...attendance]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 20),
    [attendance]
  );

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-extrabold text-[#172B46]">Présences &amp; Feuille d’appel</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Appel en un geste, alerte WhatsApp parent et historique révisé
        </p>
      </div>

      {/* Mobile-First Date Stepper + Group Chip Selector */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-2 bg-[#F5F4F0] rounded-xl p-1 border border-slate-200/80">
            <button
              type="button"
              onClick={() => setDate(addCalendarDays(date, -1))}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg bg-white text-[#172B46] hover:bg-slate-50 shadow-2xs"
              aria-label="Jour précédent"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 px-2">
              <span className="text-xs font-bold text-[#172B46] whitespace-nowrap">
                {date === today ? "Aujourd'hui ·" : ''}
              </span>
              <input
                type="date"
                aria-label="Date de séance"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="min-h-[40px] bg-transparent text-xs sm:text-sm font-mono font-semibold text-[#172B46] tabular-nums focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setDate(addCalendarDays(date, 1))}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg bg-white text-[#172B46] hover:bg-slate-50 shadow-2xs"
              aria-label="Jour suivant"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Statut de la séance"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F5F4F0] border border-slate-200/80 sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sessionStatus === 'completed'}
              onClick={() => setSessionStatus('completed')}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                sessionStatus === 'completed'
                  ? 'bg-white text-[#172B46] shadow-2xs'
                  : 'text-slate-600 hover:text-[#172B46]'
              }`}
            >
              Séance tenue
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sessionStatus === 'cancelled'}
              onClick={() => setSessionStatus('cancelled')}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                sessionStatus === 'cancelled'
                  ? 'bg-white text-[#DC2626] shadow-2xs'
                  : 'text-slate-600 hover:text-[#172B46]'
              }`}
            >
              Séance annulée
            </button>
          </div>
        </div>

        {/* Group Chips */}
        <div className="flex overflow-x-auto no-scrollbar gap-2 pb-0.5">
          {settings.groups.map((g) => {
            const active = group === g.name;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={active}
                onClick={() => setGroup(g.name)}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors border ${
                  active
                    ? 'border-[#172B46] bg-[#172B46] text-white'
                    : 'border-slate-200 bg-[#F5F4F0] text-[#172B46] hover:bg-slate-200/70'
                }`}
              >
                {g.name} · {g.hours}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live SVG Progress Ring Summary Card */}
      {sessionStatus === 'completed' && roster.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-2xs">
          <div className="flex items-center gap-4">
            <div className="relative w-24 h-24 shrink-0">
              <svg viewBox="0 0 96 96" className="w-24 h-24 -rotate-90" aria-hidden="true">
                <circle
                  cx="48"
                  cy="48"
                  r={ringRadius}
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="8"
                />
                <circle
                  cx="48"
                  cy="48"
                  r={ringRadius}
                  fill="none"
                  stroke="#27856F"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-lg font-extrabold font-mono tabular-nums text-[#172B46]">
                  {liveStats.pct}%
                </span>
                <span className="text-[10px] font-medium text-slate-500">Présence</span>
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-sm font-bold text-[#172B46]">
                {group} · {groupInfo?.room || 'Salle 1'} ({roster.length} élèves)
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium tabular-nums">
                <span className="text-[#27856F]">✓ Présents : {liveStats.present}</span>
                <span className="text-[#D97706]">◷ Retards : {liveStats.late}</span>
                <span className="text-[#29445F]">ⓘ Justifiés : {liveStats.justified}</span>
                <span className="text-[#DC2626]">✕ Absents : {liveStats.absent}</span>
              </div>
              {existingSession && (
                <div className="text-[11px] font-semibold text-[#27856F]">
                  ✓ Déjà enregistré ({existingSession.revisions?.length || 0} révision(s))
                </div>
              )}
            </div>
          </div>

          {!isFutureDate && (
            <button
              type="button"
              onClick={handleMarkAllPresent}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-[#27856F] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Check className="w-4 h-4" />
              <span>Tous présents</span>
            </button>
          )}
        </section>
      )}

      {futureCompletedBlocked && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#DC2626]" />
          <span>
            Date future sélectionnée ({formatDate(date)}) : vous ne pouvez pas valider cette séance comme tenue à l’avance. Vous pouvez uniquement la marquer « Séance annulée / reportée » ou créer une exception dans Groupes.
          </span>
        </div>
      )}

      {activeException && (
        <div className="rounded-2xl border border-slate-200 bg-[#E9E5F2]/60 px-4 py-3 text-xs text-[#172B46]">
          Exception planifiée : <strong>{activeException.reason}</strong>
          {activeException.hours ? ` (${activeException.hours})` : ''}
        </div>
      )}

      {!isScheduled && !activeException && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Note : {formatDate(date)} ne correspond pas aux jours habituels configurés pour {group}. Vous pouvez tout de même enregistrer une séance exceptionnelle (date passée ou du jour).
        </div>
      )}

      {/* Attendance Roster */}
      <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="text-sm font-bold text-[#172B46]">
            Feuille d’appel — {group} · {formatDate(date)}
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {roster.length} élève(s)
          </span>
        </div>

        {sessionStatus === 'cancelled' ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Séance marquée comme annulée. Enregistrez pour confirmer l’annulation sans compter d’absences.
          </div>
        ) : roster.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-slate-500">
              Aucun élève actif dans le groupe {group}.
            </p>
            <button
              type="button"
              onClick={() => setView('students')}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-[#F5F4F0] hover:bg-slate-100 text-xs font-semibold text-[#172B46]"
            >
              Voir ou inscrire des élèves
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {roster.map((stu) => {
              const current = draftEntries[stu.id] || { status: 'present' as AttendanceStatus, reason: '' };
              const showWhatsApp = current.status !== 'present';
              const waUrl = showWhatsApp
                ? buildAbsenceWhatsAppUrl(stu, group, date, current.status, settings.school.name)
                : '';

              return (
                <div
                  key={stu.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#172B46]">{stu.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {stu.level} · {stu.parent || 'Parent non renseigné'}
                      {stu.phone ? ` · ${stu.phone}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <div className="grid grid-cols-4 sm:inline-flex gap-1 bg-[#F5F4F0] p-1 rounded-xl border border-slate-200/80">
                      {STATUS_BUTTONS.map((btn) => {
                        const meta = ATTENDANCE_STATUS_META[btn.id];
                        const active = current.status === btn.id;
                        return (
                          <button
                            key={btn.id}
                            type="button"
                            aria-label={`${meta.label} pour ${stu.name}`}
                            onClick={() => updateEntry(stu.id, { status: btn.id })}
                            className={`min-h-[44px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 ${
                              active ? btn.activeClass : 'text-slate-600 hover:text-[#172B46]'
                            }`}
                          >
                            <span>{btn.symbol}</span>
                            <span className="text-[10px] sm:text-xs">{btn.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>

                    {current.status !== 'present' && (
                      <input
                        type="text"
                        aria-label={`Motif ou note pour ${stu.name}`}
                        placeholder="Motif / note…"
                        value={current.reason}
                        onChange={(e) => updateEntry(stu.id, { reason: e.target.value })}
                        className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs w-full sm:w-44 focus:border-[#F28A45] focus:outline-none"
                      />
                    )}

                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#27856F] text-xs font-semibold text-white hover:opacity-95 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Prévenir sur WhatsApp</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="px-5 py-4 border-t border-slate-100 bg-[#F5F4F0]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {existingSession ? (
            <input
              type="text"
              value={revisionNote}
              onChange={(e) => setRevisionNote(e.target.value)}
              placeholder="Note de révision (optionnelle)…"
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs"
            />
          ) : (
            <span className={`text-xs ${isDirty ? 'font-semibold text-[#D97706]' : 'text-slate-500'}`}>
              {isDirty
                ? 'Modifications non enregistrées.'
                : 'Vérifiez les absences avant de valider l’appel.'}
            </span>
          )}
          <button
            type="button"
            disabled={saving || futureCompletedBlocked || (sessionStatus === 'completed' && roster.length === 0)}
            onClick={() => void handleSave()}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-sm font-semibold text-white disabled:opacity-50 whitespace-nowrap shadow-2xs"
          >
            {saving ? 'Enregistrement…' : existingSession ? 'Mettre à jour l’appel' : 'Enregistrer l’appel'}
          </button>
        </div>
      </section>

      {/* Session History */}
      <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h3 className="text-base font-bold text-[#172B46]">Historique des appels</h3>
        </div>
        {historySessions.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Aucun appel enregistré.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {historySessions.map((s) => {
              const present = (s.entries || []).filter((e) => e.status === 'present').length;
              const late = (s.entries || []).filter((e) => e.status === 'late').length;
              const abs = (s.entries || []).filter(
                (e) => e.status === 'absent_justified' || e.status === 'absent_unjustified'
              ).length;

              return (
                <div
                  key={s.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <div className="font-semibold text-[#172B46]">
                      {s.group} · <span className="font-mono tabular-nums">{formatDate(s.date)}</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {s.sessionStatus === 'cancelled'
                        ? 'Séance annulée'
                        : `✓ ${present} présent(s) · ◷ ${late} retard(s) · ✕ ${abs} absent(s)`}
                      {s.updatedByEmail ? ` · par ${s.updatedByEmail}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {Array.isArray(s.revisions) && s.revisions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setInspectSession(s)}
                        className="min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-[#F5F4F0] inline-flex items-center gap-1"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>{s.revisions.length} révision(s)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDate(s.date);
                        setGroup(s.group);
                      }}
                      className="min-h-[44px] px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] hover:bg-[#F5F4F0]"
                    >
                      Ouvrir
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Revisions Inspector Modal */}
      {inspectSession && (
        <div
          className="fixed inset-0 z-50 bg-[#172B46]/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectSession(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="revisions-modal-title"
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 space-y-4 max-h-[80vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 id="revisions-modal-title" className="text-base font-bold text-[#172B46]">
                Révisions · {inspectSession.group} ({formatDate(inspectSession.date)})
              </h4>
              <button
                type="button"
                onClick={() => setInspectSession(null)}
                aria-label="Fermer les révisions"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-[#F5F4F0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              {inspectSession.revisions.map((rev, idx) => (
                <div key={idx} className="border border-slate-200 rounded-xl p-3 space-y-1">
                  <div className="font-semibold text-[#172B46]">
                    {formatDateTime(rev.editedAt)}
                    {rev.editorEmail ? ` · ${rev.editorEmail}` : ''}
                  </div>
                  {rev.note && <div className="text-slate-600">{rev.note}</div>}
                  <div className="text-slate-500">
                    Statut précédent : {rev.previousStatus || 'completed'} ·{' '}
                    {rev.entries?.length || 0} ligne(s)
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
