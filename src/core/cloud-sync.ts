import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { syncFromResponseHeader } from './abidjan-time.ts';
import { DataRestoreRecovery, EMPTY_OPERATIONS, STORAGE_KEYS } from './storage-recovery.ts';
import type { SyncDomain, TeamRole } from './types.ts';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

const CLOUD_KEYS = {
  pendingSync: 'cap-savoir-cloud-pending-v1',
  dirtyDomains: 'cap-savoir-cloud-dirty-v1',
} as const;

export type CloudSyncStatus =
  | 'signed-out'
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error';

export interface WorkspaceInfo {
  schoolId: number;
  schoolName: string;
  ownerEmail: string;
  role: TeamRole;
  syncRevision: number;
}

export interface TeamMember {
  id: number;
  email: string;
  role: TeamRole;
  status: 'active' | 'invited' | 'revoked';
  isOwner: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: number;
  actorEmail: string;
  actorRole: TeamRole | string;
  domain: string;
  action: string;
  summary: string;
  createdAt: string;
}

export interface CloudSyncState {
  status: CloudSyncStatus;
  signedIn: boolean;
  userEmail: string | null;
  pendingChanges: boolean;
  dirtyDomains: SyncDomain[];
  lastSyncedAt: string | null;
  lastError: string | null;
  workspace: WorkspaceInfo | null;
  role: TeamRole | null;
}

export const ROLE_WRITE_DOMAINS: Record<TeamRole, readonly SyncDomain[]> = {
  direction: ['students', 'attendance', 'operations', 'settings'],
  secretariat: ['students', 'attendance', 'operations'],
  enseignant: ['attendance'],
};

export const ROLE_LABELS: Record<TeamRole, string> = {
  direction: 'Direction',
  secretariat: 'Secrétariat',
  enseignant: 'Enseignant',
};

const ALL_DOMAINS: readonly SyncDomain[] = ['students', 'attendance', 'operations', 'settings'];
export const REVISION_POLL_INTERVAL_MS = 25000;

interface DirtyState {
  domains: SyncDomain[];
  fullRestore: boolean;
  seq: number;
}

let currentUser: User | null = null;
let currentWorkspace: WorkspaceInfo | null = null;
let syncTimer: number | null = null;
let revisionPollTimer: number | null = null;
let isPollingRevision = false;
let isSyncing = false;
let pendingResync = false;
let suppressSchedule = false;
let syncStatus: CloudSyncStatus = 'signed-out';
let lastSyncedAt: string | null = null;
let lastError: string | null = null;
const domainTouchSeq: Record<SyncDomain, number> = {
  students: 0,
  attendance: 0,
  operations: 0,
  settings: 0,
};

const listeners = new Set<() => void>();
const dataListeners = new Set<() => void>();

export function subscribeCloudSync(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function subscribeRemoteDataApplied(cb: () => void): () => void {
  dataListeners.add(cb);
  return () => dataListeners.delete(cb);
}

function notifyUi() {
  listeners.forEach((fn) => fn());
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('cap-savoir:sync-status', { detail: getStatus() }));
    } catch {
      // Ignore
    }
  }
}

function notifyRemoteDataApplied() {
  dataListeners.forEach((fn) => fn());
}

function isSyncDomain(value: unknown): value is SyncDomain {
  return typeof value === 'string' && (ALL_DOMAINS as readonly string[]).includes(value);
}

function readPendingFlag(): boolean {
  try {
    return localStorage.getItem(CLOUD_KEYS.pendingSync) === '1';
  } catch {
    return false;
  }
}

function writePendingFlag(pending: boolean): void {
  try {
    if (pending) localStorage.setItem(CLOUD_KEYS.pendingSync, '1');
    else localStorage.removeItem(CLOUD_KEYS.pendingSync);
  } catch {
    // Ignore
  }
}

function readDirtyState(): DirtyState {
  try {
    const raw = localStorage.getItem(CLOUD_KEYS.dirtyDomains);
    if (!raw) {
      return {
        domains: readPendingFlag() ? [...ALL_DOMAINS] : [],
        fullRestore: false,
        seq: 0,
      };
    }
    const parsed = JSON.parse(raw) as Partial<DirtyState>;
    const domains = Array.isArray(parsed.domains)
      ? [...new Set(parsed.domains.filter(isSyncDomain))]
      : [];
    return {
      domains,
      fullRestore: parsed.fullRestore === true,
      seq: Number(parsed.seq || 0),
    };
  } catch {
    return {
      domains: readPendingFlag() ? [...ALL_DOMAINS] : [],
      fullRestore: false,
      seq: 0,
    };
  }
}

