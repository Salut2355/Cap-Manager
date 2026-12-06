import { formatDate, nowIso, todayDate } from './abidjan-time.ts';
import {
  getExceptionForGroupOnDate,
  getGroups,
  getSettings,
  isScheduledGroupDay,
} from './settings-store.ts';
import { DataRestoreRecovery, STORAGE_KEYS, readFailClosedList, writeVerifiedStore } from './storage-recovery.ts';
import { getAllStudents, matchesGroup } from './students-store.ts';
import type {
  AttendanceEntry,
  AttendanceSession,
  AttendanceStatus,
  ScheduleException,
  SessionStatus,
  Student,
} from './types.ts';

export const ATTENDANCE_STATUS_META: Record<
  AttendanceStatus,
  { label: string; short: string; symbol: string; tone: 'success' | 'warning' | 'info' | 'danger' }
> = {
  present: { label: '✓ Présent', short: 'Présent', symbol: '✓', tone: 'success' },
  late: { label: '◷ En retard', short: 'En retard', symbol: '◷', tone: 'warning' },
  absent_justified: { label: 'ⓘ Absence justifiée', short: 'Abs. just.', symbol: 'ⓘ', tone: 'info' },
  absent_unjustified: { label: '✕ Absence non justifiée', short: 'Abs. inj.', symbol: '✕', tone: 'danger' },
};

export function getAllAttendance(includeDeleted = false): AttendanceSession[] {
  const list = readFailClosedList<AttendanceSession>(STORAGE_KEYS.attendance, 'présences');
  return includeDeleted ? list : list.filter((s) => !s?.deletedAt);
}

export function getGroupRoster(groupName: string, includeArchived = false): Student[] {
  return getAllStudents().filter(
    (s) => (includeArchived || !s.archived) && matchesGroup(s.group, groupName)
  );
}

export function getSessionByDateAndGroup(date: string, group: string): AttendanceSession | null {
  return getAllAttendance().find((s) => s.date === date && s.group === group) || null;
}

function deduplicateEntries(entries: AttendanceEntry[]): AttendanceEntry[] {
  const byStudent = new Map<string, AttendanceEntry>();
  for (const entry of entries || []) {
    if (!entry?.studentId) continue;
    byStudent.set(entry.studentId, entry);
  }
  return [...byStudent.values()];
}

export async function saveAttendanceSession(
  input: {
    date: string;
    group: string;
    sessionStatus: SessionStatus;
    entries: AttendanceEntry[];
    note?: string;
  },
  actorEmail?: string,
  onSync?: () => void
): Promise<AttendanceSession> {
  if (!input.date || !input.group) {
    throw new Error('Sélectionnez une date et un groupe.');
  }
  const today = todayDate();
  if (input.date > today && input.sessionStatus !== 'cancelled') {
    throw new Error(
      'Impossible de valider une séance comme tenue à une date future. Marquez-la annulée ou utilisez une exception de planning.'
    );
  }

  const cleanEntries = deduplicateEntries(input.entries);

  return DataRestoreRecovery.withLock(() => {
    // Verify students store is also readable (integrity parity)
    getAllStudents();
    const sessions = getAllAttendance(true);
    const existingIndex = sessions.findIndex(
      (s) => !s.deletedAt && s.date === input.date && s.group === input.group
    );
    const stamp = nowIso();
    let saved: AttendanceSession;

    if (existingIndex >= 0) {
      const prev = sessions[existingIndex];
      const revision = {
        editedAt: stamp,
        ...(actorEmail ? { editorEmail: actorEmail } : {}),
        ...(input.note ? { note: input.note.trim() } : {}),
        previousStatus: prev.sessionStatus,
        entries: prev.entries,
      };
      saved = {
        ...prev,
        sessionStatus: input.sessionStatus,
        entries: input.sessionStatus === 'cancelled' ? [] : cleanEntries,
        revisions: [...(Array.isArray(prev.revisions) ? prev.revisions : []), revision],
        updatedAt: stamp,
        ...(actorEmail ? { updatedByEmail: actorEmail } : {}),
      };
      sessions[existingIndex] = saved;
    } else {
      saved = {
        id: crypto.randomUUID(),
        date: input.date,
        group: input.group,
        sessionStatus: input.sessionStatus,
        entries: input.sessionStatus === 'cancelled' ? [] : cleanEntries,
        revisions: [],
        createdAt: stamp,
        updatedAt: stamp,
        ...(actorEmail ? { updatedByEmail: actorEmail } : {}),
      };
      sessions.push(saved);
    }

    writeVerifiedStore(STORAGE_KEYS.attendance, JSON.stringify(sessions), 'présences');
    onSync?.();
    return saved;
  });
}

