import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { formatHeaderClock, syncServerTime } from '../core/abidjan-time.ts';
import { getAllAttendance } from '../core/attendance-store.ts';
import {
  canWrite,
  getStatus,
  initCloudSyncListeners,
  scheduleSync,
  subscribeCloudSync,
  subscribeRemoteDataApplied,
  type CloudSyncState,
} from '../core/cloud-sync.ts';
import { readRawLedger } from '../core/finance-engine.ts';
import { getSettings } from '../core/settings-store.ts';
import { DataRestoreRecovery, EMPTY_OPERATIONS } from '../core/storage-recovery.ts';
import {
  backfillMissingMatricules,
  getAllStudents,
} from '../core/students-store.ts';
import type {
  AppSettings,
  AttendanceSession,
  OperationsLedger,
  Student,
  SyncDomain,
} from '../core/types.ts';

export type AppView =
  | 'dashboard'
  | 'students'
  | 'groups'
  | 'attendance'
  | 'operations'
  | 'prospects'
  | 'reports'
  | 'settings';

export type OperationsSubTab =
  | 'overview'
  | 'payments'
  | 'billing'
  | 'closure'
  | 'cashbook'
  | 'refunds'
  | 'journal';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
}

export interface PromisePromptState {
  student: Student;
}

export interface ToastNotice {
  id: string;
  text: string;
  tone: 'success' | 'error' | 'info';
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface WorkspaceContextValue {
  view: AppView;
  setView: (view: AppView, options?: { subTab?: OperationsSubTab; filter?: string; studentId?: string }) => void;
  operationsTab: OperationsSubTab;
  setOperationsTab: (tab: OperationsSubTab) => void;
  viewFilterText: string;
  setViewFilterText: (text: string) => void;
  selectedStudentId: string | null;
  setSelectedStudentId: (id: string | null) => void;
  attendanceJump: { group: string; date: string } | null;
  setAttendanceJump: (jump: { group: string; date: string } | null) => void;
  globalSearchOpen: boolean;
  setGlobalSearchOpen: (open: boolean) => void;
  students: Student[];
  attendance: AttendanceSession[];
  ledger: OperationsLedger;
  settings: AppSettings;
  cloud: CloudSyncState;
  clockText: string;
  isOnline: boolean;
  recoveryError: string | null;
  recoveryNotice: string;
  dismissRecoveryNotice: () => void;
  notices: ToastNotice[];
  notify: (text: string, tone?: 'success' | 'error' | 'info') => void;
  dismissNotice: (id: string) => void;
  confirmDialog: (opts: ConfirmOptions) => Promise<boolean>;
  openPromiseModal: (student: Student) => void;
  refreshData: () => void;
  syncDomain: (domain: SyncDomain | 'all', fullRestore?: boolean) => void;
  canWriteDomain: (domain: SyncDomain) => boolean;
  canInstallPwa: boolean;
  isIosSafari: boolean;
  promptPwaInstall: () => Promise<void>;
  // Internal dialog state bindings
  activeConfirm: { opts: ConfirmOptions; resolve: (ok: boolean) => void } | null;
  resolveConfirm: (ok: boolean) => void;
  promiseTarget: Student | null;
  closePromiseModal: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [view, setViewState] = useState<AppView>('dashboard');
  const [operationsTab, setOperationsTab] = useState<OperationsSubTab>('overview');
  const [viewFilterText, setViewFilterText] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [attendanceJump, setAttendanceJump] = useState<{ group: string; date: string } | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [attendance, setAttendance] = useState<AttendanceSession[]>([]);
  const [ledger, setLedger] = useState<OperationsLedger>(EMPTY_OPERATIONS);
  const [settings, setSettings] = useState<AppSettings>(getSettings);
  const [cloud, setCloud] = useState<CloudSyncState>(getStatus);
  const [clockText, setClockText] = useState(() => formatHeaderClock());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const [notices, setNotices] = useState<ToastNotice[]>([]);

  const [activeConfirm, setActiveConfirm] = useState<{
    opts: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [promiseTarget, setPromiseTarget] = useState<Student | null>(null);

  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [canInstallPwa, setCanInstallPwa] = useState(false);

  const isIosSafari = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    return isIos && !isStandalone && /Safari/i.test(ua) && !/CriOS|FxiOS/i.test(ua);
  }, []);