function writeDirtyState(next: DirtyState): void {
  try {
    if (next.domains.length === 0 && !next.fullRestore) {
      localStorage.removeItem(CLOUD_KEYS.dirtyDomains);
      writePendingFlag(false);
    } else {
      localStorage.setItem(CLOUD_KEYS.dirtyDomains, JSON.stringify(next));
      writePendingFlag(true);
    }
  } catch {
    // Ignore
  }
}

export function canWrite(domain: SyncDomain): boolean {
  if (!currentUser || !currentWorkspace) return true;
  return ROLE_WRITE_DOMAINS[currentWorkspace.role]?.includes(domain) ?? false;
}

export function getRole(): TeamRole | null {
  return currentUser && currentWorkspace ? currentWorkspace.role : null;
}

export function getWorkspace(): WorkspaceInfo | null {
  return currentUser ? currentWorkspace : null;
}

export function getStatus(): CloudSyncState {
  const dirty = readDirtyState();
  return {
    status: currentUser ? syncStatus : 'signed-out',
    signedIn: Boolean(currentUser),
    userEmail: currentUser ? currentUser.email || currentUser.displayName || null : null,
    pendingChanges: Boolean(
      currentUser &&
        (readPendingFlag() || dirty.domains.length > 0 || pendingResync || syncStatus === 'pending')
    ),
    dirtyDomains: dirty.domains,
    lastSyncedAt,
    lastError,
    workspace: getWorkspace(),
    role: getRole(),
  };
}

function readLocalSnapshot() {
  const readJson = (key: string, fallback: unknown) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw || !raw.trim()) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  };

  const students = readJson(STORAGE_KEYS.students, []);
  const attendance = readJson(STORAGE_KEYS.attendance, []);
  const ops = readJson(STORAGE_KEYS.operations, EMPTY_OPERATIONS()) as Record<string, unknown>;
  const empty = EMPTY_OPERATIONS();
  const operations = {
    charges: Array.isArray(ops?.charges) ? ops.charges : empty.charges,
    payments: Array.isArray(ops?.payments) ? ops.payments : empty.payments,
    refunds: Array.isArray(ops?.refunds) ? ops.refunds : empty.refunds,
    credits: Array.isArray(ops?.credits) ? ops.credits : empty.credits,
    creditApplications: Array.isArray(ops?.creditApplications)
      ? ops.creditApplications
      : empty.creditApplications,
    expenses: Array.isArray(ops?.expenses) ? ops.expenses : empty.expenses,
    inflows: Array.isArray(ops?.inflows) ? ops.inflows : empty.inflows,
    prospects: Array.isArray(ops?.prospects) ? ops.prospects : empty.prospects,
    billingBaselines: Array.isArray(ops?.billingBaselines)
      ? ops.billingBaselines
      : empty.billingBaselines,
  };
  const settings = readJson(STORAGE_KEYS.settings, null);

  return {
    students: Array.isArray(students) ? students : [],
    attendance: Array.isArray(attendance) ? attendance : [],
    operations,
    ...(settings && typeof settings === 'object' && !Array.isArray(settings)
      ? { settings: settings as Record<string, unknown> }
      : {}),
  };
}

function hasAnyData(snapshot: ReturnType<typeof readLocalSnapshot>) {
  if (snapshot.students.length > 0 || snapshot.attendance.length > 0) return true;
  if (snapshot.settings && Object.keys(snapshot.settings).length > 0) return true;
  return Object.values(snapshot.operations).some(
    (list) => Array.isArray(list) && list.length > 0
  );
}

async function applyRemoteSnapshot(
  snapshot: ReturnType<typeof readLocalSnapshot>,
  options: { preserveDomains?: Set<SyncDomain> } = {}
) {
  const preserve = options.preserveDomains || new Set<SyncDomain>();
  suppressSchedule = true;
  try {
    await DataRestoreRecovery.withLock(() => {
      if (!preserve.has('students')) {
        localStorage.setItem(STORAGE_KEYS.students, JSON.stringify(snapshot.students || []));
      }
      if (!preserve.has('attendance')) {
        localStorage.setItem(STORAGE_KEYS.attendance, JSON.stringify(snapshot.attendance || []));
      }
      if (!preserve.has('operations')) {
        localStorage.setItem(
          STORAGE_KEYS.operations,
          JSON.stringify(snapshot.operations || EMPTY_OPERATIONS())
        );
      }
      if (
        !preserve.has('settings') &&
        snapshot.settings &&
        typeof snapshot.settings === 'object' &&
        !Array.isArray(snapshot.settings)
      ) {
        localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(snapshot.settings));
      }
    });
    notifyRemoteDataApplied();
  } finally {
    suppressSchedule = false;
  }
}