export function buildAbsenceWhatsAppUrl(
  student: Pick<Student, 'name' | 'parent' | 'phone'>,
  group: string,
  date: string,
  status: AttendanceStatus,
  schoolName = 'CAP SAVOIR'
): string {
  const raw = String(student?.phone || '').replace(/\D/g, '');
  const phone = raw.length < 8 ? '' : raw.startsWith('225') ? raw : `225${raw}`;
  if (!phone) return '';
  const greeting = student.parent ? `Bonjour ${student.parent},` : 'Bonjour,';
  const statusText = status === 'late' ? 'est arrivé(e) en retard' : 'a été noté(e) absent(e)';
  const msg = `${greeting} nous vous informons que ${student.name} ${statusText} à la séance du ${formatDate(date)} (${group}) à ${schoolName}. Merci de nous confirmer sa situation.`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

export interface WeeklyScheduleSlot {
  slotId: string;
  groupName: string;
  hours: string;
  room: string;
  capacity: number;
  studentCount: number;
  session: AttendanceSession | null;
  exception: ScheduleException | null;
}

export function getWeeklyScheduleGrid(referenceDate = todayDate()): Array<{
  day: number;
  label: string;
  short: string;
  date: string;
  isToday: boolean;
  groups: WeeklyScheduleSlot[];
}> {
  const daysOrder = [
    { day: 1, label: 'Lundi', short: 'Lun' },
    { day: 2, label: 'Mardi', short: 'Mar' },
    { day: 3, label: 'Mercredi', short: 'Mer' },
    { day: 4, label: 'Jeudi', short: 'Jeu' },
    { day: 5, label: 'Vendredi', short: 'Ven' },
    { day: 6, label: 'Samedi', short: 'Sam' },
    { day: 0, label: 'Dimanche', short: 'Dim' },
  ];

  const ref = new Date(`${referenceDate}T12:00:00Z`);
  const refDow = ref.getUTCDay();
  const offsetToMonday = refDow === 0 ? -6 : 1 - refDow;
  const monday = new Date(ref.getTime() + offsetToMonday * 86400000);

  const settings = getSettings();
  const activeGroups = getGroups(false);
  const exceptions = settings.scheduleExceptions || [];
  const students = getAllStudents().filter((s) => !s.archived);
  const sessions = getAllAttendance();

  return daysOrder.map((d, idx) => {
    const dayDate = new Date(monday.getTime() + idx * 86400000).toISOString().slice(0, 10);
    const matchingGroups: WeeklyScheduleSlot[] = [];

    for (const g of activeGroups) {
      const ex = getExceptionForGroupOnDate(g.name, dayDate, exceptions);
      const isBaseDay = g.days.includes(d.day);
      const isAddedByException = ex && (ex.type === 'extra' || ex.type === 'rescheduled');
      if (!isBaseDay && !isAddedByException) continue;

      matchingGroups.push({
        slotId: `${dayDate}:${g.name}`,
        groupName: g.name,
        hours: ex?.hours || g.hours,
        room: g.room || 'Salle 1',
        capacity: Number(g.capacity || 20),
        studentCount: students.filter((s) => matchesGroup(s.group, g.name)).length,
        session: sessions.find((s) => s.date === dayDate && s.group === g.name) || null,
        exception: ex,
      });
    }

    return {
      day: d.day,
      label: d.label,
      short: d.short,
      date: dayDate,
      isToday: dayDate === referenceDate,
      groups: matchingGroups,
    };
  });
}

export { isScheduledGroupDay };
