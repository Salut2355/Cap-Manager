import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarCheck,
  CreditCard,
  Layers,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatDate, formatMoney, todayDate } from '../core/abidjan-time.ts';
import { getWeeklyScheduleGrid } from '../core/attendance-store.ts';
import { computeTreasuryOverview, getCenterAlerts, getReminders } from '../core/finance-engine.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

export function DashboardView() {
  const {
    students,
    attendance,
    ledger,
    settings,
    cloud,
    setView,
    setAttendanceJump,
    setSelectedStudentId,
  } = useWorkspace();

  const today = todayDate();
  const isTeacher = cloud.role === 'enseignant';
  const activeStudents = useMemo(() => students.filter((s) => !s.archived), [students]);
  const weeklyGrid = useMemo(() => getWeeklyScheduleGrid(today), [today, students, attendance, settings]);
  const todayColumn = weeklyGrid.find((d) => d.isToday);
  const [selectedScheduleDate, setSelectedScheduleDate] = useState<string>(today);
  const activeScheduleDay =
    weeklyGrid.find((d) => d.date === selectedScheduleDate) || todayColumn || weeklyGrid[0];

  const reminders = useMemo(
    () => (isTeacher ? [] : getReminders(ledger, students)),
    [isTeacher, ledger, students]
  );
  const totalDue = useMemo(
    () => reminders.reduce((sum, r) => sum + r.totalDue, 0),
    [reminders]
  );
  const treasury = useMemo(
    () => (isTeacher ? null : computeTreasuryOverview(ledger, settings)),
    [isTeacher, ledger, settings]
  );

  const alerts = useMemo(
    () => getCenterAlerts(ledger, students, attendance, settings, today),
    [ledger, students, attendance, settings, today]
  );

  const unverifiedStudents = alerts.unverifiedStudents;

  const recentPayments = useMemo(
    () => (isTeacher ? [] : [...ledger.payments].slice(-5).reverse()),
    [isTeacher, ledger.payments]
  );

  const todaySessionsDone = todayColumn
    ? todayColumn.groups.filter((g) => g.session !== null).length
    : 0;
  const todaySessionsTotal = todayColumn ? todayColumn.groups.length : 0;

  const greetingTitle =
    cloud.role === 'enseignant'
      ? 'Bonjour, Enseignant !'
      : cloud.role === 'secretariat'
        ? 'Bonjour, Secrétariat !'
        : 'Bonjour, Directeur !';

  const shortcuts = useMemo(() => {
    if (isTeacher) {
      return [
        {
          id: 'students',
          label: 'Élèves',
          icon: Users,
          tint: 'bg-[#DCE8F0] text-[#172B46]',
          onClick: () => setView('students'),
        },
        {
          id: 'groups',
          label: 'Groupes & Cours',
          icon: Layers,
          tint: 'bg-[#E9E5F2] text-[#172B46]',
          onClick: () => setView('groups'),
        },
        {
          id: 'attendance',
          label: 'Présences',
          icon: CalendarCheck,
          tint: 'bg-[#DCE8F0] text-[#27856F]',
          onClick: () => setView('attendance'),
        },
      ];
    }
    return [
      {
        id: 'students',
        label: 'Élèves',
        icon: Users,
        tint: 'bg-[#DCE8F0] text-[#172B46]',
        onClick: () => setView('students'),
      },
      {
        id: 'groups',
        label: 'Groupes & Cours',
        icon: Layers,
        tint: 'bg-[#E9E5F2] text-[#172B46]',
        onClick: () => setView('groups'),
      },
      {
        id: 'attendance',
        label: 'Présences',
        icon: CalendarCheck,
        tint: 'bg-[#DCE8F0] text-[#27856F]',
        onClick: () => setView('attendance'),
      },
      {
        id: 'operations',
        label: 'Finances',
        icon: CreditCard,
        tint: 'bg-[#E9E5F2] text-[#29445F]',
        onClick: () => setView('operations', { subTab: 'overview' }),
      },
      {
        id: 'prospects',
        label: 'Prospects',
        icon: UserPlus,
        tint: 'bg-[#DCE8F0] text-[#F28A45]',
        onClick: () => setView('prospects'),
      },
      {
        id: 'reports',
        label: 'Rapports',
        icon: BarChart3,
        tint: 'bg-[#E9E5F2] text-[#27856F]',
        onClick: () => setView('reports'),
      },
    ];
  }, [isTeacher, setView]);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Streamlined Greeting */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#172B46] tracking-tight">
            {greetingTitle}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {settings.school.location} · Heure d’Abidjan
          </p>
        </div>
      </div>

      {/* First-Run Onboarding Guide (hidden once students are enrolled) */}
      {!isTeacher && students.length === 0 && (
        <section className="rounded-2xl border border-[#F28A45]/35 bg-white p-4 sm:p-5 space-y-3 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#172B46]">
                Mise en route rapide du centre
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Trois étapes pour démarrer la gestion des élèves, appels et reçus.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setView('settings')}
              className="min-h-[56px] p-3.5 rounded-xl border border-slate-200 bg-[#F5F4F0]/60 hover:border-[#F28A45] text-left transition-colors"
            >
              <div className="text-xs font-bold text-[#172B46]">1. Vérifier les tarifs</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Inscription, niveaux &amp; tolérance</div>
            </button>
            <button
              type="button"
              onClick={() => {
                setView('students');
                setTimeout(() => window.dispatchEvent(new CustomEvent('cap-savoir:new-student')), 40);
              }}
              className="min-h-[56px] p-3.5 rounded-xl border border-[#F28A45]/40 bg-orange-50/60 hover:border-[#F28A45] text-left transition-colors"
            >
              <div className="text-xs font-bold text-[#172B46]">2. Inscrire le 1er élève</div>
              <div className="text-[11px] text-slate-600 mt-0.5">Matricule CS &amp; groupe G1–G3</div>
            </button>
            <button
              type="button"
              onClick={() => setView('groups')}
              className="min-h-[56px] p-3.5 rounded-xl border border-slate-200 bg-[#F5F4F0]/60 hover:border-[#F28A45] text-left transition-colors"
            >
              <div className="text-xs font-bold text-[#172B46]">3. Adapter les groupes</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Horaires, salles &amp; capacités</div>
            </button>
          </div>
        </section>
      )}

      {/* 4-Card Colored KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setView('students')}
          className="rounded-2xl bg-[#172B46] text-white p-4 sm:p-5 text-left shadow-xs hover:opacity-95 transition-opacity"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-300">
            <span>Élèves actifs</span>
            <Users className="w-4 h-4 text-[#DCE8F0]" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold font-mono tabular-nums">
            {activeStudents.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-300 truncate">
            {students.length - activeStudents.length} archivé(s) · {settings.groups.filter((g) => g.active).length} groupe(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => setView('attendance')}
          className="rounded-2xl bg-[#27856F] text-white p-4 sm:p-5 text-left shadow-xs hover:opacity-95 transition-opacity"
        >
          <div className="flex items-center justify-between text-xs font-medium text-emerald-100">
            <span>Appels du jour</span>
            <CalendarCheck className="w-4 h-4 text-emerald-100" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold font-mono tabular-nums">
            {todaySessionsDone}/{todaySessionsTotal}
          </div>
          <div className="mt-1 text-[11px] text-emerald-100 truncate">
            {todaySessionsTotal === 0
              ? 'Aucune séance prévue'
              : todaySessionsDone === todaySessionsTotal
                ? '✓ Tous validés'
                : '◷ Appel(s) à faire'}
          </div>
        </button>

        {!isTeacher ? (
          <>
            <button
              type="button"
              onClick={() => setView('operations', { subTab: 'billing' })}
              className="rounded-2xl bg-[#F28A45] text-white p-4 sm:p-5 text-left shadow-xs hover:opacity-95 transition-opacity"
            >
              <div className="flex items-center justify-between text-xs font-medium text-orange-50">
                <span>Impayés &amp; J-5</span>
                <AlertTriangle className="w-4 h-4 text-orange-50" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-extrabold font-mono tabular-nums truncate">
                {formatMoney(totalDue)}
              </div>
              <div className="mt-1 text-[11px] text-orange-50 truncate">
                {alerts.overdueStudents.length} en retard · {alerts.j5Students.length} à J-5
              </div>
            </button>

            <button
              type="button"
              onClick={() => setView('operations', { subTab: 'overview' })}
              className="rounded-2xl bg-[#29445F] text-white p-4 sm:p-5 text-left shadow-xs hover:opacity-95 transition-opacity"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-200">
                <span>Solde caisse</span>
                <CreditCard className="w-4 h-4 text-[#DCE8F0]" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-extrabold font-mono tabular-nums truncate">
                {formatMoney(treasury?.cashBalance || 0)}
              </div>
              <div className="mt-1 text-[11px] text-slate-200 font-mono tabular-nums truncate">
                Nets : {formatMoney(treasury?.netReceipts || 0)}
              </div>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setView('groups')}
              className="rounded-2xl bg-[#F28A45] text-white p-4 sm:p-5 text-left shadow-xs hover:opacity-95 transition-opacity"
            >
              <div className="flex items-center justify-between text-xs font-medium text-orange-50">
                <span>Groupes actifs</span>
                <Layers className="w-4 h-4 text-orange-50" />
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-extrabold font-mono tabular-nums">
                {settings.groups.filter((g) => g.active).length}
              </div>
              <div className="mt-1 text-[11px] text-orange-50 truncate">Planning hebdomadaire</div>
            </button>

            <button
              type="button"
              onClick={() => setView('attendance')}
              className="rounded-2xl bg-[#29445F] text-white p-4 sm:p-5 text-left shadow-xs hover:opacity-95 transition-opacity"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-200">
                <span>Séances pointées</span>
                <CalendarCheck className="w-4 h-4 text-[#DCE8F0]" />
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-extrabold font-mono tabular-nums">
                {attendance.length}
              </div>
              <div className="mt-1 text-[11px] text-slate-200 truncate">Historique complet</div>
            </button>
          </>
        )}
      </section>

      {/* Raccourcis Grid (3x2 mobile / 6-col desktop) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#172B46]">Raccourcis</h3>
          <span className="text-xs text-slate-500">Accès direct</span>
        </div>
        <div className="grid grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
          {shortcuts.map((sc) => {
            const Icon = sc.icon;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={sc.onClick}
                className="min-h-[88px] rounded-2xl bg-white border border-slate-200/80 p-3 flex flex-col items-center justify-center gap-2 text-center hover:border-[#F28A45] transition-colors shadow-2xs"
              >
                <span className={`w-10 h-10 rounded-xl inline-flex items-center justify-center ${sc.tint}`}>
                  <Icon className="w-5 h-5" />
                </span>
                <span className="text-xs font-semibold text-[#172B46] leading-tight">
                  {sc.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Weekly Group Schedule (Lundi -> Dimanche) */}
      <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#172B46]">
              Planning de la semaine
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Touchez une séance pour ouvrir la feuille d’appel.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setView('groups')}
            className="min-h-[44px] px-2 text-xs font-semibold text-[#172B46] hover:text-[#F28A45] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <span>Groupes</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Mobile Compact 7-Day Selector + Active Day Slots */}
        <div className="lg:hidden p-3.5 space-y-3">
          <div className="grid grid-cols-7 gap-1">
            {weeklyGrid.map((col) => {
              const selected = activeScheduleDay?.date === col.date;
              const hasPending = col.groups.some(
                (slot) =>
                  slot.session === null &&
                  slot.exception?.type !== 'cancelled' &&
                  slot.exception?.type !== 'closure' &&
                  col.date <= today
              );
              const allDone =
                col.groups.length > 0 &&
                col.groups.every((slot) => slot.session !== null);
              return (
                <button
                  key={col.date}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelectedScheduleDate(col.date)}
                  className={`min-h-[54px] rounded-xl px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 border transition-colors ${
                    selected
                      ? 'bg-[#172B46] border-[#172B46] text-white'
                      : col.isToday
                        ? 'bg-[#DCE8F0]/50 border-[#DCE8F0] text-[#172B46]'
                        : 'bg-[#F5F4F0]/60 border-transparent text-slate-600'
                  }`}
                >
                  <span className="text-[10px] font-semibold uppercase">
                    {col.label.slice(0, 3)}
                  </span>
                  <span className="text-xs font-bold font-mono tabular-nums">
                    {col.date.slice(8, 10)}
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      col.groups.length === 0
                        ? 'bg-transparent'
                        : allDone
                          ? 'bg-[#27856F]'
                          : hasPending
                            ? 'bg-[#F28A45]'
                            : 'bg-slate-400'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {activeScheduleDay && (
            <div className="space-y-2">
              {activeScheduleDay.groups.length === 0 ? (
                <div className="rounded-xl bg-[#F5F4F0]/70 px-4 py-3 text-xs text-slate-500 text-center">
                  Aucune séance prévue ce {activeScheduleDay.label.toLowerCase()}.
                </div>
              ) : (
                activeScheduleDay.groups.map((slot) => {
                  const done = slot.session !== null;
                  const cancelled =
                    slot.session?.sessionStatus === 'cancelled' ||
                    slot.exception?.type === 'cancelled' ||
                    slot.exception?.type === 'closure';
                  return (
                    <button
                      key={slot.slotId}
                      type="button"
                      onClick={() => {
                        setAttendanceJump({ group: slot.groupName, date: activeScheduleDay.date });
                        setView('attendance');
                      }}
                      className="w-full min-h-[52px] text-left px-3.5 py-2.5 rounded-xl border border-slate-200/80 bg-white hover:border-[#F28A45] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#172B46]">{slot.groupName}</span>
                          <span className="text-[11px] text-slate-500 truncate">
                            {slot.hours} · {slot.room}
                          </span>
                        </div>
                        {slot.exception && (
                          <div className="text-[10px] font-medium text-[#172B46] mt-0.5 truncate">
                            {slot.exception.reason}
                          </div>
                        )}
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          cancelled
                            ? 'text-slate-500'
                            : done
                              ? 'text-[#27856F]'
                              : activeScheduleDay.date <= today
                                ? 'text-[#D97706]'
                                : 'text-slate-400'
                        }`}
                      >
                        {cancelled
                          ? '✕ Annulée'
                          : done
                            ? '✓ Appel fait'
                            : activeScheduleDay.date <= today
                              ? '◷ À faire'
                              : 'Programmé'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Desktop 7-Column Week View */}
        <div className="hidden lg:grid lg:grid-cols-7 divide-x divide-slate-100">
          {weeklyGrid.map((col) => (
            <div
              key={col.date}
              className={`p-3 flex flex-col gap-2 ${col.isToday ? 'bg-[#DCE8F0]/25' : 'bg-white'}`}
            >
              <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-slate-100">
                <span className={`text-xs font-bold ${col.isToday ? 'text-[#F28A45]' : 'text-[#172B46]'}`}>
                  {col.label}
                </span>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {formatDate(col.date).slice(0, 5)}
                </span>
              </div>

              {col.groups.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">Repos</p>
              ) : (
                <div className="space-y-2">
                  {col.groups.map((slot) => {
                    const done = slot.session !== null;
                    const cancelled =
                      slot.session?.sessionStatus === 'cancelled' ||
                      slot.exception?.type === 'cancelled' ||
                      slot.exception?.type === 'closure';
                    return (
                      <button
                        key={slot.slotId}
                        type="button"
                        onClick={() => {
                          setAttendanceJump({ group: slot.groupName, date: col.date });
                          setView('attendance');
                        }}
                        className="w-full text-left p-2.5 rounded-xl border border-slate-200/80 bg-white hover:border-[#F28A45] transition-colors space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-[#172B46]">{slot.groupName}</span>
                          {slot.studentCount > 0 && (
                            <span className="text-[11px] text-slate-500 tabular-nums">{slot.studentCount} él.</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {slot.hours}
                        </div>
                        {slot.exception && (
                          <div className="text-[10px] font-medium text-[#D97706] border-l-2 border-[#D97706] pl-1.5 truncate">
                            {slot.exception.reason}
                          </div>
                        )}
                        <div
                          className={`text-[11px] font-semibold ${
                            cancelled
                              ? 'text-slate-500'
                              : done
                                ? 'text-[#27856F]'
                                : col.date <= today
                                  ? 'text-[#D97706]'
                                  : 'text-slate-400'
                          }`}
                        >
                          {cancelled
                            ? '✕ Annulée'
                            : done
                              ? '✓ Appel fait'
                              : col.date <= today
                                ? '◷ À faire'
                                : 'Programmé'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Two-Column Operational Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Alerts & Priority Follow-ups */}
        <section className="rounded-2xl border border-slate-200/80 bg-white flex flex-col overflow-hidden shadow-2xs">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-[#172B46]">
              {isTeacher ? 'Effectifs récents par groupe' : 'Suivi des impayés & régularisations'}
            </h3>
            {!isTeacher && reminders.length > 0 && (
              <button
                type="button"
                onClick={() => setView('operations', { subTab: 'billing' })}
                className="text-xs font-semibold text-[#172B46] hover:text-[#F28A45] whitespace-nowrap"
              >
                Voir tout →
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            {isTeacher ? (
              settings.groups
                .filter((g) => g.active)
                .map((g) => {
                  const count = activeStudents.filter((s) => s.group === g.name).length;
                  return (
                    <div key={g.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-[#172B46]">{g.name}</div>
                        <div className="text-xs text-slate-500">{g.hours} · {g.room || 'Salle 1'}</div>
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-[#172B46]">
                        {count} élève(s)
                      </div>
                    </div>
                  );
                })
            ) : (
              <>
                {unverifiedStudents.length > 0 && (
                  <div className="px-5 py-3.5 bg-amber-50/60 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#172B46]">
                        {unverifiedStudents.length} ancien(s) élève(s) à régulariser
                      </div>
                      <div className="text-xs text-slate-600">
                        Vérification du cahier requise avant facturation mensuelle.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setView('operations', { subTab: 'billing' })}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-amber-300 bg-white text-xs font-semibold text-amber-900 whitespace-nowrap"
                    >
                      Régulariser
                    </button>
                  </div>
                )}

                {reminders.length === 0 ? (
                  <div className="p-8 text-center space-y-2.5">
                    <p className="text-sm text-slate-500">
                      Aucune échéance en retard ou à venir pour le moment.
                    </p>
                    <button
                      type="button"
                      onClick={() => setView('operations', { subTab: 'billing' })}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] hover:bg-[#F5F4F0]"
                    >
                      Ouvrir Échéances &amp; impayés
                    </button>
                  </div>
                ) : (
                  reminders.slice(0, 6).map((item) => (
                    <div
                      key={item.student.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#F5F4F0]/70 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStudentId(item.student.id);
                          setView('students');
                        }}
                        className="text-left min-w-0"
                      >
                        <div className="text-sm font-semibold text-[#172B46] truncate">
                          {item.student.name}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {item.student.level} · {item.student.group}
                          {item.student.paymentPromiseDate
                            ? ` · Promesse le ${formatDate(item.student.paymentPromiseDate)}`
                            : ''}
                        </div>
                      </button>
                      <div className="text-right shrink-0">
                        <div
                          className={`text-sm font-bold font-mono tabular-nums ${
                            item.dueNow > 0 ? 'text-[#DC2626]' : 'text-[#D97706]'
                          }`}
                        >
                          {formatMoney(item.totalDue)}
                        </div>
                        <div className="text-[11px] font-medium text-slate-500">
                          {item.dueNow > 0 ? '✕ En retard' : item.dueSoonJ5 > 0 ? '◷ Échéance ≤ 5j' : '◷ À venir'}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </>
            )}
          </div>
        </section>

        {/* Recent Activity (Payments or Attendance Sessions) */}
        <section className="rounded-2xl border border-slate-200/80 bg-white flex flex-col overflow-hidden shadow-2xs">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-[#172B46]">
              {isTeacher ? 'Dernières séances enregistrées' : 'Activités & encaissements récents'}
            </h3>
            <button
              type="button"
              onClick={() =>
                isTeacher
                  ? setView('attendance')
                  : setView('operations', { subTab: 'journal' })
              }
              className="text-xs font-semibold text-[#172B46] hover:text-[#F28A45] whitespace-nowrap"
            >
              Voir tout →
            </button>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {isTeacher ? (
              attendance.length === 0 ? (
                <div className="p-8 text-center space-y-2.5">
                  <p className="text-sm text-slate-500">
                    Aucune séance enregistrée pour le moment.
                  </p>
                  <button
                    type="button"
                    onClick={() => setView('attendance')}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#F28A45] text-xs font-semibold text-white"
                  >
                    Prendre l’appel
                  </button>
                </div>
              ) : (
                [...attendance]
                  .slice(-6)
                  .reverse()
                  .map((s) => {
                    const presentCount = (s.entries || []).filter(
                      (e) => e.status === 'present' || e.status === 'late'
                    ).length;
                    return (
                      <div key={s.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-semibold text-[#172B46]">
                            {s.group} · {formatDate(s.date)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {s.sessionStatus === 'cancelled'
                              ? 'Séance annulée'
                              : `${presentCount}/${s.entries.length} présent(s)`}
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-[#27856F]">
                          {s.sessionStatus === 'cancelled' ? 'Annulée' : '✓ Enregistré'}
                        </span>
                      </div>
                    );
                  })
              )
            ) : recentPayments.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <p className="text-sm text-slate-500">
                  Aucun encaissement enregistré pour le moment.
                </p>
                <button
                  type="button"
                  onClick={() => setView('operations', { subTab: 'payments' })}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#F28A45] text-xs font-semibold text-white"
                >
                  + Encaisser un paiement
                </button>
              </div>
            ) : (
              recentPayments.map((p) => (
                <div key={p.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#172B46] truncate">
                      {p.studentName}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {formatDate(p.date)} · {p.method}
                      {p.paperReceipt ? ` · Cahier n° ${p.paperReceipt}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold font-mono tabular-nums text-[#27856F]">
                      +{formatMoney(p.amount)}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      DIG-{p.id.slice(0, 8)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
