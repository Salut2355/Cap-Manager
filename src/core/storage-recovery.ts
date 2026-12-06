import type { OperationsLedger } from './types.ts';

export const STORAGE_KEYS = {
  students: 'cap-savoir-students-v1',
  attendance: 'cap-savoir-attendance-v1',
  operations: 'cap-savoir-operations-v1',
  settings: 'cap-savoir-settings-v1',
  journal: 'cap-savoir-restore-journal-v1',
} as const;

export const LOCK_NAME = 'cap-savoir-data-write';

export const OPERATION_ARRAYS = [
  'charges',
  'payments',
  'refunds',
  'credits',
  'creditApplications',
  'expenses',
  'inflows',
  'prospects',
  'billingBaselines',
] as const;

export interface CodedError extends Error {
  code?: string;
  cause?: unknown;
}

export function createCodedError(message: string, code: string, cause?: unknown): CodedError {
  const err = new Error(message) as CodedError;
  err.code = code;
  if (cause !== undefined) err.cause = cause;
  return err;
}

export const EMPTY_OPERATIONS = (): OperationsLedger => ({
  charges: [],
  payments: [],
  refunds: [],
  credits: [],
  creditApplications: [],
  expenses: [],
  inflows: [],
  prospects: [],
  billingBaselines: [],
});

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface JournalRecord {
  version: 1;
  id: string;
  decision: 'ROLLBACK' | 'COMMIT!!';
  originals: Record<'students' | 'attendance' | 'operations', string | null>;
  targets: Record<'students' | 'attendance' | 'operations', string>;
  integrity?: string;
}

export interface RestoreTarget {
  name: 'students' | 'attendance' | 'operations';
  key: string;
  value: string;
}

const STORES = {
  students: STORAGE_KEYS.students,
  attendance: STORAGE_KEYS.attendance,
  operations: STORAGE_KEYS.operations,
} as const;

export class DataRecoveryManager {
  private state: 'ready' | 'pending' | 'blocked' = 'ready';
  private stateError: CodedError | null = null;
  private recoveryNotice = '';
  public readonly ready: Promise<void>;