export async function pushNow(): Promise<{ ok: boolean; reason?: string }> {
  if (!currentUser) {
    syncStatus = 'signed-out';
    notifyUi();
    return { ok: false, reason: 'signed-out' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    writePendingFlag(true);
    syncStatus = 'pending';
    lastError = 'Réseau hors ligne : modifications locales conservées en attente de reconnexion.';
    notifyUi();
    return { ok: false, reason: 'offline' };
  }
  if (isSyncing) {
    pendingResync = true;
    writePendingFlag(true);
    return { ok: false, reason: 'busy' };
  }

  const dirty = readDirtyState();
  const role = currentWorkspace?.role || 'direction';
  const allowedDomains = ROLE_WRITE_DOMAINS[role];
  const requestedDomains = (dirty.domains.length ? dirty.domains : [...allowedDomains]).filter((d) =>
    allowedDomains.includes(d)
  );

  if (requestedDomains.length === 0 && !dirty.fullRestore) {
    writeDirtyState({ domains: [], fullRestore: false, seq: dirty.seq });
    syncStatus = 'synced';
    notifyUi();
    return { ok: true };
  }

  const startTouchSeq: Record<SyncDomain, number> = { ...domainTouchSeq };
  const isFullRestore = dirty.fullRestore && role === 'direction';

  isSyncing = true;
  syncStatus = 'syncing';
  lastError = null;
  notifyUi();

  try {
    const token = await currentUser.getIdToken();
    const localSnapshot = readLocalSnapshot();
    const bodyPayload: Record<string, unknown> = {
      domains: isFullRestore ? [...ALL_DOMAINS] : requestedDomains,
      fullRestore: isFullRestore,
    };

    if (isFullRestore || requestedDomains.includes('students')) {
      bodyPayload.students = localSnapshot.students;
    }
    if (isFullRestore || requestedDomains.includes('attendance')) {
      bodyPayload.attendance = localSnapshot.attendance;
    }
    if (isFullRestore || requestedDomains.includes('operations')) {
      bodyPayload.operations = localSnapshot.operations;
    }
    if ((isFullRestore || requestedDomains.includes('settings')) && localSnapshot.settings) {
      bodyPayload.settings = localSnapshot.settings;
    }

    const response = await fetch('/api/sync', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(bodyPayload),
    });
    syncFromResponseHeader(response);

    if (!response.ok) {
      let errMsg = `Échec de synchronisation serveur (HTTP ${response.status}).`;
      try {
        const errJson = (await response.json()) as { error?: string };
        if (errJson?.error) errMsg = errJson.error;
      } catch {
        // Ignore JSON parse errors
      }
      if (response.status === 403) {
        writeDirtyState({ domains: [], fullRestore: false, seq: dirty.seq + 1 });
      } else {
        writePendingFlag(true);
      }
      syncStatus = 'error';
      lastError = errMsg;
      return { ok: false, reason: `http-${response.status}` };
    }

    const result = (await response.json()) as {
      ok: boolean;
      workspace?: WorkspaceInfo;
      snapshot?: ReturnType<typeof readLocalSnapshot>;
    };
    if (result.workspace) {
      currentWorkspace = result.workspace;
    }

    const newlyDirtied = new Set<SyncDomain>();
    ALL_DOMAINS.forEach((d) => {
      if (domainTouchSeq[d] > startTouchSeq[d]) newlyDirtied.add(d);
    });

    const latestDirty = readDirtyState();
    const remainingDomains = latestDirty.domains.filter((d) => newlyDirtied.has(d));
    writeDirtyState({
      domains: remainingDomains,
      fullRestore: false,
      seq: latestDirty.seq + 1,
    });

    if (result.snapshot) {
      await applyRemoteSnapshot(result.snapshot, { preserveDomains: newlyDirtied });
    }

    if (remainingDomains.length > 0) {
      pendingResync = true;
      syncStatus = 'pending';
    } else {
      syncStatus = 'synced';
      lastSyncedAt = new Date().toISOString();
      lastError = null;
    }
    return { ok: true };
  } catch {
    writePendingFlag(true);
    syncStatus =
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'pending' : 'error';
    lastError = 'Impossible de joindre le serveur : modifications conservées localement en attente.';
    return { ok: false, reason: 'network' };
  } finally {
    isSyncing = false;
    notifyUi();
    if (pendingResync) {
      pendingResync = false;
      void pushNow();
    }
  }
}

