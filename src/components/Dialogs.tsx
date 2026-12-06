import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarCheck,
  CreditCard,
  Search,
  Settings,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { todayDate } from '../core/abidjan-time.ts';
import { queryGlobalSearch } from '../core/global-search.ts';
import { setStudentPaymentPromise } from '../core/students-store.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

export function ConfirmModal() {
  const { activeConfirm, resolveConfirm } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (activeConfirm && !dialog.open) {
      dialog.showModal();
    } else if (!activeConfirm && dialog.open) {
      dialog.close();
    }
  }, [activeConfirm]);

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        resolveConfirm(false);
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) resolveConfirm(false);
      }}
      className="m-auto w-[min(440px,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-6 text-[#172B46] shadow-2xl"
    >
      {activeConfirm && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-[#172B46]">
              {activeConfirm.opts.title}
            </h3>
            <p className="text-sm leading-relaxed text-slate-600">
              {activeConfirm.opts.message}
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => resolveConfirm(false)}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-[#F5F4F0] whitespace-nowrap shrink-0"
            >
              {activeConfirm.opts.cancelLabel || 'Annuler'}
            </button>
            <button
              type="button"
              onClick={() => resolveConfirm(true)}
              className={`min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-colors ${
                activeConfirm.opts.tone === 'danger'
                  ? 'bg-[#DC2626] hover:bg-red-700'
                  : 'bg-[#F28A45] hover:bg-[#e17934]'
              }`}
            >
              {activeConfirm.opts.confirmLabel || 'Confirmer'}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export function PaymentPromiseModal() {
  const { promiseTarget, closePromiseModal, cloud, syncDomain, notify } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(todayDate());
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (promiseTarget) {
      setDate(promiseTarget.paymentPromiseDate || todayDate());
      setNote(promiseTarget.paymentPromiseNote || '');
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [promiseTarget]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promiseTarget) return;
    setSaving(true);
    try {
      await setStudentPaymentPromise(
        promiseTarget.id,
        date,
        note,
        cloud.userEmail || undefined,
        () => syncDomain('students')
      );
      notify(
        date
          ? `Promesse de paiement enregistrée pour ${promiseTarget.name}.`
          : `Promesse de paiement effacée pour ${promiseTarget.name}.`,
        'success'
      );
      closePromiseModal();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    if (!promiseTarget) return;
    setSaving(true);
    try {
      await setStudentPaymentPromise(
        promiseTarget.id,
        '',
        '',
        cloud.userEmail || undefined,
        () => syncDomain('students')
      );
      notify(`Promesse supprimée pour ${promiseTarget.name}.`, 'info');
      closePromiseModal();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur lors de la suppression.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        closePromiseModal();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) closePromiseModal();
      }}
      className="m-auto w-[min(460px,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-6 text-[#172B46] shadow-2xl"
    >
      {promiseTarget && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-[#172B46]">
                Promesse de paiement — {promiseTarget.name}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {promiseTarget.level} · {promiseTarget.group}
              </p>
            </div>
            <button
              type="button"
              onClick={closePromiseModal}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-[#F5F4F0]"
              aria-label="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">Date promise (JJ-MM-AAAA)</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#F28A45] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700">Note de suivi (optionnelle)</span>
              <input
                type="text"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex. Paiement Wave prévu après salaire"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#F28A45] focus:outline-none"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {promiseTarget.paymentPromiseDate ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleClear}
                className="min-h-[44px] rounded-xl px-3 py-2 text-xs font-semibold text-[#DC2626] hover:bg-red-50 whitespace-nowrap"
              >
                Effacer la promesse
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={closePromiseModal}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-[#F5F4F0] whitespace-nowrap"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] rounded-xl bg-[#F28A45] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e17934] disabled:opacity-60 whitespace-nowrap"
              >
                {saving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </form>
      )}
    </dialog>
  );
}

export function GlobalSearchDialog() {
  const { globalSearchOpen, setGlobalSearchOpen, setView, cloud } = useWorkspace();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (globalSearchOpen) {
      if (!dialog.open) dialog.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (dialog.open) {
      dialog.close();
      setQuery('');
    }
  }, [globalSearchOpen]);

  const includeFinance = cloud.role !== 'enseignant';
  const results = query.trim() ? queryGlobalSearch(query, includeFinance) : [];

  const quickCommands = [
    {
      id: 'attendance',
      label: "Prendre l'appel",
      hint: 'Feuille du jour',
      icon: CalendarCheck,
      action: () => setView('attendance'),
    },
    {
      id: 'new-student',
      label: 'Inscrire un élève',
      hint: 'Fiche & matricule',
      icon: Users,
      action: () => {
        setView('students');
        setTimeout(() => window.dispatchEvent(new CustomEvent('cap-savoir:new-student')), 40);
      },
    },
    ...(includeFinance
      ? [
          {
            id: 'new-payment',
            label: 'Encaisser un paiement',
            hint: 'Reçu double souche',
            icon: CreditCard,
            action: () => setView('operations', { subTab: 'payments' }),
          },
          {
            id: 'prospects',
            label: 'Suivi des prospects',
            hint: 'Admissions',
            icon: UserPlus,
            action: () => setView('prospects'),
          },
          {
            id: 'reports',
            label: 'Rapports & pilotage',
            hint: 'Tendances et impayés',
            icon: BarChart3,
            action: () => setView('reports'),
          },
        ]
      : []),
    {
      id: 'settings',
      label: 'Paramètres & tarifs',
      hint: 'Centre et sauvegardes',
      icon: Settings,
      action: () => setView('settings'),
    },
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-label="Recherche rapide CAP SAVOIR"
      onCancel={(e) => {
        e.preventDefault();
        setGlobalSearchOpen(false);
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) setGlobalSearchOpen(false);
      }}
      className="m-auto w-[min(640px,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-0 text-[#172B46] shadow-2xl overflow-hidden"
    >
      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 bg-[#F5F4F0]/50">
        <Search className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher élève, matricule, tél., groupe, reçu DIG-…, réf. Wave/OM…"
          className="w-full min-h-[36px] text-sm text-[#172B46] bg-transparent placeholder:text-slate-400 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setGlobalSearchOpen(false)}
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-white"
          aria-label="Fermer la recherche"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100">
        {!query.trim() ? (
          <div className="p-4 space-y-3">
            <p className="text-xs text-slate-500 px-1">
              Saisissez un nom d’élève, matricule, téléphone, reçu ou référence opérateur — ou accédez directement :
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {quickCommands.map((cmd) => {
                const Icon = cmd.icon;
                return (
                  <button
                    key={cmd.id}
                    type="button"
                    onClick={() => {
                      setGlobalSearchOpen(false);
                      cmd.action();
                    }}
                    className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-200/80 bg-[#F5F4F0]/50 hover:bg-[#DCE8F0]/40 hover:border-[#F28A45] text-left flex items-center gap-3 transition-colors"
                  >
                    <span className="w-8 h-8 rounded-lg bg-white border border-slate-200/70 inline-flex items-center justify-center shrink-0 text-[#172B46]">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#172B46] truncate">{cmd.label}</div>
                      <div className="text-[11px] text-slate-500 truncate">{cmd.hint}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : results.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm text-slate-600">
              Aucun résultat trouvé pour « {query.trim()} ».
            </p>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] hover:bg-[#F5F4F0]"
            >
              Effacer la recherche
            </button>
          </div>
        ) : (
          results.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setGlobalSearchOpen(false);
                if (item.view === 'students') {
                  setView('students', { studentId: item.targetId });
                } else if (item.view === 'operations') {
                  setView('operations', {
                    subTab: (item.subTab as 'journal') || 'journal',
                    filter: item.searchFilter || '',
                  });
                } else if (item.view === 'prospects') {
                  setView('prospects', { filter: item.searchFilter || '' });
                } else {
                  setView(item.view);
                }
              }}
              className="w-full min-h-[56px] text-left px-4 py-3 hover:bg-[#F5F4F0] transition-colors flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#172B46] truncate">{item.title}</div>
                <div className="text-xs text-slate-500 truncate mt-0.5">{item.subtitle}</div>
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap shrink-0">
                {item.type}
              </span>
            </button>
          ))
        )}
      </div>
    </dialog>
  );
}
