import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  CalendarCheck,
  ChevronRight,
  CreditCard,
  Home,
  Layers,
  LogIn,
  LogOut,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Smartphone,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { todayDate } from '../core/abidjan-time.ts';
import { ROLE_LABELS, pushNow, signIn, signOutAccount } from '../core/cloud-sync.ts';
import { getCenterAlerts } from '../core/finance-engine.ts';
import { useWorkspace, type AppView } from '../context/WorkspaceContext.tsx';
import { BrandLogo } from './BrandLogo.tsx';

interface NavItem {
  id: AppView;
  label: string;
  shortDesc?: string;
  icon: React.ComponentType<{ className?: string }>;
  section: 'primary' | 'more';
  hideForTeacher?: boolean;
  tint?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Accueil', icon: Home, section: 'primary' },
  { id: 'students', label: 'Élèves', icon: Users, section: 'primary' },
  { id: 'attendance', label: 'Présences', icon: CalendarCheck, section: 'primary' },
  { id: 'operations', label: 'Finances', icon: CreditCard, section: 'primary', hideForTeacher: true },
  {
    id: 'groups',
    label: 'Groupes & séances',
    shortDesc: 'Salles, capacités, exceptions',
    icon: Layers,
    section: 'more',
    tint: 'bg-[#DCE8F0] text-[#172B46]',
  },
  {
    id: 'prospects',
    label: 'Prospects & admissions',
    shortDesc: 'Suivi & conversions',
    icon: UserPlus,
    section: 'more',
    hideForTeacher: true,
    tint: 'bg-[#E9E5F2] text-[#172B46]',
  },
  {
    id: 'reports',
    label: 'Rapports',
    shortDesc: 'Périodes & graphiques',
    icon: BarChart3,
    section: 'more',
    hideForTeacher: true,
    tint: 'bg-[#DCE8F0] text-[#27856F]',
  },
  {
    id: 'settings',
    label: 'Paramètres',
    shortDesc: 'Tarifs, équipe, sauvegardes',
    icon: Settings,
    section: 'more',
    tint: 'bg-[#E9E5F2] text-[#29445F]',
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    view,
    setView,
    students,
    attendance,
    ledger,
    settings,
    cloud,
    clockText,
    isOnline,
    recoveryError,
    recoveryNotice,
    dismissRecoveryNotice,
    notices,
    dismissNotice,
    setGlobalSearchOpen,
    setAttendanceJump,
    canInstallPwa,
    isIosSafari,
    promptPwaInstall,
    notify,
  } = useWorkspace();

  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);

  useEffect(() => {
    if (!mobileMoreOpen && !alertsDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMoreOpen(false);
        setAlertsDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMoreOpen, alertsDrawerOpen]);

  const isTeacher = cloud.role === 'enseignant';
  const visibleNav = NAV_ITEMS.filter((item) => !(isTeacher && item.hideForTeacher));
  const activeNav = visibleNav.find((n) => n.id === view) || visibleNav[0];
  const today = todayDate();

  const alerts = useMemo(
    () => getCenterAlerts(ledger, students, attendance, settings, today),
    [ledger, students, attendance, settings, today]
  );

  const alertCount = useMemo(() => {
    let count = alerts.unpointedToday.length;
    if (!isTeacher) {
      count += alerts.overdueStudents.length > 0 ? 1 : 0;
      count += alerts.j5Students.length > 0 ? 1 : 0;
      count += alerts.prospectsToFollowUp.length > 0 ? 1 : 0;
      count += alerts.unverifiedStudents.length > 0 ? 1 : 0;
      count += alerts.backupNeeded ? 1 : 0;
    }
    return count;
  }, [alerts, isTeacher]);

  const primaryAction = (() => {
    if (view === 'students') {
      return {
        label: 'Nouvel élève',
        onClick: () => window.dispatchEvent(new CustomEvent('cap-savoir:new-student')),
      };
    }
    if (view === 'operations' && !isTeacher) {
      return {
        label: 'Encaisser',
        onClick: () => window.dispatchEvent(new CustomEvent('cap-savoir:new-payment')),
      };
    }
    if (view === 'prospects' && !isTeacher) {
      return {
        label: 'Nouveau prospect',
        onClick: () => window.dispatchEvent(new CustomEvent('cap-savoir:new-prospect')),
      };
    }
    if (view === 'groups' && !isTeacher) {
      return {
        label: 'Nouveau groupe',
        onClick: () => window.dispatchEvent(new CustomEvent('cap-savoir:new-group')),
      };
    }
    if (view === 'settings' || view === 'reports' || view === 'groups') {
      return null;
    }
    return {
      label: "Prendre l'appel",
      onClick: () => setView('attendance'),
    };
  })();

  const handleAuthClick = async () => {
    try {
      if (cloud.signedIn) {
        await signOutAccount();
        notify('Déconnecté de l’espace partagé.', 'info');
      } else {
        await signIn();
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Connexion Google annulée.', 'error');
    }
  };

  const syncSummary = !cloud.signedIn
    ? 'Mode local'
    : cloud.status === 'syncing'
      ? 'Synchronisation…'
      : cloud.status === 'pending'
        ? 'En attente réseau'
        : cloud.status === 'error'
          ? 'Sync en erreur'
          : 'Synchronisé';

  return (
    <div className="min-h-screen bg-[#F5F4F0] text-[#172B46] flex flex-col lg:flex-row">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-[#172B46] focus:px-4 focus:py-2.5 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Aller au contenu principal
      </a>
      {/* Desktop Left Workspace Sidebar (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200/80 bg-white z-30">
        <div className="min-h-[68px] px-4 py-2.5 flex items-center border-b border-slate-100">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F28A45] rounded-xl py-0.5"
            aria-label="Retour à l’accueil CAP SAVOIR"
          >
            <BrandLogo
              variant="full"
              size="md"
              schoolName={settings.school.name || 'CAP SAVOIR'}
              subtitle="Manager"
            />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto" aria-label="Navigation principale">
          <div className="space-y-1">
            {visibleNav
              .filter((item) => item.section === 'primary')
              .map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setView(item.id)}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#172B46] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-[#F5F4F0] hover:text-[#172B46]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F28A45]' : ''}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
          </div>

          <div className="space-y-1 pt-3 border-t border-slate-100">
            <div className="px-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Gestion &amp; Outils
            </div>
            {visibleNav
              .filter((item) => item.section === 'more')
              .map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setView(item.id)}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#172B46] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-[#F5F4F0] hover:text-[#172B46]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F28A45]' : ''}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
          </div>
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3 text-xs bg-[#F5F4F0]/50">
          <div className="space-y-0.5">
            <div className="font-semibold text-[#172B46] truncate">
              {cloud.signedIn ? cloud.userEmail : 'Poste local non connecté'}
            </div>
            <div className="text-slate-500 flex items-center gap-1.5 truncate">
              <span>{cloud.role ? ROLE_LABELS[cloud.role] : 'Hors compte'}</span>
              <span aria-hidden="true">·</span>
              <span className={cloud.status === 'error' ? 'text-[#DC2626] font-medium' : ''}>
                {syncSummary}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleAuthClick}
              className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#172B46] hover:bg-slate-50 whitespace-nowrap"
            >
              {cloud.signedIn ? <LogOut className="w-3.5 h-3.5" /> : <LogIn className="w-3.5 h-3.5" />}
              <span>{cloud.signedIn ? 'Déconnexion' : 'Connexion Google'}</span>
            </button>
            {cloud.signedIn && (
              <button
                type="button"
                onClick={() => void pushNow()}
                title="Synchroniser maintenant"
                aria-label="Synchroniser maintenant"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${cloud.status === 'syncing' ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar: Mobile-First App Header (52px) + Desktop Breadcrumb */}
        <header className="sticky top-0 z-20 h-[52px] lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-3 sm:px-4 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {view === 'dashboard' ? (
              <div className="lg:hidden flex items-center min-w-0">
                <BrandLogo
                  variant="compact"
                  size="sm"
                  schoolName={settings.school.name || 'CAP SAVOIR'}
                  subtitle="Manager"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setView('dashboard')}
                className="lg:hidden min-h-[44px] min-w-[44px] -ml-1.5 inline-flex items-center justify-center rounded-xl text-[#172B46] hover:bg-[#F5F4F0]"
                aria-label="Retour à l’accueil"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}

            <div className="flex items-center gap-2 min-w-0 text-sm">
              <h1
                className={`font-bold text-[#172B46] truncate ${
                  view === 'dashboard' ? 'hidden lg:block text-base' : 'text-base'
                }`}
              >
                {activeNav.label}
              </h1>
              <span className="hidden xl:inline text-slate-300" aria-hidden="true">·</span>
              <span className="hidden xl:inline text-xs text-slate-500 tabular-nums whitespace-nowrap">
                {clockText}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setAlertsDrawerOpen(true)}
              className="relative min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200/80 bg-[#F5F4F0]/80 hover:bg-slate-100 text-[#172B46]"
              aria-label={`Alertes du centre (${alertCount})`}
            >
              <Bell className="w-4 h-4" />
              {alertCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold font-mono flex items-center justify-center tabular-nums">
                  {alertCount > 9 ? '9+' : alertCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              className="min-h-[44px] min-w-[44px] sm:min-w-0 sm:px-3 py-2 rounded-xl border border-slate-200/80 bg-[#F5F4F0]/80 hover:bg-slate-100 text-xs font-medium text-slate-600 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              aria-label="Rechercher"
            >
              <Search className="w-4 h-4 text-slate-500" />
              <span className="hidden sm:inline">Rechercher</span>
              <kbd className="hidden md:inline font-mono text-[10px] text-slate-400">⌘K</kbd>
            </button>

            {primaryAction && (!isTeacher || view !== 'attendance') && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className={`${
                  view === 'dashboard' ? 'hidden sm:inline-flex' : 'inline-flex'
                } min-h-[44px] px-3 sm:px-4 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-white text-xs sm:text-sm font-semibold items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors shadow-2xs`}
                aria-label={primaryAction.label}
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{primaryAction.label}</span>
              </button>
            )}
          </div>
        </header>

        {/* Honest Error / Offline / Recovery Banners */}
        <div className="px-4 lg:px-8 space-y-2 pt-3 empty:hidden">
          {recoveryError && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#DC2626]">
              <strong>Protection des données active :</strong> {recoveryError}
            </div>
          )}
          {recoveryNotice && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex items-center justify-between gap-3">
              <span>{recoveryNotice}</span>
              <button
                type="button"
                onClick={dismissRecoveryNotice}
                className="text-xs font-semibold underline shrink-0"
              >
                Compris
              </button>
            </div>
          )}
          {(!isOnline || (cloud.signedIn && (cloud.status === 'error' || cloud.status === 'pending'))) && (
            <div
              className={`rounded-2xl border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                !isOnline || cloud.status === 'pending'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-red-200 bg-red-50 text-[#DC2626]'
              }`}
            >
              <span>
                {!isOnline
                  ? 'Mode hors ligne : vos saisies sont sécurisées localement et seront synchronisées dès le retour du réseau.'
                  : cloud.lastError || 'Modifications locales en attente de synchronisation.'}
              </span>
              {isOnline && cloud.signedIn && (
                <button
                  type="button"
                  onClick={() => void pushNow()}
                  className="font-semibold underline whitespace-nowrap"
                >
                  Réessayer maintenant
                </button>
              )}
            </div>
          )}
        </div>

        {/* Toast Feedbacks */}
        {notices.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-20 lg:bottom-6 right-4 lg:right-8 z-50 space-y-2 max-w-sm w-[calc(100vw-2rem)]"
          >
            {notices.map((n) => (
              <div
                key={n.id}
                className={`rounded-2xl border px-4 py-3 text-sm shadow-lg flex items-center justify-between gap-3 bg-white ${
                  n.tone === 'error'
                    ? 'border-red-300 text-[#DC2626]'
                    : n.tone === 'success'
                      ? 'border-[#27856F]/40 text-[#27856F]'
                      : 'border-slate-200 text-[#172B46]'
                }`}
              >
                <span className="font-medium">{n.text}</span>
                <button
                  type="button"
                  onClick={() => dismissNotice(n.id)}
                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-50 shrink-0"
                  aria-label="Fermer la notification"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Main Viewport */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 px-4 lg:px-8 py-5 pb-24 lg:pb-10 max-w-7xl w-full mx-auto focus:outline-none"
        >
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (56px, total sticky mobile chrome <= 15% of viewport) */}
      <nav
        aria-label="Navigation mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/80 grid grid-cols-5 h-14 pb-safe"
      >
        {[
          { id: 'dashboard' as AppView, label: 'Accueil', icon: Home },
          { id: 'students' as AppView, label: 'Élèves', icon: Users },
          { id: 'attendance' as AppView, label: 'Présences', icon: CalendarCheck },
          ...(!isTeacher
            ? [{ id: 'operations' as AppView, label: 'Finances', icon: CreditCard }]
            : [{ id: 'groups' as AppView, label: 'Groupes', icon: Layers }]),
        ].map((tab) => {
          const Icon = tab.icon;
          const active = view === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                setMobileMoreOpen(false);
                setView(tab.id);
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold whitespace-nowrap ${
                active ? 'text-[#F28A45]' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-expanded={mobileMoreOpen}
          onClick={() => setMobileMoreOpen(true)}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold whitespace-nowrap ${
            ['groups', 'prospects', 'reports', 'settings'].includes(view) && !(isTeacher && view === 'groups')
              ? 'text-[#F28A45]'
              : 'text-slate-500'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          <span>Plus</span>
        </button>
      </nav>

      {/* Mobile "Plus" Bottom Sheet Drawer */}
      {mobileMoreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-[#172B46]/50 backdrop-blur-xs flex items-end sm:items-center justify-center"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menu complémentaire"
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-4 border-t border-slate-200 max-h-[85vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <BrandLogo
                  variant="full"
                  size="sm"
                  schoolName={settings.school.name || 'CAP SAVOIR'}
                  subtitle="Manager"
                />
                <div className="text-[11px] text-slate-500 tabular-nums pl-0.5">
                  {settings.school.location} · {clockText}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-[#F5F4F0]"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setMobileMoreOpen(false);
                setGlobalSearchOpen(true);
              }}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl bg-[#F5F4F0] text-left flex items-center gap-2.5 text-xs font-medium text-slate-600"
            >
              <Search className="w-4 h-4 text-slate-400" />
              <span className="flex-1 truncate">Rechercher élève, reçu DIG-…, réf…</span>
            </button>

            <div className="grid grid-cols-2 gap-3">
              {visibleNav
                .filter((item) => item.section === 'more')
                .map((item) => {
                  const Icon = item.icon;
                  const active = view === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        setView(item.id);
                        setMobileMoreOpen(false);
                      }}
                      className={`min-h-[84px] p-3.5 rounded-2xl border text-left flex flex-col justify-between gap-2 transition-colors ${
                        active
                          ? 'border-[#172B46] bg-[#172B46] text-white'
                          : 'border-slate-200/80 bg-white text-[#172B46] hover:bg-[#F5F4F0]'
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-xl inline-flex items-center justify-center ${
                          active ? 'bg-white/15 text-[#F28A45]' : item.tint || 'bg-[#DCE8F0] text-[#172B46]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <div>
                        <div className="text-xs font-bold leading-snug">{item.label}</div>
                        {item.shortDesc && (
                          <div className={`text-[11px] mt-0.5 truncate ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                            {item.shortDesc}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
            </div>

            {canInstallPwa && (
              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  void promptPwaInstall();
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl border border-[#F28A45]/40 bg-orange-50/70 text-[#172B46] flex items-center justify-between gap-3 text-xs font-semibold"
              >
                <span className="inline-flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#F28A45]" />
                  <span>Installer CAP SAVOIR sur l’écran d’accueil</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#F28A45] shrink-0" />
              </button>
            )}

            {!canInstallPwa && isIosSafari && (
              <div className="rounded-2xl border border-slate-200 bg-[#F5F4F0]/70 px-3.5 py-2.5 text-[11px] text-slate-600 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#172B46] shrink-0" />
                <span>Sur iPhone/iPad : touchez Partager puis « Sur l’écran d’accueil ».</span>
              </div>
            )}

            <div className="rounded-2xl bg-[#172B46] text-white p-4 flex items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                <div className="font-semibold truncate">
                  {cloud.signedIn ? cloud.userEmail : 'Mode local hors ligne'}
                </div>
                <div className="text-slate-300 mt-0.5">
                  {cloud.role ? ROLE_LABELS[cloud.role] : 'Non connecté'} · {syncSummary}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {cloud.signedIn && (
                  <button
                    type="button"
                    onClick={() => void pushNow()}
                    className="min-h-[44px] min-w-[44px] rounded-xl bg-white/10 hover:bg-white/20 inline-flex items-center justify-center"
                    aria-label="Synchroniser"
                  >
                    <RefreshCw className={`w-4 h-4 ${cloud.status === 'syncing' ? 'animate-spin' : ''}`} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleAuthClick()}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-xs font-semibold text-white whitespace-nowrap"
                >
                  {cloud.signedIn ? 'Déconnexion' : 'Connexion Google'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Operational Alerts Drawer */}
      {alertsDrawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#172B46]/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setAlertsDrawerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="alerts-drawer-title"
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-safe space-y-4 max-h-[82vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#F28A45]" />
                <h3 id="alerts-drawer-title" className="text-base font-bold text-[#172B46]">
                  Alertes du centre ({alertCount})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAlertsDrawerOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-[#F5F4F0]"
                aria-label="Fermer les alertes"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {alertCount === 0 ? (
              <div className="rounded-2xl bg-[#F5F4F0] p-6 text-center text-xs text-slate-600">
                Aucune alerte prioritaire aujourd’hui. Tout est à jour.
              </div>
            ) : (
              <div className="space-y-2.5">
                {alerts.unpointedToday.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setAlertsDrawerOpen(false);
                      setAttendanceJump({ group: g.name, date: today });
                      setView('attendance');
                    }}
                    className="w-full min-h-[52px] p-3.5 rounded-2xl border border-slate-200 bg-white hover:bg-[#F5F4F0] flex items-center justify-between gap-3 text-left"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#172B46]">
                        ◷ Appel à faire — {g.name}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {g.hours} · {g.room || 'Salle 1'}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))}

                {!isTeacher && alerts.overdueStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAlertsDrawerOpen(false);
                      setView('operations', { subTab: 'billing' });
                    }}
                    className="w-full min-h-[52px] p-3.5 rounded-2xl border border-red-200 bg-red-50/50 flex items-center justify-between gap-3 text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-[#DC2626]">
                          {alerts.overdueStudents.length} élève(s) en retard de paiement
                        </div>
                        <div className="text-[11px] text-slate-600">Ouvrir Échéances &amp; impayés</div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                )}

                {!isTeacher && alerts.j5Students.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAlertsDrawerOpen(false);
                      setView('operations', { subTab: 'billing' });
                    }}
                    className="w-full min-h-[52px] p-3.5 rounded-2xl border border-amber-200 bg-amber-50/60 flex items-center justify-between gap-3 text-left"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#D97706]">
                        ◷ {alerts.j5Students.length} échéance(s) arrivant à J-5
                      </div>
                      <div className="text-[11px] text-slate-600">Préparer les relances WhatsApp</div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                )}

                {!isTeacher && alerts.unverifiedStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAlertsDrawerOpen(false);
                      setView('operations', { subTab: 'billing' });
                    }}
                    className="w-full min-h-[52px] p-3.5 rounded-2xl border border-slate-200 bg-[#E9E5F2]/50 flex items-center justify-between gap-3 text-left"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#172B46]">
                        {alerts.unverifiedStudents.length} ancien(s) élève(s) à régulariser
                      </div>
                      <div className="text-[11px] text-slate-600">Vérification du cahier papier requise</div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                )}

                {!isTeacher && alerts.prospectsToFollowUp.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAlertsDrawerOpen(false);
                      setView('prospects');
                    }}
                    className="w-full min-h-[52px] p-3.5 rounded-2xl border border-slate-200 bg-[#DCE8F0]/50 flex items-center justify-between gap-3 text-left"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#172B46]">
                        {alerts.prospectsToFollowUp.length} prospect(s) à relancer
                      </div>
                      <div className="text-[11px] text-slate-600">Ouvrir le suivi des admissions</div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                )}

                {!isTeacher && alerts.backupNeeded && (
                  <button
                    type="button"
                    onClick={() => {
                      setAlertsDrawerOpen(false);
                      setView('settings');
                    }}
                    className="w-full min-h-[52px] p-3.5 rounded-2xl border border-amber-200 bg-white flex items-center justify-between gap-3 text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-[#172B46]">
                          Sauvegarde JSON recommandée
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {alerts.daysSinceBackup !== null
                            ? `Dernier export il y a ${alerts.daysSinceBackup} jour(s)`
                            : 'Aucun export récent enregistré'}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