export function scheduleSync(
  domain: SyncDomain | 'all' = 'all',
  options: { fullRestore?: boolean } = {}
): void {
  if (suppressSchedule || !currentUser) return;

  const role = currentWorkspace?.role || 'direction';
  const allowed = ROLE_WRITE_DOMAINS[role];
  const targetDomains = (domain === 'all' ? [...ALL_DOMAINS] : [domain]).filter((d) =>
    allowed.includes(d)
  );
  if (targetDomains.length === 0) return;

  const dirty = readDirtyState();
  const nextDomains = [...new Set([...dirty.domains, ...targetDomains])];
  targetDomains.forEach((d) => {
    domainTouchSeq[d] = (domainTouchSeq[d] || 0) + 1;
  });

  writeDirtyState({
    domains: nextDomains,
    fullRestore: dirty.fullRestore || (options.fullRestore === true && role === 'direction'),
    seq: dirty.seq + 1,
  });

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    syncStatus = 'pending';
    lastError = 'Hors ligne : sauvegarde locale effectuée, synchronisation en attente.';
    notifyUi();
    return;
  }
  syncStatus = 'pending';
  notifyUi();
  if (syncTimer !== null) window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    syncTimer = null;
    void pushNow();
  }, 300);
}

async function hydrateFromServer(user: User, { silent = false } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    syncStatus = readPendingFlag() ? 'pending' : 'idle';
    notifyUi();
    return;
  }
  if (!silent) {
    syncStatus = 'syncing';
    lastError = null;
    notifyUi();
  }
  try {
    const token = await user.getIdToken();
    const response = await fetch('/api/sync', {
      headers: { Authorization: `Bearer ${token}` },
    });
    syncFromResponseHeader(response);
    if (!response.ok) {
      syncStatus = 'error';
      lastError = `Lecture distante impossible (HTTP ${response.status}).`;
      notifyUi();
      return;
    }
    const remote = (await response.json()) as ReturnType<typeof readLocalSnapshot> & {
      workspace?: WorkspaceInfo;
    };
    if (remote.workspace) currentWorkspace = remote.workspace;
    const local = readLocalSnapshot();
    const dirty = readDirtyState();

    if ((readPendingFlag() || dirty.domains.length > 0) && hasAnyData(local)) {
      await pushNow();
      return;
    }
    if (hasAnyData(remote) || remote.workspace?.role === 'enseignant') {
      await applyRemoteSnapshot(remote);
      writeDirtyState({ domains: [], fullRestore: false, seq: dirty.seq + 1 });
      syncStatus = 'synced';
      lastSyncedAt = new Date().toISOString();
      lastError = null;
      notifyUi();
    } else if (hasAnyData(local) && remote.workspace?.role === 'direction') {
      writeDirtyState({ domains: [...ALL_DOMAINS], fullRestore: false, seq: dirty.seq + 1 });
      await pushNow();
    } else {
      syncStatus = 'idle';
      notifyUi();
    }
  } catch {
    syncStatus =
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'pending' : 'error';
    lastError = 'Impossible de charger les données distantes : affichage local conservé.';
    notifyUi();
  }
}

export async function refreshFromServer(): Promise<void> {
  if (!currentUser || isSyncing) return;
  await hydrateFromServer(currentUser, { silent: true });
}

