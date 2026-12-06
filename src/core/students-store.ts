import { nowIso, todayDate } from './abidjan-time.ts';
import { findGroup, getGroups } from './settings-store.ts';
import {
  DataRestoreRecovery,
  STORAGE_KEYS,
  readFailClosedList,
  writeVerifiedStore,
} from './storage-recovery.ts';
import type { DiscountType, Student } from './types.ts';

export const PRIMARY_LEVELS = ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'] as const;
export const COLLEGE_LEVELS = ['6e', '5e', '4e'] as const;
export const LEVELS = [...PRIMARY_LEVELS, ...COLLEGE_LEVELS] as const;

export function normalizeText(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

export function normalizePhoneDigits(phone: unknown): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.startsWith('225') && digits.length >= 13) return digits.slice(3);
  return digits;
}

export function csvCellSafe(value: unknown): string {
  const text = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
}

export function generateNextMatricule(allStudents: Student[], referenceDate = todayDate()): string {
  const yearMatch = String(referenceDate || '').match(/^(\d{4})/);
  const year = yearMatch ? yearMatch[1] : todayDate().slice(0, 4);
  const pattern = new RegExp(`^CS-${year}-(\\d+)$`);
  let maxSeq = 0;
  for (const s of allStudents) {
    if (!s?.matricule) continue;
    const m = String(s.matricule).trim().match(pattern);
    if (m) {
      const seq = Number(m[1]);
      if (Number.isInteger(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `CS-${year}-${String(maxSeq + 1).padStart(3, '0')}`;
}

export function getStudentMatricule(student: Pick<Student, 'id' | 'matricule' | 'startDate'>): string {
  if (student.matricule && student.matricule.trim()) return student.matricule.trim();
  const yr = (student.startDate || '').slice(0, 4) || 'CS';
  return `CS-${yr}-${student.id.slice(0, 4).toUpperCase()}`;
}

export function checkGroupAssignmentCompatibility(
  groupName: string,
  level: string,
  allStudents: Student[],
  excludeStudentId?: string | null
): {
  levelAllowed: boolean;
  capacityFull: boolean;
  currentCount: number;
  capacity: number;
  allowedLevels: string[];
  warningMessage: string | null;
} {
  const groupCfg = findGroup(groupName);
  const allowedLevels = Array.isArray(groupCfg?.allowedLevels) ? groupCfg.allowedLevels : [];
  const capacity = Number(groupCfg?.capacity || 20);
  const currentCount = allStudents.filter(
    (s) => !s.deletedAt && !s.archived && s.id !== excludeStudentId && matchesGroup(s.group, groupName)
  ).length;
  const levelAllowed = allowedLevels.length === 0 || allowedLevels.includes(level);
  const capacityFull = currentCount >= capacity;

  const warnings: string[] = [];
  if (!levelAllowed) {
    warnings.push(
      `Le niveau ${level} ne fait pas partie des niveaux habituels de ${groupName} (${allowedLevels.join(', ')}).`
    );
  }
  if (capacityFull) {
    warnings.push(
      `La capacité de ${groupName} est atteinte (${currentCount}/${capacity} élèves actifs).`
    );
  }
  return {
    levelAllowed,
    capacityFull,
    currentCount,
    capacity,
    allowedLevels,
    warningMessage: warnings.length > 0 ? warnings.join(' ') : null,
  };
}

export function getEffectiveMonthlyFee(
  student: Pick<Student, 'discountType' | 'discountValue'> | null | undefined,
  baseFee: number
): { baseFee: number; effectiveFee: number; discountAmount: number; label: string } {
  const base = Math.max(0, Math.round(Number(baseFee || 0)));
  if (!student || base <= 0) {
    return { baseFee: base, effectiveFee: base, discountAmount: 0, label: '' };
  }
  const type: DiscountType =
    student.discountType === 'percent' || student.discountType === 'fixed'
      ? student.discountType
      : 'none';
  const rawVal = Number(student.discountValue || 0);
  if (type === 'none' || !Number.isFinite(rawVal) || rawVal <= 0) {
    return { baseFee: base, effectiveFee: base, discountAmount: 0, label: '' };
  }
  if (type === 'percent') {
    const pct = Math.min(100, Math.max(0, Math.round(rawVal)));
    const discountAmount = Math.round((base * pct) / 100);
    return {
      baseFee: base,
      effectiveFee: Math.max(0, base - discountAmount),
      discountAmount,
      label: `Remise -${pct} %`,
    };
  }
  const discountAmount = Math.min(base, Math.max(0, Math.round(rawVal)));
  return {
    baseFee: base,
    effectiveFee: Math.max(0, base - discountAmount),
    discountAmount,
    label: `Remise -${discountAmount.toLocaleString('fr-CI')} FCFA`,
  };
}

export function getAllStudents(includeDeleted = false): Student[] {
  const list = readFailClosedList<Student>(STORAGE_KEYS.students, 'élèves');
  return includeDeleted ? list : list.filter((s) => !s?.deletedAt);
}

export function getActiveStudents(): Student[] {
  return getAllStudents().filter((s) => !s.archived);
}

export function getGroupNames(): string[] {
  return getGroups(false).map((g) => g.name);
}

export function matchesGroup(studentGroup: string, selectedGroup: string): boolean {
  if (!selectedGroup) return true;
  if (studentGroup === selectedGroup) return true;
  const groups = getGroups(true);
  const found = groups.find(
    (g) => g.name === selectedGroup || (Array.isArray(g.aliases) && g.aliases.includes(selectedGroup))
  );
  if (!found) return false;
  return studentGroup === found.name || (Array.isArray(found.aliases) && found.aliases.includes(studentGroup));
}

export function findDuplicateStudent(
  data: { name: string; phone: string },
  excludeId: string | null = null
): Student | null {
  const targetName = normalizeText(data.name);
  const targetPhone = normalizePhoneDigits(data.phone);
  return (
    getAllStudents().find((student) => {
      if (excludeId && student.id === excludeId) return false;
      const sameName = normalizeText(student.name) === targetName;
      if (!sameName) return false;
      if (!targetPhone) return true;
      const studentPhone = normalizePhoneDigits(student.phone);
      return !studentPhone || studentPhone === targetPhone;
    }) || null
  );
}

export async function backfillMissingMatricules(onSync?: () => void): Promise<number> {
  return DataRestoreRecovery.withLock(() => {
    const list = getAllStudents(true);
    let updatedCount = 0;
    const working = [...list];
    for (let i = 0; i < working.length; i++) {
      if (!working[i].matricule || !String(working[i].matricule).trim()) {
        working[i] = {
          ...working[i],
          matricule: generateNextMatricule(working, working[i].startDate || todayDate()),
        };
        updatedCount++;
      }
    }
    if (updatedCount > 0) {
      writeVerifiedStore(STORAGE_KEYS.students, JSON.stringify(working), 'élèves');
      onSync?.();
    }
    return updatedCount;
  });
}

export interface StudentInput {
  name: string;
  level: string;
  parent: string;
  phone: string;
  neighborhood?: string;
  group: string;
  startDate: string;
  registrationExempted?: boolean;
  discountType?: DiscountType;
  discountValue?: number;
  originProspectId?: string | null;
  overrideReason?: string;
}

export async function addStudent(
  data: StudentInput,
  actorEmail?: string,
  onSync?: () => void
): Promise<Student> {
  return DataRestoreRecovery.withLock(() => {
    const students = getAllStudents(true);
    const today = todayDate();
    const startDate = data.startDate || today;
    const compat = checkGroupAssignmentCompatibility(data.group, data.level, students);
    if ((!compat.levelAllowed || compat.capacityFull) && !data.overrideReason?.trim()) {
      throw new Error(
        `${compat.warningMessage} Précisez un motif de dérogation pour confirmer cette affectation.`
      );
    }

    const discountType: DiscountType =
      data.discountType === 'percent' || data.discountType === 'fixed' ? data.discountType : 'none';
    const discountValue =
      discountType === 'none' ? 0 : Math.max(0, Math.round(Number(data.discountValue || 0)));

    const matricule = generateNextMatricule(students, startDate);
    const student: Student = {
      id: crypto.randomUUID(),
      matricule,
      name: data.name.trim(),
      level: data.level,
      parent: data.parent.trim(),
      phone: data.phone.trim(),
      ...(data.neighborhood?.trim() ? { neighborhood: data.neighborhood.trim() } : {}),
      group: data.group,
      startDate,
      createdAt: nowIso(),
      levelHistory: [{ level: data.level, effectiveFrom: startDate }],
      groupHistory: [
        {
          group: data.group,
          effectiveFrom: startDate,
          ...(data.overrideReason?.trim() ? { overrideReason: data.overrideReason.trim() } : {}),
        },
      ],
      billingHistoryVerified: true,
      archived: false,
      archivedAt: null,
      departureDate: null,
      departureReason: null,
      ...(data.originProspectId ? { originProspectId: data.originProspectId } : {}),
      registrationExempted: Boolean(data.registrationExempted),
      discountType,
      discountValue,
      ...(actorEmail ? { updatedByEmail: actorEmail } : {}),
    };

    const next = [...students, student];
    writeVerifiedStore(STORAGE_KEYS.students, JSON.stringify(next), 'élèves');
    onSync?.();
    return student;
  });
}

export async function updateStudent(
  id: string,
  data: Partial<StudentInput> & { name: string; level: string; parent: string; phone: string; group: string },
  actorEmail?: string,
  onSync?: () => void
): Promise<Student> {
  return DataRestoreRecovery.withLock(() => {
    const students = getAllStudents(true);
    const existing = students.find((s) => s.id === id);
    if (!existing) throw new Error('Élève introuvable.');

    const groupOrLevelChanged = existing.group !== data.group || existing.level !== data.level;
    if (groupOrLevelChanged) {
      const compat = checkGroupAssignmentCompatibility(data.group, data.level, students, id);
      if ((!compat.levelAllowed || compat.capacityFull) && !data.overrideReason?.trim()) {
        throw new Error(
          `${compat.warningMessage} Précisez un motif de dérogation pour confirmer cette affectation.`
        );
      }
    }

    const today = todayDate();
    const currentHistory =
      Array.isArray(existing.levelHistory) && existing.levelHistory.length
        ? existing.levelHistory
        : [{ level: existing.level, effectiveFrom: existing.startDate }];
    const levelHistory =
      existing.level !== data.level
        ? [...currentHistory, { level: data.level, effectiveFrom: today }]
        : currentHistory;

    const currentGroupHistory =
      Array.isArray(existing.groupHistory) && existing.groupHistory.length
        ? existing.groupHistory
        : [{ group: existing.group, effectiveFrom: existing.startDate }];
    const groupHistory =
      existing.group !== data.group
        ? [
            ...currentGroupHistory,
            {
              group: data.group,
              previousGroup: existing.group,
              effectiveFrom: today,
              changedAt: nowIso(),
              ...(data.overrideReason?.trim() ? { overrideReason: data.overrideReason.trim() } : {}),
            },
          ]
        : currentGroupHistory;

    const discountType: DiscountType =
      data.discountType === 'percent' || data.discountType === 'fixed'
        ? data.discountType
        : existing.discountType || 'none';
    const discountValue =
      data.discountType !== undefined
        ? discountType === 'none'
          ? 0
          : Math.max(0, Math.round(Number(data.discountValue || 0)))
        : Number(existing.discountValue || 0);

    const updated: Student = {
      ...existing,
      matricule: existing.matricule || generateNextMatricule(students, existing.startDate || today),
      name: data.name.trim(),
      level: data.level,
      parent: data.parent.trim(),
      phone: data.phone.trim(),
      neighborhood:
        data.neighborhood !== undefined
          ? data.neighborhood.trim() || undefined
          : existing.neighborhood,
      group: data.group,
      levelHistory,
      groupHistory,
      discountType,
      discountValue,
      ...(actorEmail ? { updatedByEmail: actorEmail } : {}),
    };

    const next = students.map((s) => (s.id === id ? updated : s));
    writeVerifiedStore(STORAGE_KEYS.students, JSON.stringify(next), 'élèves');
    onSync?.();
    return updated;
  });
}

export async function setStudentGroup(
  id: string,
  newGroup: string,
  actorEmail?: string,
  onSync?: () => void,
  overrideReason?: string
): Promise<Student | null> {
  return DataRestoreRecovery.withLock(() => {
    const students = getAllStudents(true);
    const target = students.find((s) => s.id === id);
    if (!target || target.group === newGroup) return null;

    const compat = checkGroupAssignmentCompatibility(newGroup, target.level, students, id);
    if ((!compat.levelAllowed || compat.capacityFull) && !overrideReason?.trim()) {
      throw new Error(
        `${compat.warningMessage} Précisez un motif de dérogation pour confirmer ce transfert.`
      );
    }

    const today = todayDate();
    const baseHistory =
      Array.isArray(target.groupHistory) && target.groupHistory.length
        ? target.groupHistory
        : [{ group: target.group, effectiveFrom: target.startDate }];

    const updated: Student = {
      ...target,
      group: newGroup,
      groupHistory: [
        ...baseHistory,
        {
          group: newGroup,
          previousGroup: target.group,
          effectiveFrom: today,
          changedAt: nowIso(),
          ...(overrideReason?.trim() ? { overrideReason: overrideReason.trim() } : {}),
        },
      ],
      ...(actorEmail ? { updatedByEmail: actorEmail } : {}),
    };

    const next = students.map((s) => (s.id === id ? updated : s));
    writeVerifiedStore(STORAGE_KEYS.students, JSON.stringify(next), 'élèves');
    onSync?.();
    return updated;
  });
}

export async function setStudentArchived(
  id: string,
  archived: boolean,
  actorEmail?: string,
  onSync?: () => void,
  options?: { departureDate?: string; departureReason?: string }
): Promise<void> {
  return DataRestoreRecovery.withLock(() => {
    const students = getAllStudents(true);
    const today = todayDate();
    const next = students.map((s) =>
      s.id === id
        ? {
            ...s,
            archived,
            archivedAt: archived ? nowIso() : null,
            departureDate: archived ? options?.departureDate || today : null,
            departureReason: archived
              ? options?.departureReason?.trim() || 'Départ / fin de suivi'
              : null,
            ...(actorEmail ? { updatedByEmail: actorEmail } : {}),
          }
        : s
    );
    writeVerifiedStore(STORAGE_KEYS.students, JSON.stringify(next), 'élèves');
    onSync?.();
  });
}

export async function setStudentPaymentPromise(
  id: string,
  date: string,
  note = '',
  actorEmail?: string,
  onSync?: () => void
): Promise<void> {
  return DataRestoreRecovery.withLock(() => {
    const students = getAllStudents(true);
    const cleanDate = String(date || '').trim();
    const cleanNote = String(note || '').trim().slice(0, 240);
    const next = students.map((s) => {
      if (s.id !== id) return s;
      const copy = { ...s };
      if (!cleanDate) {
        delete copy.paymentPromiseDate;
        delete copy.paymentPromiseNote;
      } else {
        copy.paymentPromiseDate = cleanDate;
        if (cleanNote) copy.paymentPromiseNote = cleanNote;
        else delete copy.paymentPromiseNote;
      }
      if (actorEmail) copy.updatedByEmail = actorEmail;
      return copy;
    });
    writeVerifiedStore(STORAGE_KEYS.students, JSON.stringify(next), 'élèves');
    onSync?.();
  });
}

export function buildStudentsCsv(students: Student[]): string {
  const headers = [
    'Matricule',
    'Nom',
    'Niveau',
    'Parent',
    'Telephone',
    'Quartier',
    'Groupe',
    'DateEntree',
    'DateDepart',
    'Statut',
  ];
  const rows = students.map((s) => [
    getStudentMatricule(s),
    s.name,
    s.level,
    s.parent,
    s.phone,
    s.neighborhood || '',
    s.group,
    s.startDate,
    s.departureDate || '',
    s.archived ? 'Archivé' : 'Actif',
  ]);
  return [headers, ...rows]
    .map((row) => row.map((val) => `"${csvCellSafe(val).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}
