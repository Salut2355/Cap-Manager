import { addCalendarDays, todayDate } from './abidjan-time.ts';
import { getAllAttendance } from './attendance-store.ts';
import { computeCashClosure, getReminders, readRawLedger } from './finance-engine.ts';
import { getAllStudents, csvCellSafe } from './students-store.ts';
import type { OperationsLedger, Student } from './types.ts';

export type ReportPreset =
  | 'current_month'
  | 'previous_month'
  | 'last_3_months'
  | 'school_year'
  | 'all_time'
  | 'custom';

export function resolveReportRange(
  preset: ReportPreset,
  customStart = '',
  customEnd = '',
  referenceDate = todayDate()
): { start: string; end: string } {
  if (preset === 'custom') {
    return {
      start: customStart || `${referenceDate.slice(0, 7)}-01`,
      end: customEnd || referenceDate,
    };
  }
  if (preset === 'all_time') {
    return { start: '2000-01-01', end: '2099-12-31' };
  }
  const [y, m] = referenceDate.split('-').map(Number);
  if (preset === 'current_month') {
    return { start: `${referenceDate.slice(0, 7)}-01`, end: referenceDate };
  }
  if (preset === 'previous_month') {
    const prevDate = new Date(Date.UTC(y, m - 2, 1));
    const py = prevDate.getUTCFullYear();
    const pm = prevDate.getUTCMonth() + 1;
    const endDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const ym = `${py}-${String(pm).padStart(2, '0')}`;
    return { start: `${ym}-01`, end: `${ym}-${String(endDay).padStart(2, '0')}` };
  }
  if (preset === 'last_3_months') {
    return { start: addCalendarDays(referenceDate, -90), end: referenceDate };
  }
  // school_year (Sept 1 -> today or previous Sept 1)
  const schoolYearStartYear = m >= 9 ? y : y - 1;
  return { start: `${schoolYearStartYear}-09-01`, end: referenceDate };
}

export function buildReportsSummary(
  range: { start: string; end: string },
  students: Student[] = getAllStudents(),
  ledger: OperationsLedger = readRawLedger(),
  attendance = getAllAttendance()
) {
  const inRange = (d?: string) => Boolean(d && d >= range.start && d <= range.end);

  const payments = ledger.payments.filter((p) => !p.deletedAt && inRange(p.date));
  const inflows = ledger.inflows.filter((i) => !i.deletedAt && inRange(i.date));
  const expenses = ledger.expenses.filter((e) => !e.deletedAt && inRange(e.date));
  const refunds = ledger.refunds.filter((r) => !r.deletedAt && inRange(r.date));

  const studentReceipts = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const otherInflows = inflows.reduce((sum, i) => sum + Number(i.amount || 0), 0);
  const totalOut = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const totalRefunds = refunds.reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const netCashFlow = studentReceipts + otherInflows - totalOut - totalRefunds;

  const closure = computeCashClosure(ledger, range);

  // Level breakdown
  const levelMap = new Map<string, { level: string; activeCount: number; collected: number }>();
  for (const s of students) {
    const entry = levelMap.get(s.level) || { level: s.level, activeCount: 0, collected: 0 };
    if (!s.archived) entry.activeCount++;
    levelMap.set(s.level, entry);
  }
  for (const p of payments) {
    const stu = students.find((s) => s.id === p.studentId);
    const lvl = stu?.level || 'Autre';
    const entry = levelMap.get(lvl) || { level: lvl, activeCount: 0, collected: 0 };
    entry.collected += Number(p.amount || 0);
    levelMap.set(lvl, entry);
  }

  // Group breakdown
  const groupMap = new Map<
    string,
    { group: string; activeCount: number; sessionsCount: number; presentCount: number; totalEntries: number }
  >();
  for (const s of students) {
    if (s.archived) continue;
    const g = groupMap.get(s.group) || {
      group: s.group,
      activeCount: 0,
      sessionsCount: 0,
      presentCount: 0,
      totalEntries: 0,
    };
    g.activeCount++;
    groupMap.set(s.group, g);
  }
  for (const session of attendance) {
    if (session.deletedAt || !inRange(session.date) || session.sessionStatus === 'cancelled') continue;
    const g = groupMap.get(session.group) || {
      group: session.group,
      activeCount: 0,
      sessionsCount: 0,
      presentCount: 0,
      totalEntries: 0,
    };
    g.sessionsCount++;
    for (const e of session.entries || []) {
      g.totalEntries++;
      if (e.status === 'present' || e.status === 'late') g.presentCount++;
    }
    groupMap.set(session.group, g);
  }

  const reminders = getReminders(ledger, students);
  const totalDueNow = reminders.reduce((sum, r) => sum + r.dueNow, 0);
  const totalUpcoming = reminders.reduce((sum, r) => sum + r.upcoming, 0);

  return {
    range,
    studentReceipts,
    otherInflows,
    totalOut,
    totalRefunds,
    netCashFlow,
    closure,
    byLevel: [...levelMap.values()],
    byGroup: [...groupMap.values()],
    reminders,
    totalDueNow,
    totalUpcoming,
  };
}

export function buildOverdueCsv(reminders: ReturnType<typeof getReminders>): string {
  const headers = ['Elève', 'Niveau', 'Groupe', 'Parent', 'Téléphone', 'En retard (FCFA)', 'À venir (FCFA)', 'Total dû (FCFA)', 'Promesse de paiement'];
  const rows = reminders.map((r) => [
    r.student.name,
    r.student.level,
    r.student.group,
    r.student.parent,
    r.student.phone,
    r.dueNow,
    r.upcoming,
    r.totalDue,
    r.student.paymentPromiseDate || '',
  ]);
  return [headers, ...rows]
    .map((row) =>
      row.map((val) => `"${csvCellSafe(val).replace(/"/g, '""')}"`).join(',')
    )
    .join('\n');
}