export async function checkRemoteRevision(): Promise<void> {
  if (
    !currentUser ||
    isSyncing ||
    isPollingRevision ||
    (typeof document !== 'undefined' && document.visibilityState !== 'visible') ||
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    readPendingFlag()
  ) {
    return;
  }
  isPollingRevision = true;
  try {
    const token = await currentUser.getIdToken();
    const response = await fetch('/api/sync/revision', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return;
    const data = (await response.json()) as { syncRevision?: number; role?: TeamRole };
    const localRev = currentWorkspace?.syncRevision ?? 0;
    if (typeof data.syncRevision === 'number' && data.syncRevision > localRev) {
      await refreshFromServer();
    } else if (data.role && currentWorkspace && data.role !== currentWorkspace.role) {
      await refreshFromServer();
    }
  } catch {
    // Ignore transient polling failures
  } finally {
    isPollingRevision = false;
  }
}

function startRevisionPolling(): void {
  if (revisionPollTimer !== null || typeof window === 'undefined') return;
  revisionPollTimer = window.setInterval(() => {
    void checkRemoteRevision();
  }, REVISION_POLL_INTERVAL_MS);
}

function stopRevisionPolling(): void {
  if (revisionPollTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(revisionPollTimer);
    revisionPollTimer = null;
  }
}

export async function fetchAuditLogs(limit = 100): Promise<AuditLogEntry[]> {
  if (!currentUser) throw new Error('Connexion Google requise.');
  const token = await currentUser.getIdToken();
  const response = await fetch(`/api/audit?limit=${encodeURIComponent(String(limit))}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as { logs?: AuditLogEntry[]; error?: string };
  if (!response.ok) {
    throw new Error(body?.error || `Lecture audit impossible (HTTP ${response.status}).`);
  }
  return Array.isArray(body.logs) ? body.logs : [];
}

export async function fetchTeam(): Promise<{ workspace: WorkspaceInfo; members: TeamMember[] }> {
  if (!currentUser) throw new Error('Connexion Google requise.');
  const token = await currentUser.getIdToken();
  const response = await fetch('/api/team', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as {
    workspace?: WorkspaceInfo;
    members?: TeamMember[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(body?.error || `Erreur serveur (HTTP ${response.status}).`);
  }
  if (body.workspace) currentWorkspace = body.workspace;
  return {
    workspace: body.workspace || currentWorkspace!,
    members: Array.isArray(body.members) ? body.members : [],
  };
}

export async function inviteMember(email: string, role: TeamRole): Promise<TeamMember[]> {
  if (!currentUser) throw new Error('Connexion Google requise.');
  const token = await currentUser.getIdToken();
  const response = await fetch('/api/team', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ email, role }),
  });
  const body = (await response.json()) as { members?: TeamMember[]; error?: string };
  if (!response.ok) throw new Error(body?.error || `Invitation impossible (HTTP ${response.status}).`);
  return Array.isArray(body.members) ? body.members : [];
}

export async function updateMember(
  memberId: number,
  payload: { role?: TeamRole; status?: 'active' | 'revoked' }
): Promise<TeamMember[]> {
  if (!currentUser) throw new Error('Connexion Google requise.');
  const token = await currentUser.getIdToken();
  const response = await fetch(`/api/team/${memberId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = (await response.json()) as { members?: TeamMember[]; error?: string };
  if (!response.ok) throw new Error(body?.error || `Mise à jour impossible (HTTP ${response.status}).`);
  return Array.isArray(body.members) ? body.members : [];
}

export async function removeMember(memberId: number): Promise<TeamMember[]> {
  if (!currentUser) throw new Error('Connexion Google requise.');
  const token = await currentUser.getIdToken();
  const response = await fetch(`/api/team/${memberId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as { members?: TeamMember[]; error?: string };
  if (!response.ok) throw new Error(body?.error || `Suppression impossible (HTTP ${response.status}).`);
  return Array.isArray(body.members) ? body.members : [];
}

export async function signIn(): Promise<void> {
  await signInWithPopup(auth, googleProvider);
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

let initialized = false;
export function initCloudSyncListeners(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('online', () => {
    if (
      currentUser &&
      (readPendingFlag() || pendingResync || syncStatus === 'pending' || syncStatus === 'error')
    ) {
      void pushNow();
    } else if (currentUser) {
      void refreshFromServer();
    } else {
      notifyUi();
    }
  });

  window.addEventListener('offline', () => {
    if (currentUser && readPendingFlag()) syncStatus = 'pending';
    notifyUi();
  });

  document.addEventListener('visibilitychange', () => {
    if (
      document.visibilityState === 'visible' &&
      currentUser &&
      typeof navigator !== 'undefined' &&
      navigator.onLine !== false &&
      !isSyncing &&
      !readPendingFlag()
    ) {
      void checkRemoteRevision();
    }
  });

  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (!user) {
      stopRevisionPolling();
      currentWorkspace = null;
      syncStatus = 'signed-out';
      lastError = null;
      notifyRemoteDataApplied();
      notifyUi();
      return;
    }
    notifyUi();
    await hydrateFromServer(user);
    startRevisionPolling();
  });
}