  constructor() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEYS.journal) !== null) {
        this.state = 'pending';
      }
    } catch (cause) {
      this.state = 'blocked';
      this.stateError = createCodedError(
        'Le journal de restauration ne peut pas être contrôlé.',
        'RECOVERY_STORAGE_ACCESS',
        cause
      );
    }

    this.ready = this.initialize()
      .then(() => {
        this.state = 'ready';
      })
      .catch((cause: CodedError) => {
        this.state = 'blocked';
        this.stateError = cause;
        throw cause;
      });
    this.ready.catch(() => {});
  }

  private getRaw(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch (cause) {
      throw createCodedError(
        'Stockage local inaccessible pendant la récupération.',
        'RECOVERY_STORAGE_ACCESS',
        cause
      );
    }
  }

  private setRaw(key: string, value: string | null): void {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (cause) {
      throw createCodedError(
        `Écriture locale impossible pour ${key}.`,
        'RECOVERY_STORAGE_WRITE',
        cause
      );
    }
    if (this.getRaw(key) !== value) {
      throw createCodedError(
        `Vérification locale impossible pour ${key}.`,
        'RECOVERY_STORAGE_VERIFY'
      );
    }
  }

  private validateRoot(
    name: 'students' | 'attendance' | 'operations',
    raw: string,
    strictOperations = true
  ): void {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch (cause) {
      throw createCodedError(
        `Le contenu journalisé de ${name} n'est pas un JSON lisible.`,
        'RECOVERY_JOURNAL_INVALID',
        cause
      );
    }
    if (name === 'students' || name === 'attendance') {
      if (!Array.isArray(value)) {
        throw createCodedError(
          `Le contenu journalisé de ${name} n'est pas une liste.`,
          'RECOVERY_JOURNAL_INVALID'
        );
      }
      return;
    }
    const obj = value as Record<string, unknown> | null;
    if (
      !obj ||
      typeof obj !== 'object' ||
      Array.isArray(obj) ||
      OPERATION_ARRAYS.some((key) => obj[key] !== undefined && !Array.isArray(obj[key])) ||
      (strictOperations && OPERATION_ARRAYS.some((key) => !Array.isArray(obj[key])))
    ) {
      throw createCodedError(
        'Le contenu journalisé des opérations est incomplet.',
        'RECOVERY_JOURNAL_INVALID'
      );
    }
  }

  private parseJournal(raw: string): JournalRecord {
    let journal: JournalRecord;
    try {
      journal = JSON.parse(raw) as JournalRecord;
    } catch (cause) {
      throw createCodedError(
        'Le journal de restauration est illisible. Les opérations métier restent bloquées.',
        'RECOVERY_JOURNAL_INVALID',
        cause
      );
    }
    const names = Object.keys(STORES) as Array<'students' | 'attendance' | 'operations'>;
    if (
      !journal ||
      journal.version !== 1 ||
      typeof journal.id !== 'string' ||
      !['ROLLBACK', 'COMMIT!!'].includes(journal.decision) ||
      typeof journal.integrity !== 'string' ||
      !/^[0-9a-f]{64}$/.test(journal.integrity) ||
      !journal.originals ||
      !journal.targets ||
      names.some((name) => !(name in journal.originals) || !(name in journal.targets)) ||
      names.some((name) => journal.originals[name] !== null && typeof journal.originals[name] !== 'string') ||
      names.some((name) => typeof journal.targets[name] !== 'string')
    ) {
      throw createCodedError(
        "La structure du journal de restauration est invalide. Les registres n'ont pas été interprétés.",
        'RECOVERY_JOURNAL_INVALID'
      );
    }
    names.forEach((name) => {
      this.validateRoot(name, journal.targets[name]);
      if (journal.originals[name] !== null) {
        this.validateRoot(name, journal.originals[name] as string, false);
      }
    });
    return journal;
  }

  private async journalDigest(journal: JournalRecord): Promise<string> {
    if (!globalThis.crypto?.subtle?.digest || typeof TextEncoder === 'undefined') {
      throw createCodedError(
        'SHA-256 indisponible; journal non écrit et restauration annulée.',
        'RECOVERY_HASH_UNAVAILABLE'
      );
    }
    const payload = {
      version: journal.version,
      id: journal.id,
      decision: journal.decision,
      originals: journal.originals,
      targets: journal.targets,
    };
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(payload))
    );
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  private async verifyJournal(raw: string): Promise<{ raw: string; journal: JournalRecord }> {
    const journal = this.parseJournal(raw);
    if ((await this.journalDigest(journal)) !== journal.integrity) {
      throw createCodedError(
        "L'empreinte du journal de restauration ne correspond pas. Les opérations métier restent bloquées.",
        'RECOVERY_JOURNAL_INTEGRITY'
      );
    }
    return { raw, journal };
  }

  private async readJournal(): Promise<{ raw: string; journal: JournalRecord } | null> {
    const raw = this.getRaw(STORAGE_KEYS.journal);
    if (raw === null) return null;
    return this.verifyJournal(raw);
  }

  private lock<T>(callback: () => Promise<T> | T): Promise<T> {
    if (!globalThis.navigator?.locks?.request) {
      throw createCodedError(
        "Le verrouillage inter-onglets est indisponible. Aucune restauration ni écriture métier n'est autorisée.",
        'RECOVERY_LOCK_UNAVAILABLE'
      );
    }
    return navigator.locks.request(LOCK_NAME, callback);
  }

  public assertReadable(): void {
    if (this.state !== 'ready') {
      throw createCodedError(
        this.stateError?.message ||
          "La récupération des données n'est pas terminée. Opérations métier bloquées.",
        'RECOVERY_NOT_READY',
        this.stateError
      );
    }
    if (this.getRaw(STORAGE_KEYS.journal) !== null) {
      throw createCodedError(
        "Une restauration est en cours ou doit être récupérée. Recharge l'application avant de lire les registres.",
        'RECOVERY_PENDING'
      );
    }
  }

  private async writeJournal(journal: JournalRecord): Promise<void> {
    journal.integrity = await this.journalDigest(journal);
    const serialized = JSON.stringify(journal);
    try {
      localStorage.setItem(STORAGE_KEYS.journal, serialized);
    } catch (cause) {
      throw createCodedError(
        "Le journal n'a pas pu être enregistré. Aucun registre métier n'a été modifié.",
        'RECOVERY_JOURNAL_WRITE',
        cause
      );
    }
    const reread = this.getRaw(STORAGE_KEYS.journal);
    if (reread !== serialized) {
      throw createCodedError(
        "Le journal écrit n'a pas été relu à l'identique. Aucun registre métier n'a été modifié.",
        'RECOVERY_JOURNAL_VERIFY'
      );
    }
    const checked = await this.verifyJournal(reread);
    if (checked.raw !== serialized) {
      throw createCodedError(
        'Le journal relu ne correspond pas exactement au journal préparé.',
        'RECOVERY_JOURNAL_VERIFY'
      );
    }
  }

  private removeJournal(): void {
    try {
      localStorage.removeItem(STORAGE_KEYS.journal);
    } catch (cause) {
      throw createCodedError(
        "Le journal n'a pas pu être nettoyé; la récupération reste nécessaire.",
        'RECOVERY_JOURNAL_CLEANUP',
        cause
      );
    }
    if (this.getRaw(STORAGE_KEYS.journal) !== null) {
      throw createCodedError(
        'Le journal est toujours présent; la récupération reste nécessaire.',
        'RECOVERY_JOURNAL_CLEANUP'
      );
    }
  }

  private applyValues(
    values: Record<'students' | 'attendance' | 'operations', string | null>,
    strictOperations = true
  ): void {
    (Object.entries(STORES) as Array<['students' | 'attendance' | 'operations', string]>).forEach(
      ([name, key]) => this.setRaw(key, values[name])
    );
    (Object.entries(STORES) as Array<['students' | 'attendance' | 'operations', string]>).forEach(
      ([name, key]) => {
        if (this.getRaw(key) !== values[name]) {
          throw createCodedError(
            `Le registre ${name} n'a pas passé la vérification après récupération.`,
            'RECOVERY_STORE_VERIFY'
          );
        }
        if (values[name] !== null) {
          this.validateRoot(name, values[name] as string, strictOperations);
        }
      }
    );
  }

  private async recoverJournalUnlocked(): Promise<boolean> {
    const item = await this.readJournal();
    if (!item) return false;
    const { journal } = item;
    if (journal.decision === 'ROLLBACK') {
      this.applyValues(journal.originals, false);
      this.removeJournal();
      this.recoveryNotice =
        'Une restauration interrompue a été annulée; les trois valeurs antérieures ont été rétablies et vérifiées.';
    } else {
      this.applyValues(journal.targets);
      this.removeJournal();
      this.recoveryNotice =
        'Une restauration interrompue a été finalisée conformément à sa décision enregistrée; les trois registres ont été vérifiés.';
    }
    return true;
  }

  private async initialize(): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    if (!globalThis.navigator?.locks?.request) {
      if (this.getRaw(STORAGE_KEYS.journal) !== null) {
        throw createCodedError(
          'Un journal existe mais ce navigateur ne peut pas le récupérer sans verrou inter-onglets.',
          'RECOVERY_LOCK_UNAVAILABLE'
        );
      }
      return;
    }
    await this.lock(() => this.recoverJournalUnlocked());
  }

  public async withLock<T>(callback: () => Promise<T> | T): Promise<T> {
    await this.ready;
    return this.lock(async () => {
      await this.recoverJournalUnlocked();
      this.assertReadable();
      return callback();
    });
  }

  public async restore(
    targets: RestoreTarget[],
    expectedRaw: Record<'students' | 'attendance' | 'operations', string | null>,
    preflight?: () => void
  ): Promise<boolean> {
    if (this.state !== 'ready') this.assertReadable();
    return this.lock(async () => {
      await this.recoverJournalUnlocked();
      const names = Object.keys(STORES) as Array<'students' | 'attendance' | 'operations'>;
      if (
        !Array.isArray(targets) ||
        targets.length !== names.length ||
        names.some(
          (name) =>
            !targets.some(
              (item) =>
                item.name === name &&
                item.key === STORES[name] &&
                typeof item.value === 'string'
            )
        )
      ) {
        throw createCodedError(
          'La restauration doit contenir exactement les trois registres attendus.',
          'RESTORE_INVALID_TARGETS'
        );
      }
      const originals = Object.fromEntries(
        names.map((name) => [name, this.getRaw(STORES[name])])
      ) as Record<'students' | 'attendance' | 'operations', string | null>;
      if (!expectedRaw || names.some((name) => originals[name] !== expectedRaw[name])) {
        throw createCodedError(
          'Les registres ont changé depuis la sauvegarde préalable. Restauration annulée.',
          'RESTORE_STALE'
        );
      }
      if (typeof preflight === 'function') preflight();
      const targetValues = Object.fromEntries(
        targets.map((item) => [item.name, item.value])
      ) as Record<'students' | 'attendance' | 'operations', string>;
      names.forEach((name) => this.validateRoot(name, targetValues[name]));

      const journal: JournalRecord = {
        version: 1,
        id: crypto.randomUUID(),
        decision: 'ROLLBACK',
        originals,
        targets: targetValues,
      };
      let journalPrepared = false;
      try {
        await this.writeJournal(journal);
        journalPrepared = true;
      } catch (cause) {
        const current = this.getRaw(STORAGE_KEYS.journal);
        if (current !== null) {
          this.state = 'blocked';
          this.stateError = cause as CodedError;
          throw createCodedError(
            "L'état du journal est incertain. Aucun registre n'a été écrit; recharge l'application pour lancer la récupération.",
            'RESTORE_PARTIAL',
            cause
          );
        }
        throw cause;
      }

      try {
        this.applyValues(targetValues);
        journal.decision = 'COMMIT!!';
        await this.writeJournal(journal);
        this.removeJournal();
        return true;
      } catch (cause) {
        if (!journalPrepared) throw cause;
        try {
          const current = await this.readJournal();
          if (!current) {
            if (
              (Object.entries(STORES) as Array<['students' | 'attendance' | 'operations', string]>).every(
                ([name, key]) => this.getRaw(key) === targetValues[name]
              )
            ) {
              return true;
            }
            throw createCodedError(
              'Le journal a disparu alors que les registres ne correspondent pas à la cible.',
              'RESTORE_PARTIAL'
            );
          }
          await this.recoverJournalUnlocked();
          if (current.journal.decision === 'ROLLBACK') {
            throw createCodedError(
              'La restauration a échoué; les valeurs antérieures ont été rétablies et vérifiées.',
              'RESTORE_ROLLED_BACK',
              cause
            );
          }
          return true;
        } catch (recoveryError) {
          const err = recoveryError as CodedError;
          if (err.code === 'RESTORE_ROLLED_BACK') throw err;
          this.state = 'blocked';
          this.stateError = err;
          throw createCodedError(
            "La restauration n'a pas pu être confirmée. Le journal est conservé et les opérations métier sont bloquées jusqu'à récupération.",
            'RESTORE_PARTIAL',
            recoveryError
          );
        }
      }
    });
  }

  public consumeNotice(): string {
    const notice = this.recoveryNotice;
    this.recoveryNotice = '';
    return notice;
  }

  public getState() {
    return {
      state: this.state,
      error: this.stateError,
    };
  }
}

