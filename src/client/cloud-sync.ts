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

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

const STORAGE_KEYS = {
  students: 'cap-savoir-students-v1',
  attendance: 'cap-savoir-attendance-v1',
  operations: 'cap-savoir-operations-v1',
  settings: 'cap-savoir-settings-v1',
  pendingSync: 'cap-savoir-cloud-pending-v1',
} as const;

export type CloudSyncStatus =
  | 'signed-out'
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error';

export interface CloudSyncState {
  status: CloudSyncStatus;
  signedIn: boolean;
  userEmail: string | null;
  pendingChanges: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
}

const EMPTY_OPERATIONS = () => ({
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

let currentUser: User | null = null;
let syncTimer: number | null = null;
let isSyncing = false;
let pendingResync = false;
let suppressSchedule = false;
let syncStatus: CloudSyncStatus = 'signed-out';
let lastSyncedAt: string | null = null;
let lastError: string | null = null;

function readPendingFlag(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.pendingSync) === '1';
  } catch {
    return false;
  }
}

function writePendingFlag(pending: boolean): void {
  try {
    if (pending) {
      localStorage.setItem(STORAGE_KEYS.pendingSync, '1');
    } else {
      localStorage.removeItem(STORAGE_KEYS.pendingSync);
    }
  } catch {
    // Ignore storage flag errors
  }
}

function getStatus(): CloudSyncState {
  return {
    status: currentUser ? syncStatus : 'signed-out',
    signedIn: Boolean(currentUser),
    userEmail: currentUser ? currentUser.email || currentUser.displayName || null : null,
    pendingChanges: Boolean(currentUser && (readPendingFlag() || pendingResync || syncStatus === 'pending')),
    lastSyncedAt,
    lastError,
  };
}

function emitStatus(): void {
  const detail = getStatus();
  try {
    window.dispatchEvent(new CustomEvent('cap-savoir:sync-status', { detail }));
  } catch {
    // Ignore if CustomEvent is unavailable
  }
  const g = globalThis as Record<string, any>;
  try {
    g.App?.updateConnectivityStatus?.();
  } catch {
    // Ignore
  }
  try {
    if (g.App?.currentView === 'settings') {
      g.SettingsManager?.render?.();
    }
  } catch {
    // Ignore
  }
  renderAuthControls(currentUser);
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

function rerenderAll() {
  const g = globalThis as Record<string, any>;
  try {
    g.SettingsManager?.render?.();
    g.App?.updateSchoolIdentity?.();
    g.StudentManager?.refreshConfigSelectors?.();
    g.StudentManager?.render?.();
    g.AttendanceManager?.populateGroups?.();
    g.AttendanceManager?.renderHistory?.();
    g.OperationsManager?.refreshConfigSelectors?.();
    g.OperationsManager?.render?.();
    g.ReportsManager?.render?.();
    g.App?.renderDashboard?.();
    g.App?.renderGroups?.();
  } catch (error) {
    console.error('UI refresh error after load:', error);
  }
}

async function applyRemoteSnapshot(snapshot: ReturnType<typeof readLocalSnapshot>) {
  const g = globalThis as Record<string, any>;
  suppressSchedule = true;
  try {
    const write = () => {
      localStorage.setItem(STORAGE_KEYS.students, JSON.stringify(snapshot.students));
      localStorage.setItem(STORAGE_KEYS.attendance, JSON.stringify(snapshot.attendance));
      localStorage.setItem(STORAGE_KEYS.operations, JSON.stringify(snapshot.operations));
      if (snapshot.settings && typeof snapshot.settings === 'object' && !Array.isArray(snapshot.settings)) {
        localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(snapshot.settings));
      }
    };
    if (g.DataRestoreRecovery?.withLock) {
      await g.DataRestoreRecovery.withLock(write);
    } else if (navigator.locks?.request) {
      await navigator.locks.request('cap-savoir-data-write', write);
    } else {
      write();
    }
    rerenderAll();
  } finally {
    suppressSchedule = false;
  }
}