  const refreshData = useCallback(() => {
    try {
      DataRestoreRecovery.assertReadable();
      setRecoveryError(null);
      setStudents(getAllStudents());
      setAttendance(getAllAttendance());
      const currentRole = getStatus().role;
      if (currentRole === 'enseignant') {
        setLedger(EMPTY_OPERATIONS());
      } else {
        setLedger(readRawLedger());
      }
      setSettings(getSettings());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur d’accès au stockage local.';
      setRecoveryError(msg);
    }
  }, []);

  const notify = useCallback((text: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setNotices((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setNotices((prev) => prev.filter((item) => item.id !== id));
    }, 5200);
  }, []);

  const dismissNotice = useCallback((id: string) => {
    setNotices((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const confirmDialog = useCallback((opts: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setActiveConfirm({ opts, resolve });
    });
  }, []);

  const resolveConfirm = useCallback(
    (ok: boolean) => {
      if (activeConfirm) {
        activeConfirm.resolve(ok);
        setActiveConfirm(null);
      }
    },
    [activeConfirm]
  );

  const openPromiseModal = useCallback((student: Student) => {
    setPromiseTarget(student);
  }, []);

  const closePromiseModal = useCallback(() => {
    setPromiseTarget(null);
  }, []);

  const setView = useCallback(
    (
      nextView: AppView,
      options?: { subTab?: OperationsSubTab; filter?: string; studentId?: string }
    ) => {
      const role = getStatus().role;
      if (role === 'enseignant' && ['operations', 'prospects', 'reports'].includes(nextView)) {
        setViewState('dashboard');
        return;
      }
      setViewState(nextView);
      if (options?.subTab) setOperationsTab(options.subTab);
      if (options?.filter !== undefined) setViewFilterText(options.filter);
      if (options?.studentId !== undefined) setSelectedStudentId(options.studentId);
    },
    []
  );

  const syncDomain = useCallback(
    (domain: SyncDomain | 'all', fullRestore = false) => {
      scheduleSync(domain, { fullRestore });
      refreshData();
    },
    [refreshData]
  );

  const canWriteDomain = useCallback((domain: SyncDomain) => canWrite(domain), []);

  useEffect(() => {
    let mounted = true;
    void DataRestoreRecovery.ready
      .then(async () => {
        if (!mounted) return;
        const notice = DataRestoreRecovery.consumeNotice();
        if (notice) setRecoveryNotice(notice);
        if (canWrite('students')) {
          const updated = await backfillMissingMatricules(() => scheduleSync('students'));
          if (updated > 0 && mounted) refreshData();
        }
        if (mounted) refreshData();
      })
      .catch((err) => {
        if (!mounted) return;
        setRecoveryError(err instanceof Error ? err.message : 'Récupération impossible.');
      });

    initCloudSyncListeners();
    const unsubCloud = subscribeCloudSync(() => {
      setCloud(getStatus());
    });
    const unsubData = subscribeRemoteDataApplied(() => {
      refreshData();
      setCloud(getStatus());
    });

    void syncServerTime().then(() => setClockText(formatHeaderClock()));
    const clockTimer = window.setInterval(() => {
      setClockText(formatHeaderClock());
    }, 15000);

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredPromptRef.current = e as BeforeInstallPromptEvent;
      setCanInstallPwa(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    return () => {
      mounted = false;
      unsubCloud();
      unsubData();
      window.clearInterval(clockTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, [refreshData]);

  const promptPwaInstall = useCallback(async () => {
    const prompt = deferredPromptRef.current;
    if (!prompt) return;
    await prompt.prompt();
    await prompt.userChoice;
    deferredPromptRef.current = null;
    setCanInstallPwa(false);
  }, []);

  const value: WorkspaceContextValue = {
    view,
    setView,
    operationsTab,
    setOperationsTab,
    viewFilterText,
    setViewFilterText,
    selectedStudentId,
    setSelectedStudentId,
    attendanceJump,
    setAttendanceJump,
    globalSearchOpen,
    setGlobalSearchOpen,
    students,
    attendance,
    ledger,
    settings,
    cloud,
    clockText,
    isOnline,
    recoveryError,
    recoveryNotice,
    dismissRecoveryNotice: () => setRecoveryNotice(''),
    notices,
    notify,
    dismissNotice,
    confirmDialog,
    openPromiseModal,
    refreshData,
    syncDomain,
    canWriteDomain,
    canInstallPwa,
    isIosSafari,
    promptPwaInstall,
    activeConfirm,
    resolveConfirm,
    promiseTarget,
    closePromiseModal,
  };

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
