import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Download,
  Layers,
  MessageCircle,
  Printer,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { formatDate, formatMoney, todayDate } from '../core/abidjan-time.ts';
import {
  MOBILE_METHODS,
  PAYMENT_CHANNELS,
  applyCredit,
  buildOverdueReminderWhatsAppUrl,
  buildPaymentWhatsAppUrl,
  computeCashClosure,
  computeTreasuryOverview,
  downloadTextFile,
  getChargeBalance,
  getCreditRemaining,
  getReminders,
  markReceiptPrinted,
  prepareCharges,
  reconcileLegacyStudent,
  recordExpense,
  recordInflow,
  recordPayment,
  recordRefund,
  softDeleteOperation,
} from '../core/finance-engine.ts';
import {
  buildCashClosurePrintHtml,
  buildOfficialReceiptHtml,
  buildOverdueListPrintHtml,
  printHtmlViaIframe,
} from '../core/receipt-printer.ts';
import { buildOverdueCsv } from '../core/reports-engine.ts';
import { getStudentMatricule } from '../core/students-store.ts';
import type { Payment } from '../core/types.ts';
import { BrandLogo } from '../components/BrandLogo.tsx';
import { useWorkspace, type OperationsSubTab } from '../context/WorkspaceContext.tsx';

type SpaceTab = 'overview' | 'payments' | 'billing' | 'cashbook' | 'closure';

const CHANNEL_SHORT_LABEL: Record<string, string> = {
  'Espèces': 'Espèces',
  Wave: 'Wave',
  'Orange Money': 'Orange',
  'MTN Mobile Money': 'MTN',
  'Moov Money': 'Moov',
};