async function pushNow(): Promise<{ ok: boolean; reason?: string }> {
  if (!currentUser) {
    syncStatus = 'signed-out';
    emitStatus();
    return { ok: false, reason: 'signed-out' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    writePendingFlag(true);
    syncStatus = 'pending';
    lastError = 'Réseau hors ligne : modifications locales conservées en attente de reconnexion.';
    emitStatus();
    return { ok: false, reason: 'offline' };
  }
  if (isSyncing) {
    pendingResync = true;
    writePendingFlag(true);
    return { ok: false, reason: 'busy' };
  }
  isSyncing = true;
  syncStatus = 'syncing';
  lastError = null;
  emitStatus();
  try {
    const token = await currentUser.getIdToken();
    const payload = readLocalSnapshot();
    const response = await fetch('/api/sync', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    (globalThis as Record<string, any>).AbidjanTime?.syncFromResponseHeader?.(response);
    if (!response.ok) {
      writePendingFlag(true);
      syncStatus = 'error';
      lastError = `Échec de synchronisation serveur (HTTP ${response.status}).`;
      console.warn('Unable to save snapshot:', response.status);
      return { ok: false, reason: `http-${response.status}` };
    }
    writePendingFlag(false);
    syncStatus = 'synced';
    lastSyncedAt = new Date().toISOString();
    lastError = null;
    return { ok: true };
  } catch (error) {
    writePendingFlag(true);
    syncStatus = typeof navigator !== 'undefined' && navigator.onLine === false ? 'pending' : 'error';
    lastError = 'Impossible de joindre le serveur : modifications conservées localement en attente.';
    console.warn('Error during background save:', error);
    return { ok: false, reason: 'network' };
  } finally {
    isSyncing = false;
    emitStatus();
    if (pendingResync) {
      pendingResync = false;
      void pushNow();
    }
  }
}

function scheduleSync() {
  if (suppressSchedule || !currentUser) return;
  writePendingFlag(true);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    syncStatus = 'pending';
    lastError = 'Hors ligne : sauvegarde locale effectuée, synchronisation en attente.';
    emitStatus();
    return;
  }
  syncStatus = 'pending';
  emitStatus();
  if (syncTimer !== null) {
    window.clearTimeout(syncTimer);
  }
  syncTimer = window.setTimeout(() => {
    syncTimer = null;
    void pushNow();
  }, 300);
}

async function hydrateFromServer(user: User) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    syncStatus = readPendingFlag() ? 'pending' : 'idle';
    emitStatus();
    return;
  }
  syncStatus = 'syncing';
  lastError = null;
  emitStatus();
  try {
    const token = await user.getIdToken();
    const response = await fetch('/api/sync', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    (globalThis as Record<string, any>).AbidjanTime?.syncFromResponseHeader?.(response);
    if (!response.ok) {
      syncStatus = 'error';
      lastError = `Lecture distante impossible (HTTP ${response.status}).`;
      emitStatus();
      return;
    }
    const remote = (await response.json()) as ReturnType<typeof readLocalSnapshot>;
    const local = readLocalSnapshot();
    if (readPendingFlag() && hasAnyData(local)) {
      await pushNow();
      return;
    }
    if (hasAnyData(remote)) {
      await applyRemoteSnapshot(remote);
      writePendingFlag(false);
      syncStatus = 'synced';
      lastSyncedAt = new Date().toISOString();
      lastError = null;
      emitStatus();
    } else if (hasAnyData(local)) {
      await pushNow();
    } else {
      syncStatus = 'idle';
      emitStatus();
    }
  } catch (error) {
    syncStatus = typeof navigator !== 'undefined' && navigator.onLine === false ? 'pending' : 'error';
    lastError = 'Impossible de charger les données distantes : affichage local conservé.';
    console.warn('Unable to load account records:', error);
    emitStatus();
  }
}

function getSyncBadgeText(): string {
  if (!currentUser) return '';
  if (syncStatus === 'syncing') return 'Sync…';
  if (syncStatus === 'pending') return 'En attente';
  if (syncStatus === 'error') return 'Sync échouée';
  if (syncStatus === 'synced') return 'Synchronisé';
  return '';
}

function renderAuthControls(user: User | null) {
  const containers = [
    document.getElementById('cloud-auth-desktop'),
    document.getElementById('cloud-auth-mobile'),
  ].filter((el): el is HTMLElement => Boolean(el));

  containers.forEach((container) => {
    container.replaceChildren();
    if (!user) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'button button-quiet cloud-auth-button';
      btn.textContent = 'Connexion Google';
      btn.addEventListener('click', async () => {
        try {
          await signInWithPopup(auth, googleProvider);
        } catch (error) {
          console.error('Sign-in cancelled or failed:', error);
        }
      });
      container.appendChild(btn);
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'cloud-auth-user';

    const label = document.createElement('span');
    label.className = 'cloud-auth-email';
    const badge = getSyncBadgeText();
    const baseLabel = user.email || user.displayName || 'Compte connecté';
    label.textContent = badge ? `${baseLabel} · ${badge}` : baseLabel;

    const logoutBtn = document.createElement('button');
    logoutBtn.type = 'button';
    logoutBtn.className = 'button button-quiet cloud-auth-button';
    logoutBtn.textContent = 'Déconnexion';
    logoutBtn.addEventListener('click', async () => {
      try {
        await signOut(auth);
      } catch (error) {
        console.error('Sign-out failed:', error);
      }
    });

    wrap.append(label, logoutBtn);
    container.appendChild(wrap);
  });
}

(globalThis as Record<string, unknown>).CloudSync = {
  scheduleSync,
  pushNow,
  getStatus,
};

window.addEventListener('online', () => {
  if (currentUser && (readPendingFlag() || pendingResync || syncStatus === 'pending' || syncStatus === 'error')) {
    void pushNow();
  } else {
    emitStatus();
  }
});

window.addEventListener('offline', () => {
  if (currentUser && readPendingFlag()) {
    syncStatus = 'pending';
  }
  emitStatus();
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (!user) {
    syncStatus = 'signed-out';
    lastError = null;
    emitStatus();
    return;
  }
  renderAuthControls(user);
  await hydrateFromServer(user);
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => renderAuthControls(currentUser));
} else {
  renderAuthControls(currentUser);
}