export const DataRestoreRecovery = new DataRecoveryManager();

export function readFailClosedList<T>(key: string, label: string, recovery = DataRestoreRecovery): T[] {
  recovery.assertReadable();
  let raw: string | null;
  try {
    raw = localStorage.getItem(key);
  } catch (cause) {
    throw createCodedError(
      `Le stockage local des ${label} est inaccessible.`,
      'STORAGE_ACCESS',
      cause
    );
  }
  if (raw === null) return [];
  if (!raw.trim()) {
    throw createCodedError(
      `Les données locales des ${label} sont vides et invalides.`,
      'STORAGE_EMPTY'
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw createCodedError(
      `Les données locales des ${label} contiennent un JSON invalide.`,
      'STORAGE_INVALID_JSON',
      cause
    );
  }
  if (!Array.isArray(parsed)) {
    throw createCodedError(
      `Le format des données des ${label} est invalide.`,
      'STORAGE_INVALID_ROOT'
    );
  }
  return parsed as T[];
}

export function writeVerifiedStore(key: string, serialized: string, label: string): void {
  try {
    localStorage.setItem(key, serialized);
  } catch (cause) {
    throw createCodedError(
      `Impossible d'enregistrer les ${label} localement.`,
      'STORAGE_WRITE',
      cause
    );
  }
  if (localStorage.getItem(key) !== serialized) {
    throw createCodedError(
      `La vérification des ${label} après écriture a échoué.`,
      'STORAGE_VERIFY'
    );
  }
}
