import {
  CURRENCY_CODE,
  CURRENCY_LABEL,
  DATE_FORMAT,
  LOCALE,
  TIME_FORMAT,
  TIME_ZONE,
  getDayOfWeek,
  nowIso,
  todayDate,
} from './abidjan-time.ts';
import { DataRestoreRecovery, STORAGE_KEYS, writeVerifiedStore } from './storage-recovery.ts';
import type {
  AppSettings,
  GroupConfig,
  LevelConfig,
  ScheduleException,
  ScheduleExceptionType,
} from './types.ts';

export const WEEKDAYS = [
  { day: 1, label: 'Lundi', short: 'Lun' },
  { day: 2, label: 'Mardi', short: 'Mar' },
  { day: 3, label: 'Mercredi', short: 'Mer' },
  { day: 4, label: 'Jeudi', short: 'Jeu' },
  { day: 5, label: 'Vendredi', short: 'Ven' },
  { day: 6, label: 'Samedi', short: 'Sam' },
  { day: 0, label: 'Dimanche', short: 'Dim' },
] as const;

export function createDefaultSettings(): AppSettings {
  return {
    version: 2,
    regional: {
      country: "Côte d'Ivoire",
      timeZone: TIME_ZONE,
      locale: LOCALE,
      dateFormat: DATE_FORMAT,
      timeFormat: TIME_FORMAT,
      currencyCode: CURRENCY_CODE,
      currencyLabel: CURRENCY_LABEL,
    },
    school: {
      name: 'CAP SAVOIR',
      location: 'Yopougon Siporex, Abidjan',
      phone: '',
      currency: CURRENCY_LABEL,
      receiptFooter: 'Document généré depuis CAP SAVOIR MANAGER.',
    },
    finance: {
      initialCashBalance: 0,
      initialCashNote: '',
      registrationFee: 2000,
      graceDays: 15,
    },
    groups: [
      {
        id: 'G1',
        name: 'G1',
        aliases: ['Groupe 1'],
        days: [0, 3, 6],
        hours: '16 h–18 h',
        room: 'Salle 1',
        capacity: 20,
        allowedLevels: ['CP1', 'CP2', 'CE1', 'CE2', 'CM1', 'CM2'],
        active: true,
        history: [],
      },
      {
        id: 'G2',
        name: 'G2',
        aliases: ['Groupe 2'],
        days: [1, 3, 5],
        hours: '19 h–21 h',
        room: 'Salle 1',
        capacity: 20,
        allowedLevels: ['6e', '5e', '4e'],
        active: true,
        history: [],
      },
      {
        id: 'G3',
        name: 'G3',
        aliases: ['Groupe 3'],
        days: [6],
        hours: '19 h–21 h',
        room: 'Salle 1',
        capacity: 20,
        allowedLevels: [],
        active: true,
        history: [],
      },
    ],
    levels: [
      { name: 'CP1', monthlyFee: 5000, active: true, tariffHistory: [{ monthlyFee: 5000, effectiveFrom: '2020-01-01' }] },
      { name: 'CP2', monthlyFee: 5000, active: true, tariffHistory: [{ monthlyFee: 5000, effectiveFrom: '2020-01-01' }] },
      { name: 'CE1', monthlyFee: 5000, active: true, tariffHistory: [{ monthlyFee: 5000, effectiveFrom: '2020-01-01' }] },
      { name: 'CE2', monthlyFee: 5000, active: true, tariffHistory: [{ monthlyFee: 5000, effectiveFrom: '2020-01-01' }] },
      { name: 'CM1', monthlyFee: 5000, active: true, tariffHistory: [{ monthlyFee: 5000, effectiveFrom: '2020-01-01' }] },
      { name: 'CM2', monthlyFee: 5000, active: true, tariffHistory: [{ monthlyFee: 5000, effectiveFrom: '2020-01-01' }] },
      { name: '6e', monthlyFee: 10000, active: true, tariffHistory: [{ monthlyFee: 10000, effectiveFrom: '2020-01-01' }] },
      { name: '5e', monthlyFee: 10000, active: true, tariffHistory: [{ monthlyFee: 10000, effectiveFrom: '2020-01-01' }] },
      { name: '4e', monthlyFee: 10000, active: true, tariffHistory: [{ monthlyFee: 10000, effectiveFrom: '2020-01-01' }] },
    ],
    scheduleExceptions: [],
  };
}