export function OperationsView() {
  const {
    students,
    ledger,
    settings,
    cloud,
    operationsTab,
    setOperationsTab,
    viewFilterText,
    setViewFilterText,
    syncDomain,
    canWriteDomain,
    confirmDialog,
    openPromiseModal,
    notify,
  } = useWorkspace();

  const canWriteOps = canWriteDomain('operations');

  const activeSpace: SpaceTab =
    operationsTab === 'refunds'
      ? 'overview'
      : operationsTab === 'journal'
        ? 'closure'
        : operationsTab;
  const [showAdjustments, setShowAdjustments] = useState(operationsTab === 'refunds');

  useEffect(() => {
    if (operationsTab === 'refunds') setShowAdjustments(true);
  }, [operationsTab]);

  // Payment form state
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStuId, setSelectedStuId] = useState('');
  const [selectedChargeId, setSelectedChargeId] = useState('');
  const [multiMode, setMultiMode] = useState(false);
  const [allocMap, setAllocMap] = useState<Record<string, string>>({});
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayDate());
  const [payMethod, setPayMethod] = useState<string>('Espèces');
  const [payRef, setPayRef] = useState('');
  const [payPaperReceipt, setPayPaperReceipt] = useState('');
  const [payReceiptVerified, setPayReceiptVerified] = useState(false);
  const [lastSavedPayment, setLastSavedPayment] = useState<Payment | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Billing / Overdue filter state
  const [billingFilter, setBillingFilter] = useState<'all' | 'overdue' | 'j5' | 'upcoming'>('all');
  const [reconcileDrafts, setReconcileDrafts] = useState<
    Record<string, { regStatus: 'paid' | 'exempted'; openingBalance: string; evidence: string; verified: boolean }>
  >({});

  // Closure state
  const [closurePeriod, setClosurePeriod] = useState<'today' | 'month' | 'all' | 'custom'>('today');
  const [closureStart, setClosureStart] = useState(todayDate());
  const [closureEnd, setClosureEnd] = useState(todayDate());

  // Cashbook (expense / inflow) state
  const [expLabel, setExpLabel] = useState('');
  const [expCategory, setExpCategory] = useState('Fournitures');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayDate());
  const [expMethod, setExpMethod] = useState<string>('Espèces');
  const [expRef, setExpRef] = useState('');

  const [infLabel, setInfLabel] = useState('');
  const [infSource, setInfSource] = useState<string>('Espèces');
  const [infAmount, setInfAmount] = useState('');
  const [infDate, setInfDate] = useState(todayDate());
  const [infRef, setInfRef] = useState('');
  const [cashbookMode, setCashbookMode] = useState<'expense' | 'inflow'>('expense');
  const [cashbookSearch, setCashbookSearch] = useState('');

  // Refund & credit state
  const [adjustmentMode, setAdjustmentMode] = useState<'refund' | 'credit'>('refund');
  const [refPaymentId, setRefPaymentId] = useState('');
  const [refAmount, setRefAmount] = useState('');
  const [refDate, setRefDate] = useState(todayDate());
  const [refMethod, setRefMethod] = useState<string>('Espèces');
  const [refReference, setRefReference] = useState('');
  const [refReason, setRefReason] = useState('');

  const [credId, setCredId] = useState('');
  const [credChargeId, setCredChargeId] = useState('');
  const [credAmount, setCredAmount] = useState('');

  // Journal search
  const [journalSearch, setJournalSearch] = useState('');

  useEffect(() => {
    if (viewFilterText) {
      if (operationsTab === 'journal' || operationsTab === 'closure') {
        setJournalSearch(viewFilterText);
      } else {
        setStudentSearch(viewFilterText);
      }
      setViewFilterText('');
    }
  }, [viewFilterText, operationsTab, setViewFilterText]);

  useEffect(() => {
    const handler = () => setOperationsTab('payments');
    window.addEventListener('cap-savoir:new-payment', handler);
    return () => window.removeEventListener('cap-savoir:new-payment', handler);
  }, [setOperationsTab]);

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => !s.archived)
        .sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [students]
  );

  const matchingPaymentStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return activeStudents;
    return activeStudents.filter((s) =>
      [getStudentMatricule(s), s.name, s.parent, s.phone, s.neighborhood || '', s.level, s.group]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [activeStudents, studentSearch]);

  useEffect(() => {
    if (!selectedStuId && matchingPaymentStudents.length > 0) {
      setSelectedStuId(matchingPaymentStudents[0].id);
    } else if (
      selectedStuId &&
      matchingPaymentStudents.length > 0 &&
      !matchingPaymentStudents.some((s) => s.id === selectedStuId)
    ) {
      setSelectedStuId(matchingPaymentStudents[0].id);
    }
  }, [matchingPaymentStudents, selectedStuId]);

  useEffect(() => {
    setAllocMap({});
  }, [selectedStuId]);

  const openChargesForSelected = useMemo(() => {
    if (!selectedStuId) return [];
    return ledger.charges
      .filter((c) => c.studentId === selectedStuId)
      .map((c) => ({ charge: c, balance: getChargeBalance(c, ledger) }))
      .filter((item) => item.balance > 0)
      .sort((a, b) => a.charge.dueDate.localeCompare(b.charge.dueDate));
  }, [selectedStuId, ledger]);

  useEffect(() => {
    if (openChargesForSelected.length > 0) {
      if (!openChargesForSelected.some((x) => x.charge.id === selectedChargeId)) {
        setSelectedChargeId(openChargesForSelected[0].charge.id);
      }
    } else {
      setSelectedChargeId('');
    }
  }, [openChargesForSelected, selectedChargeId]);

  const selectedChargeItem = openChargesForSelected.find(
    (x) => x.charge.id === selectedChargeId
  );

  const totalOpenForSelected = useMemo(
    () => openChargesForSelected.reduce((sum, x) => sum + x.balance, 0),
    [openChargesForSelected]
  );

  const multiAllocTotal = useMemo(() => {
    return openChargesForSelected.reduce((sum, item) => {
      const val = Math.max(0, Math.round(Number(allocMap[item.charge.id] || 0)));
      return sum + (Number.isFinite(val) ? val : 0);
    }, 0);
  }, [openChargesForSelected, allocMap]);

  const treasury = useMemo(
    () => computeTreasuryOverview(ledger, settings),
    [ledger, settings]
  );

  const allTimeClosure = useMemo(
    () => computeCashClosure(ledger, 'all'),
    [ledger]
  );

  const reminders = useMemo(
    () => getReminders(ledger, students),
    [ledger, students]
  );

  const remindersStats = useMemo(() => {
    let overdue = 0;
    let j5 = 0;
    let total = 0;
    for (const r of reminders) {
      overdue += r.dueNow;
      j5 += r.dueSoonJ5;
      total += r.totalDue;
    }
    return { overdue, j5, total };
  }, [reminders]);

  const filteredReminders = useMemo(() => {
    if (billingFilter === 'overdue') return reminders.filter((r) => r.dueNow > 0);
    if (billingFilter === 'j5') return reminders.filter((r) => r.dueSoonJ5 > 0);
    if (billingFilter === 'upcoming') return reminders.filter((r) => r.dueNow === 0 && r.upcoming > 0);
    return reminders;
  }, [reminders, billingFilter]);

  const unverifiedLegacy = useMemo(
    () =>
      activeStudents.filter(
        (s) =>
          s.billingHistoryVerified === false &&
          !ledger.billingBaselines.some((b) => b.studentId === s.id)
      ),
    [activeStudents, ledger.billingBaselines]
  );

  const closureReport = useMemo(
    () =>
      computeCashClosure(
        ledger,
        closurePeriod === 'custom' ? { start: closureStart, end: closureEnd } : closurePeriod
      ),
    [ledger, closurePeriod, closureStart, closureEnd]
  );

  const openCredits = useMemo(
    () =>
      ledger.credits
        .map((c) => ({ credit: c, remaining: getCreditRemaining(c, ledger) }))
        .filter((item) => item.remaining > 0),
    [ledger]
  );

  const selectedCreditObj = openCredits.find((c) => c.credit.id === credId)?.credit || null;
  const openChargesForCredit = useMemo(() => {
    if (!selectedCreditObj) return [];
    return ledger.charges
      .filter((c) => c.studentId === selectedCreditObj.studentId)
      .map((c) => ({ charge: c, balance: getChargeBalance(c, ledger) }))
      .filter((x) => x.balance > 0);
  }, [selectedCreditObj, ledger]);

  const handlePrintReceipt = async (payment: Payment) => {
    const isDuplicate = Number(payment.receiptPrintCount || 0) >= 1;
    const updated = await markReceiptPrinted(payment.id, () => syncDomain('operations'));
    const target = updated || payment;
    if (lastSavedPayment?.id === payment.id) {
      setLastSavedPayment(target);
    }
    const student = students.find((s) => s.id === target.studentId) || null;
    const charge = ledger.charges.find((c) => c.id === target.chargeId) || null;
    const html = buildOfficialReceiptHtml({ payment: target, charge, student, isDuplicate });
    printHtmlViaIframe(html);
  };

  const handlePrepareCharges = async () => {
    try {
      const res = await prepareCharges(() => syncDomain('operations'));
      notify(
        res.created > 0
          ? `${res.created} échéance(s) mensuelle(s) préparée(s).`
          : 'Toutes les échéances à ce jour sont déjà à jour.',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Préparation impossible.', 'error');
    }
  };

  const handleToggleMultiCharge = (chargeId: string, balance: number) => {
    setAllocMap((prev) => {
      const next = { ...prev };
      if (next[chargeId] !== undefined && Number(next[chargeId]) > 0) {
        delete next[chargeId];
      } else {
        next[chargeId] = String(balance);
      }
      const sum = openChargesForSelected.reduce((acc, item) => {
        const val = Math.max(0, Math.round(Number(next[item.charge.id] || 0)));
        return acc + (Number.isFinite(val) ? val : 0);
      }, 0);
      if (sum > 0) setPayAmount(String(sum));
      return next;
    });
  };

  const handleFillAllOpenCharges = () => {
    const next: Record<string, string> = {};
    for (const item of openChargesForSelected) {
      next[item.charge.id] = String(item.balance);
    }
    setAllocMap(next);
    setPayAmount(String(totalOpenForSelected));
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWriteOps) return;

    const explicitAllocs = multiMode
      ? openChargesForSelected
          .map((item) => ({
            chargeId: item.charge.id,
            amount: Math.round(Number(allocMap[item.charge.id] || 0)),
          }))
          .filter((a) => Number.isFinite(a.amount) && a.amount > 0)
      : [];

    if (multiMode && explicitAllocs.length === 0) {
      notify('Sélectionnez au moins une échéance dans la ventilation.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const { payment } = await recordPayment(
        {
          studentId: selectedStuId,
          ...(multiMode ? { allocations: explicitAllocs } : { chargeId: selectedChargeId }),
          amount: Number(payAmount),
          date: payDate,
          method: payMethod,
          reference: payRef,
          paperReceipt: payPaperReceipt,
          receiptVerified: payReceiptVerified,
        },
        cloud.userEmail || undefined,
        () => syncDomain('operations')
      );
      setLastSavedPayment(payment);
      setPayAmount('');
      setAllocMap({});
      setPayRef('');
      setPayPaperReceipt('');
      setPayReceiptVerified(false);
      notify(`Encaissement ${formatMoney(payment.amount)} enregistré (DIG-${payment.id.slice(0, 8)}).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Encaissement impossible.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReconcile = async (stuId: string) => {
    const draft = reconcileDrafts[stuId] || {
      regStatus: 'paid',
      openingBalance: '0',
      evidence: '',
      verified: false,
    };
    if (!draft.verified) {
      notify('Cochez la confirmation de vérification du cahier papier.', 'error');
      return;
    }
    try {
      await reconcileLegacyStudent(
        {
          studentId: stuId,
          registrationStatus: draft.regStatus,
          openingBalance: Number(draft.openingBalance || 0),
          evidence: draft.evidence,
        },
        () => syncDomain('all')
      );
      notify('Situation historique régularisée.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Régularisation impossible.', 'error');
    }
  };

  const handleSoftDelete = async (
    collection: 'payments' | 'expenses' | 'inflows' | 'refunds',
    id: string,
    label: string
  ) => {
    const ok = await confirmDialog({
      title: 'Supprimer cette écriture',
      message: `Supprimer « ${label} » ? Cette suppression sera propagée à toute l’équipe.`,
      confirmLabel: 'Supprimer',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await softDeleteOperation(collection, id, () => syncDomain('operations'));
      notify('Écriture supprimée et synchronisée.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Suppression impossible.', 'error');
    }
  };

  const cashbookEntries = useMemo(() => {
    const rows = [
      ...ledger.expenses.map((e) => ({
        id: e.id,
        collection: 'expenses' as const,
        kind: 'Dépense',
        date: e.date,
        label: e.label,
        meta: [e.category, e.method, e.reference ? `Réf. ${e.reference}` : '', e.createdByEmail ? `par ${e.createdByEmail}` : '']
          .filter(Boolean)
          .join(' · '),
        amount: e.amount,
        sign: '-' as const,
      })),
      ...ledger.inflows.map((i) => ({
        id: i.id,
        collection: 'inflows' as const,
        kind: 'Autre recette',
        date: i.date,
        label: i.label,
        meta: [i.source, i.reference ? `Réf. ${i.reference}` : '', i.createdByEmail ? `par ${i.createdByEmail}` : '']
          .filter(Boolean)
          .join(' · '),
        amount: i.amount,
        sign: '+' as const,
      })),
    ].sort((a, b) => b.date.localeCompare(a.date));

    const q = cashbookSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.kind, r.label, r.meta, r.date].join(' ').toLowerCase().includes(q));
  }, [ledger.expenses, ledger.inflows, cashbookSearch]);

  const journalRows = useMemo(() => {
    const rows = [
      ...ledger.payments.map((p) => ({
        id: p.id,
        collection: 'payments' as const,
        date: p.date,
        type: 'Encaissement',
        title: `${p.studentName} · ${p.method}`,
        detail: [
          `DIG-${p.id.slice(0, 8)}`,
          p.allocations && p.allocations.length > 1 ? `${p.allocations.length} échéances` : '',
          p.reference ? `Réf. ${p.reference}` : '',
          p.paperReceipt ? `Cahier n° ${p.paperReceipt}` : '',
          p.createdByEmail ? `par ${p.createdByEmail}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        amount: p.amount,
        sign: '+' as const,
        paymentObj: p,
      })),
      ...ledger.inflows.map((i) => ({
        id: i.id,
        collection: 'inflows' as const,
        date: i.date,
        type: 'Autre recette',
        title: i.label,
        detail: [i.source, i.reference ? `Réf. ${i.reference}` : '', i.createdByEmail ? `par ${i.createdByEmail}` : '']
          .filter(Boolean)
          .join(' · '),
        amount: i.amount,
        sign: '+' as const,
        paymentObj: null,
      })),
      ...ledger.expenses.map((e) => ({
        id: e.id,
        collection: 'expenses' as const,
        date: e.date,
        type: 'Dépense',
        title: e.label,
        detail: [e.category, e.method, e.reference ? `Réf. ${e.reference}` : '', e.createdByEmail ? `par ${e.createdByEmail}` : '']
          .filter(Boolean)
          .join(' · '),
        amount: e.amount,
        sign: '-' as const,
        paymentObj: null,
      })),
      ...ledger.refunds.map((r) => ({
        id: r.id,
        collection: 'refunds' as const,
        date: r.date,
        type: 'Remboursement',
        title: `${r.studentName} · ${r.reason}`,
        detail: [r.method, r.reference ? `Réf. ${r.reference}` : '', r.createdByEmail ? `par ${r.createdByEmail}` : '']
          .filter(Boolean)
          .join(' · '),
        amount: r.amount,
        sign: '-' as const,
        paymentObj: null,
      })),
    ].sort((a, b) => b.date.localeCompare(a.date));

    const q = journalSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.title, r.detail, r.type, r.date, formatDate(r.date), String(r.amount)]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [ledger, journalSearch]);

  const TABS: Array<{ id: SpaceTab; label: string }> = [
    { id: 'overview', label: 'Vue financière' },
    { id: 'payments', label: 'Encaissements & reçus' },
    { id: 'billing', label: 'Échéances & impayés' },
    { id: 'cashbook', label: 'Dépenses & autres recettes' },
    { id: 'closure', label: 'Caisse & rapprochement' },
  ];

  const previewPayment = lastSavedPayment || (ledger.payments.length > 0 ? ledger.payments[ledger.payments.length - 1] : null);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 5 CDC Sub-Tabs + Prepare Charges Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Sections financières"
          className="flex overflow-x-auto no-scrollbar gap-1 p-1 rounded-2xl bg-white border border-slate-200/80 shadow-2xs"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeSpace === t.id}
              onClick={() => setOperationsTab(t.id as OperationsSubTab)}
              className={`min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeSpace === t.id
                  ? 'bg-[#172B46] text-white'
                  : 'text-slate-600 hover:text-[#172B46] hover:bg-[#F5F4F0]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {canWriteOps && (activeSpace === 'overview' || activeSpace === 'billing') && (
          <button
            type="button"
            onClick={() => void handlePrepareCharges()}
            className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#172B46] hover:bg-slate-50 whitespace-nowrap self-start sm:self-auto shrink-0"
          >
            Préparer les échéances à ce jour
          </button>
        )}
      </div>

      {/* SPACE 1: Vue financière */}
      {activeSpace === 'overview' && (
        <div className="space-y-5">
          {/* Hero Dark Navy Solde Card + Quick Stats */}
          <section className="rounded-3xl bg-[#172B46] text-white p-5 sm:p-6 space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-slate-300 flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#F28A45]" />
                  <span>Solde actuel</span>
                </div>
                <div className="mt-1 text-3xl sm:text-4xl font-extrabold font-mono tabular-nums">
                  {formatMoney(treasury.cashBalance)}
                </div>
                <div className="text-xs text-slate-300 mt-1 font-mono tabular-nums">
                  Nets : {formatMoney(treasury.netReceipts)} · Créances :{' '}
                  {formatMoney(remindersStats.total)}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setOperationsTab('payments')}
                  className="hidden sm:inline-flex min-h-[44px] px-4 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-xs font-bold text-white items-center whitespace-nowrap"
                >
                  + Nouvel encaissement
                </button>
                <button
                  type="button"
                  onClick={() => setOperationsTab('billing')}
                  className="min-h-[44px] sm:min-h-[42px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white whitespace-nowrap"
                >
                  Impayés ({reminders.length})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 pt-3 border-t border-white/10">
              <div className="rounded-2xl bg-white/8 p-3">
                <div className="text-[11px] text-slate-300">Encaissements</div>
                <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums">
                  {formatMoney(treasury.studentReceipts)}
                </div>
                <div className="text-[11px] text-slate-400">{ledger.payments.length} reçu(s)</div>
              </div>
              <div className="rounded-2xl bg-white/8 p-3">
                <div className="text-[11px] text-slate-300">Autres recettes</div>
                <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-emerald-300">
                  +{formatMoney(treasury.otherInflows)}
                </div>
                <div className="text-[11px] text-slate-400">{ledger.inflows.length} recette(s)</div>
              </div>
              <div className="rounded-2xl bg-white/8 p-3">
                <div className="text-[11px] text-slate-300">Dépenses &amp; remb.</div>
                <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-red-300">
                  -{formatMoney(treasury.expenses + treasury.refunds)}
                </div>
                <div className="text-[11px] text-slate-400">
                  {ledger.expenses.length} dép. · {ledger.refunds.length} remb.
                </div>
              </div>
              <div className="rounded-2xl bg-white/8 p-3">
                <div className="text-[11px] text-slate-300">Retard &amp; J-5</div>
                <div className="mt-0.5 text-sm sm:text-base font-bold font-mono tabular-nums text-[#F28A45]">
                  {formatMoney(remindersStats.overdue + remindersStats.j5)}
                </div>
                <div className="text-[11px] text-slate-400">
                  Retard {formatMoney(remindersStats.overdue)}
                </div>
              </div>
            </div>
          </section>

          {/* 5 Channel Summary Strip */}
          <section className="flex overflow-x-auto no-scrollbar gap-2.5 pb-1 lg:grid lg:grid-cols-5 lg:pb-0">
            {allTimeClosure.channels.map((ch) => (
              <div
                key={ch.channel}
                className="min-w-[136px] lg:min-w-0 shrink-0 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs"
              >
                <div className="text-[11px] font-semibold text-slate-500 truncate">
                  {CHANNEL_SHORT_LABEL[ch.channel] || ch.channel}
                </div>
                <div className="mt-1 text-sm sm:text-base font-extrabold font-mono tabular-nums text-[#172B46]">
                  {formatMoney(ch.netBalance)}
                </div>
                <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                  Entrées {formatMoney(ch.grossReceipts + ch.otherInflows)}
                </div>
              </div>
            ))}
          </section>

          {/* Mouvements récents */}
          <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[#172B46]">Mouvements récents</h3>
              <button
                type="button"
                onClick={() => setOperationsTab('closure')}
                className="min-h-[40px] px-2.5 rounded-lg text-xs font-semibold text-[#172B46] hover:text-[#F28A45] hover:bg-[#F5F4F0] transition-colors"
              >
                Journal complet →
              </button>
            </div>
            {journalRows.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-sm text-slate-500">Aucun mouvement enregistré pour le moment.</p>
                {canWriteOps && (
                  <button
                    type="button"
                    onClick={() => setOperationsTab('payments')}
                    className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-xs font-semibold text-white"
                  >
                    + Nouvel encaissement
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {journalRows.slice(0, 6).map((row) => (
                  <div key={`${row.collection}-${row.id}`} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#172B46] truncate">
                        {row.type} · {row.title}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        <span className="font-mono tabular-nums">{formatDate(row.date)}</span> · {row.detail}
                      </div>
                    </div>
                    <span
                      className={`font-mono font-bold tabular-nums shrink-0 ${
                        row.sign === '+' ? 'text-[#27856F]' : 'text-[#DC2626]'
                      }`}
                    >
                      {row.sign}{formatMoney(row.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Collapsible Refunds & Credits */}
          <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
            <button
              type="button"
              onClick={() => setShowAdjustments((v) => !v)}
              aria-expanded={showAdjustments}
              className="w-full min-h-[60px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F4F0]/60 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#E9E5F2] text-[#172B46] inline-flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#172B46]">
                    Remboursements &amp; avoirs
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {openCredits.length > 0
                      ? `${openCredits.length} avoir(s) disponible(s)`
                      : 'Aucun avoir en attente'}
                    {' · '}
                    {ledger.refunds.length > 0
                      ? `${ledger.refunds.length} remboursement(s)`
                      : 'Rembourser un reçu'}
                  </div>
                </div>
              </div>
              {showAdjustments ? (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>

            {showAdjustments && (
              <div className="p-4 sm:p-5 border-t border-slate-100 bg-[#F5F4F0]/40 space-y-4">
                {/* Segmented Mode Switcher */}
                <div
                  role="tablist"
                  aria-label="Type d’ajustement financier"
                  className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 max-w-md"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adjustmentMode === 'refund'}
                    onClick={() => setAdjustmentMode('refund')}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      adjustmentMode === 'refund'
                        ? 'bg-white text-[#172B46] shadow-xs'
                        : 'text-slate-600 hover:text-[#172B46]'
                    }`}
                  >
                    Remboursement ({ledger.refunds.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adjustmentMode === 'credit'}
                    onClick={() => setAdjustmentMode('credit')}
                    className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      adjustmentMode === 'credit'
                        ? 'bg-white text-[#172B46] shadow-xs'
                        : 'text-slate-600 hover:text-[#172B46]'
                    }`}
                  >
                    Avoir disponible ({openCredits.length})
                  </button>
                </div>

                {adjustmentMode === 'refund' ? (
                  ledger.payments.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-center space-y-2.5">
                      <p className="text-xs text-slate-600">
                        Aucun encaissement enregistré à rembourser pour le moment.
                      </p>
                      <button
                        type="button"
                        onClick={() => setOperationsTab('payments')}
                        className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-[#F5F4F0] hover:bg-slate-100 text-xs font-semibold text-[#172B46]"
                      >
                        Ouvrir Encaissements &amp; reçus →
                      </button>
                    </div>
                  ) : (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await recordRefund(
                            {
                              paymentId: refPaymentId,
                              amount: Number(refAmount),
                              date: refDate,
                              method: refMethod,
                              reference: refReference,
                              reason: refReason,
                            },
                            cloud.userEmail || undefined,
                            () => syncDomain('operations')
                          );
                          setRefPaymentId('');
                          setRefAmount('');
                          setRefReason('');
                          setRefReference('');
                          notify('Remboursement enregistré.', 'success');
                        } catch (err) {
                          notify(
                            err instanceof Error ? err.message : 'Remboursement impossible.',
                            'error'
                          );
                        }
                      }}
                      className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-3.5"
                    >
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-slate-700">
                          Encaissement source à rembourser
                        </span>
                        <select
                          required
                          value={refPaymentId}
                          onChange={(e) => {
                            const pid = e.target.value;
                            setRefPaymentId(pid);
                            const found = ledger.payments.find((p) => p.id === pid);
                            if (found) {
                              setRefMethod(found.method || 'Espèces');
                              const alreadyRefunded = ledger.refunds
                                .filter((r) => r.paymentId === found.id)
                                .reduce((sum, r) => sum + Number(r.amount || 0), 0);
                              const remaining = Math.max(0, found.amount - alreadyRefunded);
                              if (remaining > 0) {
                                setRefAmount(String(remaining));
                              }
                            }
                          }}
                          className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                        >
                          <option value="">Sélectionnez un encaissement…</option>
                          {ledger.payments.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.studentName} · {formatMoney(p.amount)} ({formatDate(p.date)} · {p.method})
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700">Montant (FCFA)</span>
                          <input
                            type="number"
                            min="1"
                            required
                            value={refAmount}
                            onChange={(e) => setRefAmount(e.target.value)}
                            placeholder="Ex. 5000"
                            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700">Date</span>
                          <input
                            type="date"
                            required
                            value={refDate}
                            onChange={(e) => setRefDate(e.target.value)}
                            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700">Canal</span>
                          <select
                            value={refMethod}
                            onChange={(e) => setRefMethod(e.target.value)}
                            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                          >
                            {PAYMENT_CHANNELS.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      {MOBILE_METHODS.has(refMethod) && (
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-slate-700">
                            Référence opérateur ({refMethod})
                          </span>
                          <input
                            type="text"
                            required
                            value={refReference}
                            onChange={(e) => setRefReference(e.target.value)}
                            placeholder="ID transaction opérateur"
                            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono"
                          />
                        </label>
                      )}

                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-slate-700">
                          Motif du remboursement
                        </span>
                        <input
                          type="text"
                          required
                          value={refReason}
                          onChange={(e) => setRefReason(e.target.value)}
                          placeholder="Ex. Erreur de montant, désistement…"
                          className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                        />
                      </label>

                      <div className="pt-1 flex justify-end">
                        <button
                          type="submit"
                          disabled={!canWriteOps}
                          className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#172B46] hover:bg-[#29445F] text-xs font-semibold text-white disabled:opacity-50"
                        >
                          Valider le remboursement
                        </button>
                      </div>
                    </form>
                  )
                ) : openCredits.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-center">
                    <p className="text-xs text-slate-600">
                      Aucun avoir disponible actuellement. Un avoir est généré automatiquement lorsqu’un versement dépasse l’échéance réglée.
                    </p>
                  </div>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await applyCredit(
                          {
                            creditId: credId,
                            chargeId: credChargeId,
                            amount: Number(credAmount),
                          },
                          () => syncDomain('operations')
                        );
                        setCredAmount('');
                        setCredChargeId('');
                        notify('Avoir affecté à l’échéance.', 'success');
                      } catch (err) {
                        notify(
                          err instanceof Error ? err.message : 'Affectation impossible.',
                          'error'
                        );
                      }
                    }}
                    className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-3.5"
                  >
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-slate-700">
                        Avoir élève disponible
                      </span>
                      <select
                        required
                        value={credId}
                        onChange={(e) => {
                          const nextCredId = e.target.value;
                          setCredId(nextCredId);
                          const chosen = openCredits.find((c) => c.credit.id === nextCredId);
                          if (chosen) {
                            const studentCharges = ledger.charges
                              .filter((c) => c.studentId === chosen.credit.studentId)
                              .map((c) => ({ charge: c, balance: getChargeBalance(c, ledger) }))
                              .filter((x) => x.balance > 0)
                              .sort((a, b) => a.charge.dueDate.localeCompare(b.charge.dueDate));
                            if (studentCharges.length > 0) {
                              setCredChargeId(studentCharges[0].charge.id);
                              setCredAmount(
                                String(Math.min(chosen.remaining, studentCharges[0].balance))
                              );
                            } else {
                              setCredChargeId('');
                              setCredAmount('');
                            }
                          } else {
                            setCredChargeId('');
                            setCredAmount('');
                          }
                        }}
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                      >
                        <option value="">Sélectionnez un avoir disponible…</option>
                        {openCredits.map((item) => (
                          <option key={item.credit.id} value={item.credit.id}>
                            {item.credit.studentName} · {formatMoney(item.remaining)} disponible
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-slate-700">Échéance cible</span>
                        <select
                          required
                          value={credChargeId}
                          onChange={(e) => {
                            const nextCid = e.target.value;
                            setCredChargeId(nextCid);
                            const chosenCredit = openCredits.find((c) => c.credit.id === credId);
                            const chosenCharge = openChargesForCredit.find(
                              (x) => x.charge.id === nextCid
                            );
                            if (chosenCredit && chosenCharge) {
                              setCredAmount(
                                String(Math.min(chosenCredit.remaining, chosenCharge.balance))
                              );
                            }
                          }}
                          className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                        >
                          <option value="">
                            {selectedCreditObj && openChargesForCredit.length === 0
                              ? 'Aucune échéance ouverte pour cet élève'
                              : 'Choisir une échéance…'}
                          </option>
                          {openChargesForCredit.map((item) => (
                            <option key={item.charge.id} value={item.charge.id}>
                              {item.charge.label} · {formatMoney(item.balance)} dû
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-slate-700">
                          Montant à affecter (FCFA)
                        </span>
                        <input
                          type="number"
                          min="1"
                          required
                          value={credAmount}
                          onChange={(e) => setCredAmount(e.target.value)}
                          placeholder="Ex. 5000"
                          className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
                        />
                      </label>
                    </div>

                    <div className="pt-1 flex justify-end">
                      <button
                        type="submit"
                        disabled={!canWriteOps || openChargesForCredit.length === 0}
                        className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#172B46] hover:bg-[#29445F] text-xs font-semibold text-white disabled:opacity-50"
                      >
                        Appliquer l’avoir
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SPACE 2: Encaissements & reçus */}
      {activeSpace === 'payments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <form
            onSubmit={handlePaymentSubmit}
            className="lg:col-span-2 rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#172B46]">Nouvel encaissement</h3>
              {openChargesForSelected.length > 1 && (
                <button
                  type="button"
                  aria-pressed={multiMode}
                  onClick={() => setMultiMode((v) => !v)}
                  className={`min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                    multiMode
                      ? 'border-[#172B46] bg-[#172B46] text-white'
                      : 'border-slate-200 bg-[#F5F4F0] text-[#172B46]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>{multiMode ? 'Mode 1 échéance' : 'Ventilation multi-échéances'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Recherche rapide d’élève</span>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="payment-student-search"
                    type="search"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Nom, matricule, tél., quartier…"
                    className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 bg-[#F5F4F0] text-sm focus:bg-white focus:border-[#F28A45] focus:outline-none"
                  />
                </div>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Élève ({matchingPaymentStudents.length})
                </span>
                <select
                  value={selectedStuId}
                  onChange={(e) => setSelectedStuId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                >
                  {matchingPaymentStudents.length === 0 ? (
                    <option value="">Aucun élève trouvé</option>
                  ) : (
                    matchingPaymentStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} · {getStudentMatricule(s)} ({s.level} · {s.group})
                      </option>
                    ))
                  )}
                </select>
              </label>
            </div>

            {!multiMode ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">Échéance à régler</span>
                  {selectedChargeItem && (
                    <button
                      type="button"
                      id="fill-charge-balance"
                      onClick={() => setPayAmount(String(selectedChargeItem.balance))}
                      className="min-h-[36px] px-2 rounded-lg text-xs font-bold text-[#F28A45] hover:underline whitespace-nowrap"
                    >
                      Solder ({formatMoney(selectedChargeItem.balance)})
                    </button>
                  )}
                </div>
                <select
                  value={selectedChargeId}
                  onChange={(e) => setSelectedChargeId(e.target.value)}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                >
                  {openChargesForSelected.length === 0 ? (
                    <option value="">
                      {activeStudents.length === 0
                        ? 'Inscrivez d’abord un élève'
                        : 'Aucune échéance ouverte pour cet élève'}
                    </option>
                  ) : (
                    openChargesForSelected.map((item) => (
                      <option key={item.charge.id} value={item.charge.id}>
                        {item.charge.label} — {formatMoney(item.balance)} restant
                      </option>
                    ))
                  )}
                </select>
                {activeStudents.length > 0 && openChargesForSelected.length === 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F4F0] px-3 py-2 text-xs text-slate-600">
                    <span>Aucune échéance générée à ce jour.</span>
                    <button
                      type="button"
                      onClick={() => void handlePrepareCharges()}
                      className="min-h-[36px] px-2 font-bold text-[#172B46] hover:text-[#F28A45] underline shrink-0"
                    >
                      Préparer maintenant
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-[#F5F4F0]/60 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#172B46]">
                    Ventilation sur {openChargesForSelected.length} échéance(s) ouverte(s)
                  </span>
                  <button
                    type="button"
                    id="fill-charge-balance"
                    onClick={handleFillAllOpenCharges}
                    className="min-h-[36px] px-2 rounded-lg text-xs font-bold text-[#F28A45] hover:underline"
                  >
                    Tout solder ({formatMoney(totalOpenForSelected)})
                  </button>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {openChargesForSelected.map((item) => {
                    const checked = Number(allocMap[item.charge.id] || 0) > 0;
                    return (
                      <div
                        key={item.charge.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs"
                      >
                        <label className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleMultiCharge(item.charge.id, item.balance)}
                            className="w-4 h-4 accent-[#27856F]"
                          />
                          <span className="truncate font-medium text-[#172B46]">
                            {item.charge.label}{' '}
                            <span className="text-slate-500 font-normal">
                              (dû {formatMoney(item.balance)})
                            </span>
                          </span>
                        </label>
                        <input
                          type="number"
                          min="0"
                          max={item.balance}
                          value={allocMap[item.charge.id] || ''}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setAllocMap((prev) => {
                              const copy = { ...prev, [item.charge.id]: nextVal };
                              const sum = openChargesForSelected.reduce((acc, ch) => {
                                const v = Math.max(0, Math.round(Number(copy[ch.charge.id] || 0)));
                                return acc + (Number.isFinite(v) ? v : 0);
                              }, 0);
                              if (sum > 0) setPayAmount(String(sum));
                              return copy;
                            });
                          }}
                          placeholder="0"
                          className="w-28 min-h-[36px] rounded-lg border border-slate-300 px-2 text-right font-mono tabular-nums"
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="text-xs text-slate-600 flex justify-between pt-1">
                  <span>Total ventilé :</span>
                  <strong className="font-mono text-[#172B46]">{formatMoney(multiAllocTotal)}</strong>
                </div>
              </div>
            )}

            {/* Quick Channel Pills */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 block">Mode de règlement</span>
              <div className="flex flex-wrap gap-2">
                {PAYMENT_CHANNELS.map((ch) => {
                  const active = payMethod === ch;
                  return (
                    <button
                      key={ch}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPayMethod(ch)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[#172B46] bg-[#172B46] text-white'
                          : 'border-slate-200 bg-[#F5F4F0]/70 text-[#172B46] hover:bg-slate-100'
                      }`}
                    >
                      {CHANNEL_SHORT_LABEL[ch] || ch}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Montant reçu (FCFA)</span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="Ex. 5000"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Date</span>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                />
              </label>
            </div>

            <div className={`grid grid-cols-1 ${MOBILE_METHODS.has(payMethod) ? 'sm:grid-cols-2' : ''} gap-3`}>
              {MOBILE_METHODS.has(payMethod) && (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">
                    Référence {CHANNEL_SHORT_LABEL[payMethod] || payMethod} (obligatoire)
                  </span>
                  <input
                    type="text"
                    required
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Ex. WV-482910"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono"
                  />
                </label>
              )}
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  N° reçu cahier papier (optionnel)
                </span>
                <input
                  type="text"
                  value={payPaperReceipt}
                  onChange={(e) => setPayPaperReceipt(e.target.value)}
                  placeholder="Ex. 042"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono"
                />
              </label>
            </div>

            {payPaperReceipt.trim() && (
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={payReceiptVerified}
                  onChange={(e) => setPayReceiptVerified(e.target.checked)}
                  className="w-4 h-4 accent-[#F28A45]"
                />
                <span>Je confirme que le reçu n° {payPaperReceipt} a bien été reporté sur le cahier physique.</span>
              </label>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={submitting || !canWriteOps || (!multiMode && !selectedChargeId)}
                className="w-full sm:w-auto min-h-[46px] px-5 py-2.5 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-sm font-semibold text-white disabled:opacity-50 shadow-2xs"
              >
                {submitting ? 'Validation…' : 'Valider l’encaissement'}
              </button>
            </div>
          </form>

          {/* Double-Stub Receipt Preview Card */}
          <aside className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#172B46]">Aperçu reçu double souche</h3>
              {previewPayment && Number(previewPayment.receiptPrintCount || 0) >= 1 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-[#D97706]">
                  DUPLICATA
                </span>
              )}
            </div>
            {!previewPayment ? (
              <p className="text-xs text-slate-500">
                Le reçu imprimable double souche et l’envoi WhatsApp apparaîtront ici dès le premier encaissement validé.
              </p>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="rounded-2xl border border-slate-200 bg-[#F5F4F0]/60 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                    <BrandLogo
                      variant="full"
                      size="sm"
                      schoolName={settings.school.name || 'CAP SAVOIR'}
                    />
                    <span className="text-[11px] font-mono font-bold text-[#27856F] shrink-0">
                      DIG-{previewPayment.id.slice(0, 8)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-700 space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Élève</span>
                      <strong className="text-[#172B46]">{previewPayment.studentName}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Montant</span>
                      <strong className="font-mono text-[#27856F] tabular-nums">
                        {formatMoney(previewPayment.amount)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Mode / Date</span>
                      <span className="font-medium">
                        {previewPayment.method} · {formatDate(previewPayment.date)}
                      </span>
                    </div>
                    {previewPayment.paperReceipt && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Cahier papier</span>
                        <span className="font-mono">N° {previewPayment.paperReceipt}</span>
                      </div>
                    )}
                  </div>
                  <div className="border-t border-dashed border-slate-300 pt-2 text-[11px] text-slate-500 flex items-center justify-between">
                    <span>Souche Parent &amp; Secrétariat</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#27856F]" />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => void handlePrintReceipt(previewPayment)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#172B46] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    <span>
                      {Number(previewPayment.receiptPrintCount || 0) >= 1
                        ? 'Réimprimer (DUPLICATA)'
                        : 'Imprimer reçu double souche'}
                    </span>
                  </button>
                  {(() => {
                    const stu = students.find((s) => s.id === previewPayment.studentId);
                    const wa = buildPaymentWhatsAppUrl(previewPayment, stu, settings.school.name);
                    return wa ? (
                      <a
                        href={wa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#27856F] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>Confirmer sur WhatsApp</span>
                      </a>
                    ) : null;
                  })()}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* SPACE 3: Échéances & impayés (Facturation & Soldes) */}
      {activeSpace === 'billing' && (
        <div className="space-y-6">
          {unverifiedLegacy.length > 0 && (
            <section className="rounded-2xl border border-amber-200 bg-white overflow-hidden shadow-2xs">
              <div className="px-5 py-3.5 border-b border-amber-200 bg-amber-50/70">
                <h3 className="text-sm font-bold text-[#172B46]">
                  Régularisation d’anciens élèves ({unverifiedLegacy.length})
                </h3>
                <p className="text-xs text-slate-600">
                  Aucune facturation rétroactive automatique n’est générée tant que la situation du cahier n’est pas vérifiée.
                </p>
              </div>
              <div className="divide-y divide-slate-100">
                {unverifiedLegacy.map((stu) => {
                  const d = reconcileDrafts[stu.id] || {
                    regStatus: 'paid' as const,
                    openingBalance: '0',
                    evidence: '',
                    verified: false,
                  };
                  const setDraft = (patch: Partial<typeof d>) =>
                    setReconcileDrafts((prev) => ({
                      ...prev,
                      [stu.id]: { ...d, ...patch },
                    }));
                  return (
                    <div key={stu.id} className="p-4 grid grid-cols-1 lg:grid-cols-6 gap-3 items-center text-xs">
                      <div className="font-semibold text-[#172B46]">{stu.name} ({stu.level})</div>
                      <select
                        value={d.regStatus}
                        onChange={(e) => setDraft({ regStatus: e.target.value as 'paid' | 'exempted' })}
                        className="min-h-[40px] rounded-xl border border-slate-300 px-2.5"
                      >
                        <option value="paid">Inscription déjà réglée</option>
                        <option value="exempted">Inscription exonérée</option>
                      </select>
                      <input
                        type="number"
                        min="0"
                        value={d.openingBalance}
                        onChange={(e) => setDraft({ openingBalance: e.target.value })}
                        placeholder="Solde repris (FCFA)"
                        className="min-h-[40px] rounded-xl border border-slate-300 px-2.5 font-mono"
                      />
                      <input
                        type="text"
                        value={d.evidence}
                        onChange={(e) => setDraft({ evidence: e.target.value })}
                        placeholder="Réf. cahier (ex. p. 12)"
                        className="min-h-[40px] rounded-xl border border-slate-300 px-2.5"
                      />
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={d.verified}
                          onChange={(e) => setDraft({ verified: e.target.checked })}
                        />
                        <span>Vérifié</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleReconcile(stu.id)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#172B46] text-white font-semibold"
                      >
                        Valider
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-base font-bold text-[#172B46]">Facturation &amp; Soldes</h3>
                <div className="inline-flex overflow-x-auto no-scrollbar rounded-xl bg-[#F5F4F0] p-1 border border-slate-200/80">
                  {([
                    ['all', 'Tous les soldes'],
                    ['overdue', 'En retard'],
                    ['j5', 'Échéance ≤ 5j'],
                    ['upcoming', 'À venir'],
                  ] as const).map(([f, lbl]) => (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={billingFilter === f}
                      onClick={() => setBillingFilter(f)}
                      className={`min-h-[40px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                        billingFilter === f ? 'bg-[#F28A45] text-white' : 'text-slate-600'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => printHtmlViaIframe(buildOverdueListPrintHtml(filteredReminders))}
                  className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] inline-flex items-center gap-1.5 hover:bg-[#F5F4F0]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      buildOverdueCsv(filteredReminders),
                      `cap-savoir-impayes-${todayDate()}.csv`,
                      'text/csv;charset=utf-8'
                    )
                  }
                  className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] inline-flex items-center gap-1.5 hover:bg-[#F5F4F0]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              </div>
            </div>

            {filteredReminders.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-500">
                  Aucun solde dû pour ce filtre.
                </p>
                {billingFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setBillingFilter('all')}
                    className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-[#F5F4F0] hover:bg-slate-100 text-xs font-semibold text-[#172B46]"
                  >
                    Afficher tous les soldes
                  </button>
                ) : (
                  canWriteOps && (
                    <button
                      type="button"
                      onClick={() => void handlePrepareCharges()}
                      className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-[#F5F4F0] hover:bg-slate-100 text-xs font-semibold text-[#172B46]"
                    >
                      Préparer les échéances à ce jour
                    </button>
                  )
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredReminders.map((r) => {
                  const wa = buildOverdueReminderWhatsAppUrl(
                    r.student,
                    r.dueNow,
                    r.upcoming,
                    settings.school.name
                  );
                  return (
                    <div
                      key={r.student.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-sm font-bold text-[#172B46]">
                          {r.student.name} ·{' '}
                          <span className="text-xs font-mono text-slate-500">{getStudentMatricule(r.student)}</span>{' '}
                          · {r.student.level} ({r.student.group})
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          En retard :{' '}
                          <span className="font-mono text-[#DC2626] tabular-nums font-semibold">
                            {formatMoney(r.dueNow)}
                          </span>{' '}
                          {r.dueSoonJ5 > 0 && (
                            <>
                              · J-5 :{' '}
                              <span className="font-mono text-[#D97706] tabular-nums font-semibold">
                                {formatMoney(r.dueSoonJ5)}
                              </span>{' '}
                            </>
                          )}
                          · À venir :{' '}
                          <span className="font-mono text-slate-700 tabular-nums">
                            {formatMoney(r.upcoming)}
                          </span>
                          {r.student.paymentPromiseDate
                            ? ` · Promesse le ${formatDate(r.student.paymentPromiseDate)}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openPromiseModal(r.student)}
                          className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] hover:bg-slate-50"
                        >
                          Promesse
                        </button>
                        {wa && (
                          <a
                            href={wa}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl bg-[#27856F] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Relancer</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStuId(r.student.id);
                            setOperationsTab('payments');
                          }}
                          className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#F28A45] text-xs font-semibold text-white"
                        >
                          Encaisser
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SPACE 4: Dépenses & autres recettes */}
      {activeSpace === 'cashbook' && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 space-y-4 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h3 className="text-base font-bold text-[#172B46]">
                {cashbookMode === 'expense'
                  ? 'Nouvelle dépense'
                  : 'Nouvelle recette (hors scolarité)'}
              </h3>
              <div
                role="tablist"
                aria-label="Type de mouvement de caisse"
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F5F4F0] border border-slate-200/80 sm:w-auto"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={cashbookMode === 'expense'}
                  onClick={() => setCashbookMode('expense')}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    cashbookMode === 'expense'
                      ? 'bg-white text-[#172B46] shadow-2xs'
                      : 'text-slate-600 hover:text-[#172B46]'
                  }`}
                >
                  Dépense
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={cashbookMode === 'inflow'}
                  onClick={() => setCashbookMode('inflow')}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    cashbookMode === 'inflow'
                      ? 'bg-white text-[#172B46] shadow-2xs'
                      : 'text-slate-600 hover:text-[#172B46]'
                  }`}
                >
                  Autre recette
                </button>
              </div>
            </div>

            {cashbookMode === 'expense' ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await recordExpense(
                      {
                        label: expLabel,
                        category: expCategory,
                        amount: Number(expAmount),
                        date: expDate,
                        method: expMethod,
                        reference: expRef,
                      },
                      cloud.userEmail || undefined,
                      () => syncDomain('operations')
                    );
                    setExpLabel('');
                    setExpAmount('');
                    setExpRef('');
                    notify('Dépense enregistrée.', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Erreur dépense.', 'error');
                  }
                }}
                className="space-y-3.5"
              >
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Libellé</span>
                  <input
                    type="text"
                    required
                    value={expLabel}
                    onChange={(e) => setExpLabel(e.target.value)}
                    placeholder="Ex. Achat marqueurs, Électricité CIE…"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Catégorie</span>
                    <select
                      value={expCategory}
                      onChange={(e) => setExpCategory(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="Fournitures">Fournitures</option>
                      <option value="Loyer & Charges">Loyer &amp; Charges</option>
                      <option value="Indemnités enseignants">Indemnités enseignants</option>
                      <option value="Entretien">Entretien</option>
                      <option value="Autre">Autre</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Canal</span>
                    <select
                      value={expMethod}
                      onChange={(e) => setExpMethod(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      {PAYMENT_CHANNELS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Montant (FCFA)</span>
                    <input
                      type="number"
                      min="1"
                      required
                      value={expAmount}
                      onChange={(e) => setExpAmount(e.target.value)}
                      placeholder="Ex. 5000"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Date</span>
                    <input
                      type="date"
                      required
                      value={expDate}
                      onChange={(e) => setExpDate(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">N° pièce / réf.</span>
                    <input
                      type="text"
                      value={expRef}
                      onChange={(e) => setExpRef(e.target.value)}
                      placeholder="Optionnel"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono"
                    />
                  </label>
                </div>

                <div className="pt-1 flex justify-end">
                  <button
                    type="submit"
                    disabled={!canWriteOps}
                    className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#172B46] hover:bg-[#29445F] text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Enregistrer la dépense
                  </button>
                </div>
              </form>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await recordInflow(
                      {
                        label: infLabel,
                        source: infSource,
                        amount: Number(infAmount),
                        date: infDate,
                        reference: infRef,
                      },
                      cloud.userEmail || undefined,
                      () => syncDomain('operations')
                    );
                    setInfLabel('');
                    setInfAmount('');
                    setInfRef('');
                    notify('Recette diverse enregistrée.', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Erreur recette.', 'error');
                  }
                }}
                className="space-y-3.5"
              >
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Libellé</span>
                  <input
                    type="text"
                    required
                    value={infLabel}
                    onChange={(e) => setInfLabel(e.target.value)}
                    placeholder="Ex. Vente annales, Don…"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Canal</span>
                    <select
                      value={infSource}
                      onChange={(e) => setInfSource(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      {PAYMENT_CHANNELS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Montant (FCFA)</span>
                    <input
                      type="number"
                      min="1"
                      required
                      value={infAmount}
                      onChange={(e) => setInfAmount(e.target.value)}
                      placeholder="Ex. 3000"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">Date</span>
                    <input
                      type="date"
                      required
                      value={infDate}
                      onChange={(e) => setInfDate(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-slate-700">N° pièce / réf.</span>
                    <input
                      type="text"
                      value={infRef}
                      onChange={(e) => setInfRef(e.target.value)}
                      placeholder="Optionnel"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono"
                    />
                  </label>
                </div>

                <div className="pt-1 flex justify-end">
                  <button
                    type="submit"
                    disabled={!canWriteOps}
                    className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#27856F] hover:bg-[#1f6d5a] text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Enregistrer la recette
                  </button>
                </div>
              </form>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[#172B46]">
                Mouvements enregistrés ({cashbookEntries.length})
              </h3>
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={cashbookSearch}
                  onChange={(e) => setCashbookSearch(e.target.value)}
                  placeholder="Filtrer libellé, pièce, canal…"
                  className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 bg-[#F5F4F0] text-xs focus:bg-white focus:border-[#F28A45] focus:outline-none"
                />
              </div>
            </div>
            {cashbookEntries.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-sm text-slate-500">
                  {cashbookSearch.trim()
                    ? 'Aucun mouvement ne correspond à ce filtre.'
                    : 'Aucune dépense ni autre recette enregistrée.'}
                </p>
                {cashbookSearch.trim() && (
                  <button
                    type="button"
                    onClick={() => setCashbookSearch('')}
                    className="min-h-[40px] px-4 py-1.5 rounded-xl border border-slate-200 bg-[#F5F4F0] hover:bg-slate-100 text-xs font-semibold text-[#172B46]"
                  >
                    Effacer le filtre
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {cashbookEntries.map((row) => (
                  <div key={`${row.collection}-${row.id}`} className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#172B46] truncate">
                        {row.kind} · {row.label}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        <span className="font-mono tabular-nums">{formatDate(row.date)}</span> · {row.meta}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          row.sign === '+' ? 'text-[#27856F]' : 'text-[#DC2626]'
                        }`}
                      >
                        {row.sign}{formatMoney(row.amount)}
                      </span>
                      {canWriteOps && (
                        <button
                          type="button"
                          onClick={() => void handleSoftDelete(row.collection, row.id, row.label)}
                          className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-[#DC2626] hover:bg-red-50"
                          title="Supprimer"
                          aria-label={`Supprimer ${row.label}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SPACE 5: Caisse & rapprochement */}
      {activeSpace === 'closure' && (
        <div className="space-y-6">
          <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-2.5 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
                <h3 className="text-base font-bold text-[#172B46]">Clôture par canal</h3>
                <div className="grid grid-cols-2 sm:inline-flex gap-1 rounded-xl bg-[#F5F4F0] p-1 border border-slate-200/80">
                  {(
                    [
                      ['today', "Aujourd'hui"],
                      ['month', 'Ce mois'],
                      ['all', 'Cumul'],
                      ['custom', 'Personnalisé'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={closurePeriod === key}
                      onClick={() => setClosurePeriod(key)}
                      className={`min-h-[40px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                        closurePeriod === key ? 'bg-white text-[#172B46] shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {closurePeriod === 'custom' && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="date"
                      aria-label="Date de début"
                      value={closureStart}
                      onChange={(e) => setClosureStart(e.target.value)}
                      className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none rounded-xl border border-slate-300 px-2.5 tabular-nums"
                    />
                    <span className="text-slate-400">→</span>
                    <input
                      type="date"
                      aria-label="Date de fin"
                      value={closureEnd}
                      onChange={(e) => setClosureEnd(e.target.value)}
                      className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none rounded-xl border border-slate-300 px-2.5 tabular-nums"
                    />
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => printHtmlViaIframe(buildCashClosurePrintHtml(closureReport))}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-[#172B46] hover:bg-[#29445F] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimer la clôture</span>
              </button>
            </div>

            {/* Mobile Channel Breakdown Cards (zero horizontal overflow) */}
            <div className="md:hidden divide-y divide-slate-100">
              <div className="px-4 py-3.5 bg-[#172B46] text-white flex items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] text-slate-300 uppercase tracking-wider font-semibold">
                    Solde net période
                  </div>
                  <div className="text-lg font-extrabold font-mono tabular-nums mt-0.5">
                    {formatMoney(closureReport.totals.netBalance)}
                  </div>
                </div>
                <div className="text-right text-[11px] text-slate-300 font-mono tabular-nums space-y-0.5">
                  <div>Entrées : {formatMoney(closureReport.totals.grossReceipts + closureReport.totals.otherInflows)}</div>
                  <div>Sorties : {formatMoney(closureReport.totals.expensesOut + closureReport.totals.refunds)}</div>
                </div>
              </div>
              {closureReport.channels.map((ch) => (
                <div key={ch.channel} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#172B46]">{ch.channel}</span>
                    <span className="font-mono text-sm font-extrabold tabular-nums text-[#172B46]">
                      {formatMoney(ch.netBalance)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Encaissements</span>
                      <span className="font-mono tabular-nums font-medium text-[#172B46]">
                        {formatMoney(ch.grossReceipts)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Autres recettes</span>
                      <span className="font-mono tabular-nums font-medium text-[#172B46]">
                        {formatMoney(ch.otherInflows)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Dépenses</span>
                      <span className="font-mono tabular-nums font-medium text-[#DC2626]">
                        {formatMoney(ch.expensesOut)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Remboursements</span>
                      <span className="font-mono tabular-nums font-medium text-[#DC2626]">
                        {formatMoney(ch.refunds)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Full Accounting Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F5F4F0]/80 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Canal</th>
                    <th className="py-3 px-4 text-right">Encaissements</th>
                    <th className="py-3 px-4 text-right">Autres recettes</th>
                    <th className="py-3 px-4 text-right">Dépenses</th>
                    <th className="py-3 px-4 text-right">Remboursements</th>
                    <th className="py-3 px-4 text-right">Solde net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {closureReport.channels.map((ch) => (
                    <tr key={ch.channel}>
                      <td className="py-3 px-4 font-semibold text-[#172B46]">{ch.channel}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatMoney(ch.grossReceipts)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatMoney(ch.otherInflows)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#DC2626]">
                        {formatMoney(ch.expensesOut)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#DC2626]">
                        {formatMoney(ch.refunds)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#172B46]">
                        {formatMoney(ch.netBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-[#F5F4F0] text-sm font-bold">
                    <td className="py-3 px-4">Total période</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatMoney(closureReport.totals.grossReceipts)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatMoney(closureReport.totals.otherInflows)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatMoney(closureReport.totals.expensesOut)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatMoney(closureReport.totals.refunds)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#27856F]">
                      {formatMoney(closureReport.totals.netBalance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[#172B46]">
                Journal des opérations ({journalRows.length})
              </h3>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={journalSearch}
                  onChange={(e) => setJournalSearch(e.target.value)}
                  placeholder="Rechercher reçu, réf., élève…"
                  className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 bg-[#F5F4F0] text-xs focus:bg-white focus:border-[#F28A45] focus:outline-none"
                />
              </div>
            </div>
            {journalRows.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-500">Aucune écriture trouvée.</p>
                {journalSearch.trim() ? (
                  <button
                    type="button"
                    onClick={() => setJournalSearch('')}
                    className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-[#F5F4F0] hover:bg-slate-100 text-xs font-semibold text-[#172B46]"
                  >
                    Effacer la recherche
                  </button>
                ) : (
                  canWriteOps && (
                    <button
                      type="button"
                      onClick={() => setOperationsTab('payments')}
                      className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-xs font-semibold text-white"
                    >
                      + Nouvel encaissement
                    </button>
                  )
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {journalRows.map((row) => {
                  const isDup = row.paymentObj && Number(row.paymentObj.receiptPrintCount || 0) >= 1;
                  return (
                    <div
                      key={`${row.collection}-${row.id}`}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#172B46] truncate">
                          {row.type} · {row.title}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          <span className="font-mono tabular-nums">{formatDate(row.date)}</span> · {row.detail}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            row.sign === '+' ? 'text-[#27856F]' : 'text-[#DC2626]'
                          }`}
                        >
                          {row.sign}
                          {formatMoney(row.amount)}
                        </span>
                        {row.paymentObj && (
                          <button
                            type="button"
                            onClick={() => void handlePrintReceipt(row.paymentObj!)}
                            title={isDup ? 'Réimprimer (DUPLICATA)' : 'Imprimer reçu double souche'}
                            className="min-h-[44px] sm:min-h-[40px] px-3 inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] hover:bg-[#F5F4F0]"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>{isDup ? 'Duplicata' : 'Reçu'}</span>
                          </button>
                        )}
                        {canWriteOps && (
                          <button
                            type="button"
                            onClick={() => void handleSoftDelete(row.collection, row.id, row.title)}
                            title="Supprimer"
                            aria-label={`Supprimer ${row.title}`}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-[#DC2626] hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