export function getSettings(): AppSettings {
  const defaults = createDefaultSettings();
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(STORAGE_KEYS.settings);
    if (!raw || !raw.trim()) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;

    const school = {
      ...defaults.school,
      ...(parsed.school && typeof parsed.school === 'object' ? parsed.school : {}),
      currency: CURRENCY_LABEL,
    };

    const rawFin = parsed.finance && typeof parsed.finance === 'object' ? parsed.finance : {};
    const finance = { ...defaults.finance, ...rawFin };
    finance.initialCashBalance =
      Number.isSafeInteger(Number(finance.initialCashBalance)) && Number(finance.initialCashBalance) >= 0
        ? Number(finance.initialCashBalance)
        : defaults.finance.initialCashBalance;
    finance.registrationFee =
      Number.isSafeInteger(Number(finance.registrationFee)) && Number(finance.registrationFee) >= 0
        ? Number(finance.registrationFee)
        : defaults.finance.registrationFee;
    finance.graceDays =
      Number.isSafeInteger(Number(finance.graceDays)) && Number(finance.graceDays) >= 0
        ? Number(finance.graceDays)
        : defaults.finance.graceDays;

    const groups: GroupConfig[] =
      Array.isArray(parsed.groups) && parsed.groups.length
        ? parsed.groups
            .filter((g) => g && typeof g.name === 'string' && g.name.trim())
            .map((g) => {
              const defGroup = defaults.groups.find((d) => d.id === g.id || d.name === g.name);
              return {
                id: String(g.id || g.name).trim(),
                name: String(g.name).trim(),
                aliases: Array.isArray(g.aliases) ? g.aliases.map(String) : [],
                days: Array.isArray(g.days)
                  ? g.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
                  : [],
                hours: String(g.hours || '').trim() || 'À définir',
                room: String(g.room || '').trim() || defGroup?.room || 'Salle 1',
                capacity:
                  Number.isSafeInteger(Number(g.capacity)) && Number(g.capacity) > 0
                    ? Number(g.capacity)
                    : defGroup?.capacity || 20,
                allowedLevels: Array.isArray(g.allowedLevels)
                  ? g.allowedLevels.map(String)
                  : defGroup?.allowedLevels || [],
                active: g.active !== false,
                history: Array.isArray(g.history) ? g.history : [],
              };
            })
        : defaults.groups;

    const levels: LevelConfig[] =
      Array.isArray(parsed.levels) && parsed.levels.length
        ? parsed.levels
            .filter((l) => l && typeof l.name === 'string' && l.name.trim())
            .map((l) => {
              const fee =
                Number.isSafeInteger(Number(l.monthlyFee)) && Number(l.monthlyFee) >= 0
                  ? Number(l.monthlyFee)
                  : 5000;
              return {
                name: String(l.name).trim(),
                monthlyFee: fee,
                active: l.active !== false,
                tariffHistory:
                  Array.isArray(l.tariffHistory) && l.tariffHistory.length > 0
                    ? l.tariffHistory
                    : [{ monthlyFee: fee, effectiveFrom: '2020-01-01' }],
              };
            })
        : defaults.levels;

    const scheduleExceptions: ScheduleException[] = Array.isArray(parsed.scheduleExceptions)
      ? parsed.scheduleExceptions.filter(
          (ex): ex is ScheduleException =>
            Boolean(ex && typeof ex === 'object' && ex.id && ex.date && ex.group && ex.type)
        )
      : [];

    return {
      version: 2,
      regional: defaults.regional,
      school,
      finance,
      groups,
      levels,
      scheduleExceptions,
    };
  } catch {
    return defaults;
  }
}

export async function saveSettings(
  nextSettings: AppSettings,
  canModify = true,
  onSync?: () => void
): Promise<void> {
  if (!canModify) {
    throw new Error('Seule la Direction peut modifier les paramètres de l’établissement.');
  }
  const serialized = JSON.stringify(nextSettings);
  await DataRestoreRecovery.withLock(() => {
    writeVerifiedStore(STORAGE_KEYS.settings, serialized, 'paramètres');
    onSync?.();
  });
}

export async function recordBackupExportTimestamp(onSync?: () => void): Promise<void> {
  const current = getSettings();
  const next: AppSettings = {
    ...current,
    finance: {
      ...current.finance,
      lastBackupExportAt: nowIso(),
    },
  };
  await DataRestoreRecovery.withLock(() => {
    writeVerifiedStore(STORAGE_KEYS.settings, JSON.stringify(next), 'paramètres');
    onSync?.();
  });
}

export function formatGroupDays(days: number[]): string {
  if (!Array.isArray(days) || !days.length) return 'Aucun jour défini';
  const order: number[] = WEEKDAYS.map((item) => item.day);
  const labels = [...new Set(days)]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .map((d) => WEEKDAYS.find((w) => w.day === d)?.label.toLowerCase())
    .filter((v): v is string => Boolean(v));
  if (!labels.length) return 'Aucun jour défini';
  const formatted =
    labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(', ')} et ${labels[labels.length - 1]}`;
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function getGroups(includeInactive = false): GroupConfig[] {
  const groups = getSettings().groups;
  return includeInactive ? groups : groups.filter((g) => g.active !== false);
}

export function findGroup(groupValue: string): GroupConfig | null {
  const target = String(groupValue || '').trim();
  if (!target) return null;
  return (
    getSettings().groups.find(
      (g) =>
        g.id === target || g.name === target || (Array.isArray(g.aliases) && g.aliases.includes(target))
    ) || null
  );
}

export function getExceptionForGroupOnDate(
  groupValue: string,
  dateValue: string,
  exceptions: ScheduleException[] = getSettings().scheduleExceptions || []
): ScheduleException | null {
  const group = findGroup(groupValue);
  const names = new Set([groupValue, group?.name, group?.id, ...(group?.aliases || [])].filter(Boolean));
  const matches = exceptions.filter((ex) => {
    const groupMatch = ex.group === 'ALL' || names.has(ex.group);
    if (!groupMatch) return false;
    if (ex.endDate && ex.endDate >= ex.date) {
      return dateValue >= ex.date && dateValue <= ex.endDate;
    }
    return ex.date === dateValue;
  });
  return matches.length > 0 ? matches[matches.length - 1] : null;
}

export function isScheduledGroupDay(groupValue: string, dateValue: string): boolean {
  const ex = getExceptionForGroupOnDate(groupValue, dateValue);
  if (ex) {
    if (ex.type === 'closure' || ex.type === 'cancelled') return false;
    if (ex.type === 'extra' || ex.type === 'rescheduled') return true;
  }
  const group = findGroup(groupValue);
  if (!group) return false;
  const day = getDayOfWeek(dateValue);
  return group.days.includes(day);
}

export function getLevels(includeInactive = false): LevelConfig[] {
  const levels = getSettings().levels;
  return includeInactive ? levels : levels.filter((l) => l.active !== false);
}

export function getFeeForLevel(levelName: string, atDate?: string): number | null {
  const found = getSettings().levels.find((l) => l.name === levelName);
  if (!found) return null;
  if (atDate && Array.isArray(found.tariffHistory) && found.tariffHistory.length > 0) {
    const sorted = [...found.tariffHistory].sort((a, b) =>
      a.effectiveFrom.localeCompare(b.effectiveFrom)
    );
    let chosen: number | null = null;
    for (const item of sorted) {
      if (item.effectiveFrom <= atDate) {
        chosen = item.monthlyFee;
      }
    }
    return chosen ?? sorted[0].monthlyFee;
  }
  return found.monthlyFee;
}

export async function saveTariffSettings(
  input: {
    registrationFee: number;
    graceDays: number;
    levels: LevelConfig[];
    effectiveFrom?: string;
  },
  canModify = true,
  onSync?: () => void
): Promise<AppSettings> {
  const current = getSettings();
  const effectiveFrom = input.effectiveFrom || todayDate();
  const nextLevels: LevelConfig[] = input.levels.map((lvl) => {
    const prev = current.levels.find((p) => p.name === lvl.name);
    const history = Array.isArray(prev?.tariffHistory)
      ? [...prev.tariffHistory]
      : [{ monthlyFee: prev?.monthlyFee ?? lvl.monthlyFee, effectiveFrom: '2020-01-01' }];
    if (!prev || prev.monthlyFee !== lvl.monthlyFee) {
      const filtered = history.filter((h) => h.effectiveFrom !== effectiveFrom);
      filtered.push({ monthlyFee: lvl.monthlyFee, effectiveFrom });
      filtered.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      return { ...lvl, tariffHistory: filtered };
    }
    return { ...lvl, tariffHistory: history };
  });

  const next: AppSettings = {
    ...current,
    finance: {
      ...current.finance,
      registrationFee: input.registrationFee,
      graceDays: input.graceDays,
    },
    levels: nextLevels,
  };
  await saveSettings(next, canModify, onSync);
  return next;
}

export async function upsertGroup(
  groupData: {
    name: string;
    hours: string;
    days: number[];
    room?: string;
    capacity?: number;
    allowedLevels?: string[];
    active?: boolean;
  },
  previousId: string | null = null,
  canModify = true,
  onSync?: () => void,
  actorEmail?: string
): Promise<AppSettings> {
  const settings = getSettings();
  const name = String(groupData.name || '').trim();
  const hours = String(groupData.hours || '').trim();
  const room = String(groupData.room || '').trim() || 'Salle 1';
  const capacity =
    Number.isSafeInteger(Number(groupData.capacity)) && Number(groupData.capacity) > 0
      ? Number(groupData.capacity)
      : 20;
  const allowedLevels = Array.isArray(groupData.allowedLevels)
    ? groupData.allowedLevels.map((l) => String(l).trim()).filter(Boolean)
    : [];
  const days = Array.isArray(groupData.days)
    ? groupData.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    : [];

  if (!name) throw new Error('Indiquez le nom du groupe.');
  if (!days.length) throw new Error('Sélectionnez au moins un jour de cours.');
  if (!hours) throw new Error('Indiquez les horaires du groupe.');

  const existingIndex = previousId
    ? settings.groups.findIndex((g) => g.id === previousId || g.name === previousId)
    : -1;

  const duplicate = settings.groups.some(
    (g, idx) => idx !== existingIndex && g.name.toLowerCase() === name.toLowerCase()
  );
  if (duplicate) throw new Error(`Un groupe nommé « ${name} » existe déjà.`);

  const stamp = nowIso();
  if (existingIndex >= 0) {
    const current = settings.groups[existingIndex];
    const aliases = Array.isArray(current.aliases) ? [...current.aliases] : [];
    if (current.name !== name && !aliases.includes(current.name)) {
      aliases.push(current.name);
    }
    const prevHistory = Array.isArray(current.history) ? current.history : [];
    settings.groups[existingIndex] = {
      ...current,
      name,
      aliases,
      days,
      hours,
      room,
      capacity,
      allowedLevels: groupData.allowedLevels !== undefined ? allowedLevels : current.allowedLevels || [],
      active: groupData.active !== false,
      history: [
        ...prevHistory,
        {
          changedAt: stamp,
          summary: `${name} · ${formatGroupDays(days)} · ${hours} · ${room} (cap. ${capacity})`,
          ...(actorEmail ? { actorEmail } : {}),
        },
      ].slice(-25),
    };
  } else {
    settings.groups.push({
      id: name,
      name,
      aliases: [],
      days,
      hours,
      room,
      capacity,
      allowedLevels,
      active: true,
      history: [
        {
          changedAt: stamp,
          summary: `Création ${name} · ${formatGroupDays(days)} · ${hours} · ${room} (cap. ${capacity})`,
          ...(actorEmail ? { actorEmail } : {}),
        },
      ],
    });
  }

  await saveSettings(settings, canModify, onSync);
  return settings;
}

export async function addScheduleException(
  input: {
    date: string;
    endDate?: string;
    group: string;
    type: ScheduleExceptionType;
    hours?: string;
    reason: string;
  },
  actorEmail?: string,
  canModify = true,
  onSync?: () => void
): Promise<ScheduleException> {
  if (!input.date || !input.group || !input.reason.trim()) {
    throw new Error('Date, groupe et motif sont obligatoires.');
  }
  const settings = getSettings();
  const entry: ScheduleException = {
    id: crypto.randomUUID(),
    date: input.date,
    ...(input.endDate && input.endDate >= input.date ? { endDate: input.endDate } : {}),
    group: input.group,
    type: input.type,
    ...(input.hours?.trim() ? { hours: input.hours.trim() } : {}),
    reason: input.reason.trim(),
    createdAt: nowIso(),
    ...(actorEmail ? { createdByEmail: actorEmail } : {}),
  };
  const next: AppSettings = {
    ...settings,
    scheduleExceptions: [...(settings.scheduleExceptions || []), entry],
  };
  await saveSettings(next, canModify, onSync);
  return entry;
}

export async function removeScheduleException(
  id: string,
  canModify = true,
  onSync?: () => void
): Promise<void> {
  const settings = getSettings();
  const next: AppSettings = {
    ...settings,
    scheduleExceptions: (settings.scheduleExceptions || []).filter((ex) => ex.id !== id),
  };
  await saveSettings(next, canModify, onSync);
}
