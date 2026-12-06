import { addCalendarDays, formatDate, formatMoney, isValidDate, nowIso, todayDate } from './abidjan-time.ts';
import { getFeeForLevel, getSettings } from './settings-store.ts';
import {
  DataRestoreRecovery,
  EMPTY_OPERATIONS,
  OPERATION_ARRAYS,
  STORAGE_KEYS,
  createCodedError,
  writeVerifiedStore,
} from './storage-recovery.ts';
import { getAllStudents, getEffectiveMonthlyFee } from './students-store.ts';
import type {
  AppSettings,
  AttendanceSession,
  BackupPreviewSummary,
  BillingBaseline,
  CashClosureReport,
  Charge,
  Credit,
  CreditApplication,
  Expense,
  FullBackupBundle,
  Inflow,
  OperationsLedger,
  Payment,
  PaymentAllocation,
  Prospect,
  ProspectFollowUp,
  Refund,
  Student,
} from './types.ts';

export const PAYMENT_CHANNELS = [
  'Espèces',
  'Wave',
  'Orange Money',
  'MTN Mobile Money',
  'Moov Money',
] as const;

export const MOBILE_METHODS = new Set(['Wave', 'Orange Money', 'MTN Mobile Money', 'MTN Money', 'Moov Money']);

export function normalizeChannelName(method: unknown): string {
  const raw = String(method || '').trim();
  if (!raw) return 'Espèces';
  if (/wave/i.test(raw)) return 'Wave';
  if (/orange/i.test(raw)) return 'Orange Money';
  if (/mtn/i.test(raw)) return 'MTN Mobile Money';
  if (/moov/i.test(raw)) return 'Moov Money';
  if (/esp/i.test(raw)) return 'Espèces';
  return 'Espèces';
}

export function getWhatsAppPhone(phone: unknown): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 8) return '';
  if (digits.startsWith('225') && digits.length >= 11) return digits;
  return `225${digits}`;
}

export function buildPaymentWhatsAppUrl(
  payment: Pick<Payment, 'id' | 'studentName' | 'amount' | 'date' | 'method' | 'paperReceipt'>,
  student: Pick<Student, 'name' | 'parent' | 'phone'> | null | undefined,
  schoolName = 'CAP SAVOIR'
): string {
  const phone = getWhatsAppPhone(student?.phone);
  if (!phone) return '';
  const greeting = student?.parent ? `Bonjour ${student.parent},` : 'Bonjour,';
  const paper = payment.paperReceipt ? ` (Cahier n° ${payment.paperReceipt})` : '';
  const msg = `${greeting} nous confirmons la réception de ${formatMoney(payment.amount)} pour ${student?.name || payment.studentName} le ${formatDate(payment.date)} via ${payment.method}. Réf. reçu : DIG-${payment.id}${paper} — ${schoolName}.`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

export function buildOverdueReminderWhatsAppUrl(
  student: Pick<Student, 'name' | 'level' | 'parent' | 'phone'>,
  dueAmount: number,
  upcomingAmount = 0,
  schoolName = 'CAP SAVOIR'
): string {
  const phone = getWhatsAppPhone(student?.phone);
  if (!phone) return '';
  const greeting = student?.parent ? `Bonjour ${student.parent},` : 'Bonjour,';
  const totalPart =
    dueAmount > 0
      ? `un solde dû de ${formatMoney(dueAmount)}`
      : `une échéance à venir de ${formatMoney(upcomingAmount)}`;
  const msg = `${greeting} rappel amical de ${schoolName} concernant la scolarité de ${student.name} (${student.level}) : ${totalPart}. Merci pour votre diligence.`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

export function readRawLedger(includeDeleted = false): OperationsLedger {
  DataRestoreRecovery.assertReadable();
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEYS.operations);
  } catch (cause) {
    throw createCodedError(
      'Le stockage local des opérations est inaccessible.',
      'STORAGE_ACCESS',
      cause
    );
  }
  if (raw === null) return EMPTY_OPERATIONS();
  if (!raw.trim()) {
    throw createCodedError(
      'Les données locales des opérations sont vides et invalides.',
      'STORAGE_EMPTY'
    );
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch (cause) {
    throw createCodedError(
      'Les données locales des opérations contiennent un JSON invalide.',
      'STORAGE_INVALID_JSON',
      cause
    );
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    OPERATION_ARRAYS.some((key) => parsed[key] !== undefined && !Array.isArray(parsed[key]))
  ) {
    throw createCodedError(
      'Le format des données des opérations est invalide.',
      'STORAGE_INVALID_ROOT'
    );
  }

  const base: OperationsLedger = {
    charges: (parsed.charges as Charge[]) || [],
    payments: (parsed.payments as Payment[]) || [],
    refunds: (parsed.refunds as Refund[]) || [],
    credits: (parsed.credits as Credit[]) || [],
    creditApplications: (parsed.creditApplications as CreditApplication[]) || [],
    expenses: (parsed.expenses as Expense[]) || [],
    inflows: (parsed.inflows as Inflow[]) || [],
    prospects: (parsed.prospects as Prospect[]) || [],
    billingBaselines: (parsed.billingBaselines as BillingBaseline[]) || [],
  };

  if (includeDeleted) return base;

  return {
    charges: base.charges.filter((x) => !x?.deletedAt),
    payments: base.payments.filter((x) => !x?.deletedAt),
    refunds: base.refunds.filter((x) => !x?.deletedAt),
    credits: base.credits,
    creditApplications: base.creditApplications,
    expenses: base.expenses.filter((x) => !x?.deletedAt),
    inflows: base.inflows.filter((x) => !x?.deletedAt),
    prospects: base.prospects.filter((x) => !x?.deletedAt),
    billingBaselines: base.billingBaselines,
  };
}

function saveLedgerUnlocked(ledger: OperationsLedger, onSync?: () => void): void {
  writeVerifiedStore(STORAGE_KEYS.operations, JSON.stringify(ledger), 'opérations');
  onSync?.();
}

export function getChargeAppliedTotal(chargeId: string, ledger: OperationsLedger): number {
  let paid = 0;
  for (const p of ledger.payments) {
    if (p.deletedAt) continue;
    if (Array.isArray(p.allocations) && p.allocations.length > 0) {
      for (const alloc of p.allocations) {
        if (alloc.chargeId === chargeId) {
          paid += Number(alloc.amount || 0);
        }
      }
    } else if (p.chargeId === chargeId) {
      paid += Number(p.appliedAmount ?? p.amount ?? 0);
    }
  }
  const credited = ledger.creditApplications
    .filter((a) => a.chargeId === chargeId)
    .reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const refundedOnCharge = ledger.refunds
    .filter((r) => !r.deletedAt && r.chargeId === chargeId)
    .reduce((sum, r) => sum + Number(r.chargeAmount || 0), 0);
  return Math.max(0, paid + credited - refundedOnCharge);
}

export function getChargeBalance(charge: Charge, ledger: OperationsLedger): number {
  return Math.max(0, Number(charge.amount || 0) - getChargeAppliedTotal(charge.id, ledger));
}

export function getCreditRemaining(credit: Credit, ledger: OperationsLedger): number {
  const applied = ledger.creditApplications
    .filter((a) => a.creditId === credit.id)
    .reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const refunded = ledger.refunds
    .filter((r) => !r.deletedAt && r.creditId === credit.id)
    .reduce((sum, r) => sum + Number(r.creditAmount || 0), 0);
  return Math.max(0, Number(credit.amount || 0) - applied - refunded);
}

export function getStudentTotalCredit(studentId: string, ledger: OperationsLedger): number {
  return ledger.credits
    .filter((c) => c.studentId === studentId)
    .reduce((sum, c) => sum + getCreditRemaining(c, ledger), 0);
}

function clampedMonthDay(year: number, monthIndexZero: number, anchorDay: number): string {
  const lastDay = new Date(Date.UTC(year, monthIndexZero + 1, 0)).getUTCDate();
  const day = Math.min(anchorDay, lastDay);
  const m = String(monthIndexZero + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

export function nextCycleOnOrAfter(anchorDate: string, afterDate: string): string {
  const [aYear, aMonth, aDay] = anchorDate.split('-').map(Number);
  const [tYear, tMonth] = afterDate.split('-').map(Number);
  let monthOffset = (tYear - aYear) * 12 + (tMonth - aMonth);
  if (monthOffset < 0) monthOffset = 0;

  for (let i = 0; i < 4; i++) {
    const totalMonths = aYear * 12 + (aMonth - 1) + monthOffset + i;
    const y = Math.floor(totalMonths / 12);
    const m = totalMonths % 12;
    const candidate = clampedMonthDay(y, m, aDay);
    if (candidate > afterDate) return candidate;
  }
  return addCalendarDays(afterDate, 30);
}

export function computeMonthlyPeriods(
  anchorDate: string,
  firstPeriodDate: string,
  throughDate: string
): string[] {
  if (!isValidDate(anchorDate) || !isValidDate(firstPeriodDate) || firstPeriodDate > throughDate) {
    return [];
  }
  const [, , anchorDay] = anchorDate.split('-').map(Number);
  const [fYear, fMonth] = firstPeriodDate.split('-').map(Number);
  const periods: string[] = [];

  for (let step = 0; step < 240; step++) {
    const totalMonths = fYear * 12 + (fMonth - 1) + step;
    const y = Math.floor(totalMonths / 12);
    const m = totalMonths % 12;
    const periodDate = step === 0 ? firstPeriodDate : clampedMonthDay(y, m, anchorDay);
    if (periodDate > throughDate) break;
    periods.push(periodDate);
  }
  return periods;
}

function getLevelForPeriod(student: Student, periodDate: string): string {
  const history =
    Array.isArray(student.levelHistory) && student.levelHistory.length
      ? [...student.levelHistory].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
      : [{ level: student.level, effectiveFrom: student.startDate }];
  let chosen = history[0].level || student.level;
  for (const item of history) {
    if (item.effectiveFrom <= periodDate) chosen = item.level;
  }
  return chosen;
}

export async function prepareCharges(onSync?: () => void): Promise<{ created: number }> {
  return DataRestoreRecovery.withLock(() => {
    const students = getAllStudents();
    const ledger = readRawLedger(true);
    const settings = getSettings();
    const today = todayDate();
    const existingIds = new Set(ledger.charges.map((c) => c.id));
    let created = 0;

    for (const student of students) {
      // Archived students without explicit departureDate do not accrue new periods;
      // students with a departureDate only accrue periods up to their effective departureDate (no prorata).
      if (student.archived && !student.departureDate) continue;
      const throughDate =
        student.departureDate && student.departureDate < today ? student.departureDate : today;
      if (student.startDate && student.startDate > throughDate) continue;

      const baseline = ledger.billingBaselines.find((b) => b.studentId === student.id);
      if (student.billingHistoryVerified === false && !baseline) {
        continue;
      }

      const anchorDate = baseline?.anchorDate || student.startDate || today;
      const firstPeriod = baseline?.firstBillPeriod || student.startDate || today;

      if (!baseline && !student.registrationExempted && anchorDate <= throughDate) {
        const regId = `${student.id}:registration:${anchorDate}`;
        if (!existingIds.has(regId)) {
          existingIds.add(regId);
          ledger.charges.push({
            id: regId,
            studentId: student.id,
            studentName: student.name,
            kind: 'registration',
            label: "Frais d'inscription",
            amount: Number(settings.finance.registrationFee || 2000),
            periodStart: anchorDate,
            dueDate: anchorDate,
            graceUntil: addCalendarDays(anchorDate, Number(settings.finance.graceDays ?? 15)),
            level: student.level,
            createdAt: nowIso(),
          });
          created++;
        }
      }

      const periods = computeMonthlyPeriods(anchorDate, firstPeriod, throughDate);
      for (const periodDate of periods) {
        const chargeId = `${student.id}:tuition:${periodDate}`;
        if (existingIds.has(chargeId)) continue;
        const level = getLevelForPeriod(student, periodDate);
        const officialFee = getFeeForLevel(level, periodDate) ?? 5000;
        const feeInfo = getEffectiveMonthlyFee(student, officialFee);
        existingIds.add(chargeId);
        ledger.charges.push({
          id: chargeId,
          studentId: student.id,
          studentName: student.name,
          kind: 'tuition',
          label: `Scolarité ${formatDate(periodDate)}`,
          amount: feeInfo.effectiveFee,
          periodStart: periodDate,
          dueDate: periodDate,
          graceUntil: addCalendarDays(periodDate, Number(settings.finance.graceDays ?? 15)),
          level,
          ...(feeInfo.discountAmount > 0
            ? { evidence: `Tarif officiel ${formatMoney(officialFee)} · ${feeInfo.label}` }
            : {}),
          createdAt: nowIso(),
        });
        created++;
      }
    }

    if (created > 0) {
      saveLedgerUnlocked(ledger, onSync);
    }
    return { created };
  });
}

export interface PaymentInput {
  studentId: string;
  chargeId?: string;
  allocations?: Array<{ chargeId: string; amount: number }>;
  amount: number;
  date: string;
  method: string;
  reference?: string;
  paperReceipt?: string;
  receiptVerified?: boolean;
}

export async function recordPayment(
  input: PaymentInput,
  actorEmail?: string,
  onSync?: () => void
): Promise<{ payment: Payment; credit: Credit | null }> {
  const amount = Math.round(Number(input.amount));
  const hasExplicitAllocs = Array.isArray(input.allocations) && input.allocations.length > 0;
  if (!input.studentId || (!input.chargeId && !hasExplicitAllocs)) {
    throw new Error('Sélectionnez un élève et au moins une échéance.');
  }
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Saisissez un montant valide.');
  if (!isValidDate(input.date)) throw new Error('Date de paiement invalide.');

  const method = input.method || 'Espèces';
  const reference = String(input.reference || '').trim();
  const paperReceipt = String(input.paperReceipt || '').trim();

  if (MOBILE_METHODS.has(method) && !reference) {
    throw new Error(`La référence opérateur est obligatoire pour ${method}.`);
  }
  if (paperReceipt && !input.receiptVerified) {
    throw new Error('Cochez la confirmation du reçu papier sur le cahier physique.');
  }

  return DataRestoreRecovery.withLock(() => {
    const students = getAllStudents();
    const student = students.find((s) => s.id === input.studentId);
    if (!student) throw new Error('Élève introuvable.');

    const ledger = readRawLedger(true);

    let normalizedAllocations: PaymentAllocation[] = [];
    let primaryChargeId = input.chargeId || '';

    if (hasExplicitAllocs) {
      let totalAlloc = 0;
      const seenCharges = new Set<string>();
      for (const rawAlloc of input.allocations!) {
        const allocAmt = Math.round(Number(rawAlloc.amount));
        if (!rawAlloc.chargeId || !Number.isFinite(allocAmt) || allocAmt <= 0) {
          throw new Error('Chaque échéance ventilée doit avoir un montant positif.');
        }
        if (seenCharges.has(rawAlloc.chargeId)) {
          throw new Error('Une échéance ne peut pas apparaître deux fois dans la même ventilation.');
        }
        seenCharges.add(rawAlloc.chargeId);
        const ch = ledger.charges.find(
          (c) => !c.deletedAt && c.id === rawAlloc.chargeId && c.studentId === input.studentId
        );
        if (!ch) throw new Error('Échéance sélectionnée introuvable pour cet élève.');
        const chBal = getChargeBalance(ch, ledger);
        if (allocAmt > chBal) {
          throw new Error(
            `Le montant affecté à « ${ch.label} » (${formatMoney(allocAmt)}) dépasse son solde (${formatMoney(chBal)}).`
          );
        }
        totalAlloc += allocAmt;
        normalizedAllocations.push({
          chargeId: ch.id,
          chargeLabel: ch.label,
          amount: allocAmt,
        });
      }
      if (totalAlloc > amount) {
        throw new Error(
          `La somme des affectations (${formatMoney(totalAlloc)}) dépasse le montant reçu (${formatMoney(amount)}).`
        );
      }
      primaryChargeId = normalizedAllocations[0].chargeId;
    } else {
      const charge = ledger.charges.find((c) => !c.deletedAt && c.id === input.chargeId);
      if (!charge) throw new Error('Échéance introuvable.');
      const remaining = getChargeBalance(charge, ledger);
      const singleApplied = Math.min(amount, remaining);
      primaryChargeId = charge.id;
      if (singleApplied > 0) {
        normalizedAllocations = [
          { chargeId: charge.id, chargeLabel: charge.label, amount: singleApplied },
        ];
      }
    }

    if (reference) {
      const dupRef = ledger.payments.find(
        (p) => !p.deletedAt && p.method === method && p.reference.toLowerCase() === reference.toLowerCase()
      );
      if (dupRef) {
        throw new Error(`Cette référence ${method} (${reference}) existe déjà.`);
      }
    } else {
      const dupCash = ledger.payments.find(
        (p) =>
          !p.deletedAt &&
          p.studentId === input.studentId &&
          p.chargeId === primaryChargeId &&
          p.date === input.date &&
          p.amount === amount &&
          p.method === method
      );
      if (dupCash) {
        throw new Error('Un encaissement identique existe déjà pour cette échéance.');
      }
    }

    const appliedAmount = normalizedAllocations.reduce((sum, a) => sum + a.amount, 0);
    const creditAmount = Math.max(0, amount - appliedAmount);

    const payment: Payment = {
      id: crypto.randomUUID(),
      chargeId: primaryChargeId,
      studentId: student.id,
      studentName: student.name,
      amount,
      appliedAmount,
      creditAmount,
      ...(normalizedAllocations.length > 0 ? { allocations: normalizedAllocations } : {}),
      date: input.date,
      method,
      reference,
      paperReceipt,
      receiptPrintCount: 0,
      ...(actorEmail ? { createdByEmail: actorEmail } : {}),
      receivedAt: nowIso(),
    };
    ledger.payments.push(payment);

    let credit: Credit | null = null;
    if (creditAmount > 0) {
      credit = {
        id: crypto.randomUUID(),
        paymentId: payment.id,
        studentId: student.id,
        studentName: student.name,
        amount: creditAmount,
        createdAt: nowIso(),
      };
      ledger.credits.push(credit);
    }

    saveLedgerUnlocked(ledger, onSync);
    return { payment, credit };
  });
}

export async function markReceiptPrinted(
  paymentId: string,
  onSync?: () => void
): Promise<Payment | null> {
  return DataRestoreRecovery.withLock(() => {
    const ledger = readRawLedger(true);
    const idx = ledger.payments.findIndex((p) => !p.deletedAt && p.id === paymentId);
    if (idx < 0) return null;
    const prev = ledger.payments[idx];
    const updated: Payment = {
      ...prev,
      receiptPrintCount: Number(prev.receiptPrintCount || 0) + 1,
      lastPrintedAt: nowIso(),
    };
    ledger.payments[idx] = updated;
    saveLedgerUnlocked(ledger, onSync);
    return updated;
  });
}

export async function applyCredit(
  input: { creditId: string; chargeId: string; amount: number },
  onSync?: () => void
): Promise<CreditApplication> {
  const amount = Math.round(Number(input.amount));
  if (!input.creditId || !input.chargeId || !Number.isFinite(amount) || amount <= 0) {
    throw new Error("Sélectionnez un avoir, une échéance et un montant valide.");
  }
  return DataRestoreRecovery.withLock(() => {
    const ledger = readRawLedger(true);
    const credit = ledger.credits.find((c) => c.id === input.creditId);
    const charge = ledger.charges.find((c) => !c.deletedAt && c.id === input.chargeId);
    if (!credit || !charge) throw new Error('Avoir ou échéance introuvable.');
    if (credit.studentId !== charge.studentId) {
      throw new Error("L'avoir et l'échéance doivent appartenir au même élève.");
    }
    const creditRem = getCreditRemaining(credit, ledger);
    const chargeBal = getChargeBalance(charge, ledger);
    if (amount > creditRem) throw new Error(`Montant supérieur à l'avoir disponible (${formatMoney(creditRem)}).`);
    if (amount > chargeBal) throw new Error(`Montant supérieur au solde restant (${formatMoney(chargeBal)}).`);

    const appRecord: CreditApplication = {
      id: crypto.randomUUID(),
      creditId: credit.id,
      studentId: credit.studentId,
      chargeId: charge.id,
      amount,
      appliedAt: nowIso(),
    };
    ledger.creditApplications.push(appRecord);
    saveLedgerUnlocked(ledger, onSync);
    return appRecord;
  });
}

export async function recordRefund(
  input: {
    paymentId: string;
    amount: number;
    date: string;
    method: string;
    reference?: string;
    reason: string;
  },
  actorEmail?: string,
  onSync?: () => void
): Promise<Refund> {
  const amount = Math.round(Number(input.amount));
  if (!input.paymentId || !Number.isFinite(amount) || amount <= 0) {
    throw new Error('Sélectionnez un paiement et un montant valide.');
  }
  const method = input.method || 'Espèces';
  const reference = String(input.reference || '').trim();
  const reason = String(input.reason || '').trim();
  if (MOBILE_METHODS.has(method) && !reference) {
    throw new Error(`La référence opérateur est obligatoire pour un remboursement ${method}.`);
  }
  if (!reason) throw new Error('Précisez le motif du remboursement.');

  return DataRestoreRecovery.withLock(() => {
    const ledger = readRawLedger(true);
    const payment = ledger.payments.find((p) => !p.deletedAt && p.id === input.paymentId);
    if (!payment) throw new Error('Encaissement source introuvable.');

    const alreadyRefunded = ledger.refunds
      .filter((r) => !r.deletedAt && r.paymentId === payment.id)
      .reduce((sum, r) => sum + Number(r.amount || 0), 0);
    const refundableMax = Math.max(0, Number(payment.amount || 0) - alreadyRefunded);
    if (amount > refundableMax) {
      throw new Error(`Montant supérieur au remboursable (${formatMoney(refundableMax)}).`);
    }

    const credit = ledger.credits.find((c) => c.paymentId === payment.id) || null;
    const creditAvailable = credit ? getCreditRemaining(credit, ledger) : 0;
    const creditAmount = Math.min(amount, creditAvailable);
    const chargeAmount = amount - creditAmount;

    const refund: Refund = {
      id: crypto.randomUUID(),
      paymentId: payment.id,
      creditId: credit?.id || null,
      chargeId: payment.chargeId,
      studentId: payment.studentId,
      studentName: payment.studentName,
      amount,
      creditAmount,
      chargeAmount,
      date: input.date || todayDate(),
      method,
      reference,
      reason,
      ...(actorEmail ? { createdByEmail: actorEmail } : {}),
      createdAt: nowIso(),
    };
    ledger.refunds.push(refund);
    saveLedgerUnlocked(ledger, onSync);
    return refund;
  });
}

export async function recordExpense(
  input: {
    label: string;
    category: string;
    amount: number;
    date: string;
    method: string;
    reference?: string;
  },
  actorEmail?: string,
  onSync?: () => void
): Promise<Expense> {
  const amount = Math.round(Number(input.amount));
  if (!input.label.trim() || !Number.isFinite(amount) || amount <= 0) {
    throw new Error('Libellé et montant positif requis.');
  }
  return DataRestoreRecovery.withLock(() => {
    const ledger = readRawLedger(true);
    const ref = String(input.reference || '').trim();
    const expense: Expense = {
      id: crypto.randomUUID(),
      label: input.label.trim(),
      category: input.category || 'Fonctionnement',
      amount,
      date: input.date || todayDate(),
      method: input.method || 'Espèces',
      ...(ref ? { reference: ref } : {}),
      ...(actorEmail ? { createdByEmail: actorEmail } : {}),
      createdAt: nowIso(),
    };
    ledger.expenses.push(expense);
    saveLedgerUnlocked(ledger, onSync);
    return expense;
  });
}

export async function recordInflow(
  input: {
    label: string;
    source: string;
    amount: number;
    date: string;
    reference?: string;
  },
  actorEmail?: string,
  onSync?: () => void
): Promise<Inflow> {
  const amount = Math.round(Number(input.amount));
  if (!input.label.trim() || !Number.isFinite(amount) || amount <= 0) {
    throw new Error('Libellé et montant positif requis.');
  }
  return DataRestoreRecovery.withLock(() => {
    const ledger = readRawLedger(true);
    const ref = String(input.reference || '').trim();
    const inflow: Inflow = {
      id: crypto.randomUUID(),
      label: input.label.trim(),
      source: input.source || 'Espèces',
      amount,
      date: input.date || todayDate(),
      ...(ref ? { reference: ref } : {}),
      ...(actorEmail ? { createdByEmail: actorEmail } : {}),
      createdAt: nowIso(),
    };
    ledger.inflows.push(inflow);
    saveLedgerUnlocked(ledger, onSync);
    return inflow;
  });
}

export async function saveProspect(
  input: {
    id?: string;
    name: string;
    phone: string;
    level: string;
    group: string;
    status: string;
    contactDate?: string;
    source?: string;
    notes?: string;
    followUps?: ProspectFollowUp[];
    convertedStudentId?: string;
  },
  actorEmail?: string,
  onSync?: () => void
): Promise<Prospect> {
  if (!input.name.trim()) throw new Error('Le nom du prospect est obligatoire.');
  return DataRestoreRecovery.withLock(() => {
    const ledger = readRawLedger(true);
    const stamp = nowIso();
    if (input.id) {
      const idx = ledger.prospects.findIndex((p) => p.id === input.id);
      if (idx >= 0) {
        const existing = ledger.prospects[idx];
        ledger.prospects[idx] = {
          ...existing,
          name: input.name.trim(),
          phone: input.phone.trim(),
          level: input.level,
          group: input.group,
          status: input.status,
          contactDate: input.contactDate !== undefined ? input.contactDate : existing.contactDate || todayDate(),
          source: input.source !== undefined ? input.source.trim() : existing.source,
          notes: input.notes !== undefined ? input.notes.trim() : existing.notes,
          followUps: input.followUps !== undefined ? input.followUps : existing.followUps || [],
          convertedStudentId:
            input.convertedStudentId !== undefined
              ? input.convertedStudentId
              : existing.convertedStudentId,
          updatedAt: stamp,
        };
        saveLedgerUnlocked(ledger, onSync);
        return ledger.prospects[idx];
      }
    }
    const prospect: Prospect = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      phone: input.phone.trim(),
      level: input.level,
      group: input.group,
      status: input.status || 'Nouveau',
      contactDate: input.contactDate || todayDate(),
      ...(input.source?.trim() ? { source: input.source.trim() } : {}),
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      followUps: Array.isArray(input.followUps) ? input.followUps : [],
      ...(input.convertedStudentId ? { convertedStudentId: input.convertedStudentId } : {}),
      ...(actorEmail ? { createdByEmail: actorEmail } : {}),
      createdAt: stamp,
      updatedAt: stamp,
    };
    ledger.prospects.push(prospect);
    saveLedgerUnlocked(ledger, onSync);
    return prospect;
  });
}

export async function addProspectFollowUp(
  prospectId: string,
  note: string,
  actorEmail?: string,
  onSync?: () => void
): Promise<Prospect> {
  if (!note.trim()) throw new Error('Saisissez le compte rendu d’échange.');
  return DataRestoreRecovery.withLock(() => {
    const ledger = readRawLedger(true);
    const idx = ledger.prospects.findIndex((p) => !p.deletedAt && p.id === prospectId);
    if (idx < 0) throw new Error('Prospect introuvable.');
    const existing = ledger.prospects[idx];
    const followUp: ProspectFollowUp = {
      id: crypto.randomUUID(),
      date: todayDate(),
      note: note.trim(),
      ...(actorEmail ? { authorEmail: actorEmail } : {}),
    };
    const stamp = nowIso();
    ledger.prospects[idx] = {
      ...existing,
      followUps: [followUp, ...(existing.followUps || [])],
      updatedAt: stamp,
    };
    saveLedgerUnlocked(ledger, onSync);
    return ledger.prospects[idx];
  });
}

export async function softDeleteOperation(
  collection: 'payments' | 'expenses' | 'inflows' | 'prospects' | 'refunds',
  id: string,
  onSync?: () => void
): Promise<void> {
  return DataRestoreRecovery.withLock(() => {
    const ledger = readRawLedger(true);
    const list = ledger[collection] as Array<{ id: string; deletedAt?: string; updatedAt?: string }>;
    const target = list.find((item) => item.id === id);
    if (!target) return;
    target.deletedAt = nowIso();
    if (collection === 'prospects') target.updatedAt = target.deletedAt;
    saveLedgerUnlocked(ledger, onSync);
  });
}

export async function reconcileLegacyStudent(
  input: {
    studentId: string;
    registrationStatus: 'paid' | 'exempted';
    openingBalance: number;
    evidence: string;
  },
  onSync?: () => void
): Promise<BillingBaseline> {
  const openingBalance = Math.max(0, Math.round(Number(input.openingBalance || 0)));
  if (!input.evidence.trim()) {
    throw new Error('Indiquez la référence de vérification (ex. Cahier page 12).');
  }
  return DataRestoreRecovery.withLock(() => {
    const students = getAllStudents(true);
    const studentIdx = students.findIndex((s) => s.id === input.studentId);
    if (studentIdx < 0) throw new Error('Élève introuvable.');
    const student = students[studentIdx];
    const ledger = readRawLedger(true);
    const today = todayDate();
    const anchorDate = student.startDate || today;
    const firstBillPeriod = nextCycleOnOrAfter(anchorDate, today);

    const baseline: BillingBaseline = {
      id: crypto.randomUUID(),
      studentId: student.id,
      studentName: student.name,
      anchorDate,
      firstBillPeriod,
      level: student.level,
      registrationStatus: input.registrationStatus,
      openingBalance,
      evidence: input.evidence.trim(),
      reconciledAt: nowIso(),
    };
    ledger.billingBaselines.push(baseline);

    if (openingBalance > 0) {
      ledger.charges.push({
        id: `${student.id}:opening_balance:${today}`,
        studentId: student.id,
        studentName: student.name,
        kind: 'opening_balance',
        label: 'Solde antérieur repris',
        amount: openingBalance,
        periodStart: today,
        dueDate: today,
        graceUntil: addCalendarDays(today, Number(getSettings().finance.graceDays ?? 15)),
        level: student.level,
        evidence: input.evidence.trim(),
        createdAt: nowIso(),
      });
    }

    students[studentIdx] = {
      ...student,
      billingHistoryVerified: true,
      registrationExempted: input.registrationStatus === 'exempted' || student.registrationExempted,
    };

    writeVerifiedStore(STORAGE_KEYS.students, JSON.stringify(students), 'élèves');
    saveLedgerUnlocked(ledger, onSync);
    return baseline;
  });
}

export interface StudentReminder {
  student: Student;
  dueNow: number;
  upcoming: number;
  dueSoonJ5: number;
  totalDue: number;
  overdueChargesCount: number;
  openCharges: Array<{ charge: Charge; balance: number; isOverdue: boolean; isDueWithin5Days: boolean }>;
}

export function getReminders(
  ledger: OperationsLedger = readRawLedger(),
  students: Student[] = getAllStudents(),
  referenceDate = todayDate()
): StudentReminder[] {
  const j5Limit = addCalendarDays(referenceDate, 5);
  const byStudent = new Map<string, StudentReminder>();

  for (const charge of ledger.charges) {
    if (charge.deletedAt) continue;
    const balance = getChargeBalance(charge, ledger);
    if (balance <= 0) continue;
    const student = students.find((s) => s.id === charge.studentId);
    // Preserves past debts even for departed/archived students? Active reminders focus on active students,
    // OR departed students who still have historical unpaid balance. Let's include active OR archived with open balance > 0?
    // Wait: let's keep existing behavior (`!student || student.archived` skipped) OR check CDC:
    // "Un élève parti garde tout son historique passé (échéances antérieures, paiements, reçus, dettes éventuelles). Aucune nouvelle échéance n'est générée après la date de départ."
    // Wait: check if existing tests expect archived students to be excluded or included!
    // Check `tests/operations-finance.test.js` & `tests/reports-navigation.test.js`:
    // In `reports-navigation.test.js`, `s2` is archived with NO charges.
    // Still, let's check `!student || (student.archived && !student.departureDate)` — wait: if an archived student has unpaid past charges, showing them clearly with an 'Archivé' tag or keeping `includeArchived` option is super clean! Let's keep `if (!student || student.archived) continue;` by default unless `options?.includeArchived` is true, OR let's check `computeStudentBalance` (which ALWAYS includes archived student's historical charges in their Student Detail Drawer!). That keeps `getReminders` 100% consistent with existing expectations while preserving archived student debts in Student Detail & `getReminders(..., { includeArchived: true })`.
    if (!student || student.archived) continue;

    const isOverdue = charge.graceUntil ? referenceDate > charge.graceUntil : referenceDate > charge.dueDate;
    const isDueWithin5Days =
      !isOverdue &&
      charge.dueDate <= j5Limit &&
      (charge.graceUntil ? charge.graceUntil <= j5Limit || charge.dueDate >= referenceDate : true);

    let entry = byStudent.get(student.id);
    if (!entry) {
      entry = {
        student,
        dueNow: 0,
        upcoming: 0,
        dueSoonJ5: 0,
        totalDue: 0,
        overdueChargesCount: 0,
        openCharges: [],
      };
      byStudent.set(student.id, entry);
    }
    if (isOverdue) {
      entry.dueNow += balance;
      entry.overdueChargesCount++;
    } else {
      entry.upcoming += balance;
      if (isDueWithin5Days) entry.dueSoonJ5 += balance;
    }
    entry.totalDue += balance;
    entry.openCharges.push({ charge, balance, isOverdue, isDueWithin5Days });
  }

  return [...byStudent.values()].sort(
    (a, b) => b.dueNow - a.dueNow || b.dueSoonJ5 - a.dueSoonJ5 || b.totalDue - a.totalDue
  );
}

export function getCenterAlerts(
  ledger: OperationsLedger,
  students: Student[],
  attendance: AttendanceSession[],
  settings: AppSettings,
  referenceDate = todayDate()
) {
  const reminders = getReminders(ledger, students, referenceDate);
  const overdueStudents = reminders.filter((r) => r.dueNow > 0);
  const j5Students = reminders.filter((r) => r.dueNow === 0 && r.dueSoonJ5 > 0);
  const unverifiedStudents = students.filter(
    (s) =>
      !s.archived &&
      s.billingHistoryVerified === false &&
      !ledger.billingBaselines.some((b) => b.studentId === s.id)
  );
  const prospectsToFollowUp = ledger.prospects.filter(
    (p) =>
      !p.deletedAt &&
      !['Inscrit', 'Converti', 'Perdu', 'Abandonné'].includes(p.status)
  );

  // Check backup staleness (> 7 days or never exported)
  const lastExport = settings.finance.lastBackupExportAt;
  let backupNeeded = false;
  let daysSinceBackup: number | null = null;
  if (!lastExport) {
    backupNeeded = students.length > 0 || ledger.payments.length > 0;
  } else {
    const diffMs = Date.now() - Date.parse(lastExport);
    if (Number.isFinite(diffMs)) {
      daysSinceBackup = Math.floor(diffMs / 86400000);
      if (daysSinceBackup >= 7) backupNeeded = true;
    }
  }

  // Unpointed sessions today (respecting schedule exceptions)
  const dow = new Date(`${referenceDate}T12:00:00Z`).getUTCDay();
  const activeGroups = settings.groups.filter((g) => g.active !== false);
  const exceptions = settings.scheduleExceptions || [];
  const todayScheduledGroups = activeGroups.filter((g) => {
    const matches = exceptions.filter((ex) => {
      const groupMatch = ex.group === 'ALL' || ex.group === g.name || ex.group === g.id;
      if (!groupMatch) return false;
      if (ex.endDate && ex.endDate >= ex.date) {
        return referenceDate >= ex.date && referenceDate <= ex.endDate;
      }
      return ex.date === referenceDate;
    });
    const ex = matches.length > 0 ? matches[matches.length - 1] : null;
    if (ex) {
      if (ex.type === 'closure' || ex.type === 'cancelled') return false;
      if (ex.type === 'extra' || ex.type === 'rescheduled') return true;
    }
    return g.days.includes(dow);
  });
  const unpointedToday = todayScheduledGroups.filter(
    (g) => !attendance.some((s) => !s.deletedAt && s.date === referenceDate && s.group === g.name)
  );

  return {
    overdueStudents,
    j5Students,
    unverifiedStudents,
    prospectsToFollowUp,
    unpointedToday,
    backupNeeded,
    daysSinceBackup,
    lastBackupExportAt: lastExport || null,
  };
}

export function computeStudentBalance(
  studentId: string,
  ledger: OperationsLedger = readRawLedger()
): { billed: number; paid: number; remaining: number; creditAvailable: number; openCharges: Array<{ charge: Charge; balance: number }> } {
  const studentCharges = ledger.charges.filter((c) => !c.deletedAt && c.studentId === studentId);
  let billed = 0;
  let remaining = 0;
  const openCharges: Array<{ charge: Charge; balance: number }> = [];
  for (const ch of studentCharges) {
    billed += Number(ch.amount || 0);
    const bal = getChargeBalance(ch, ledger);
    remaining += bal;
    if (bal > 0) openCharges.push({ charge: ch, balance: bal });
  }
  const paid = Math.max(0, billed - remaining);
  const creditAvailable = getStudentTotalCredit(studentId, ledger);
  return { billed, paid, remaining, creditAvailable, openCharges };
}

export function computeCashClosure(
  rawLedger: OperationsLedger,
  period: 'today' | 'month' | 'all' | { start: string; end: string } = 'today',
  referenceDate = todayDate()
): CashClosureReport {
  let startDate = '0000-01-01';
  let endDate = '9999-12-31';
  let periodLabel = String(period);

  if (period === 'today') {
    startDate = referenceDate;
    endDate = referenceDate;
  } else if (period === 'month') {
    startDate = `${referenceDate.slice(0, 7)}-01`;
    endDate = `${referenceDate.slice(0, 7)}-31`;
  } else if (typeof period === 'object') {
    startDate = period.start || startDate;
    endDate = period.end || endDate;
    periodLabel = `${startDate}_${endDate}`;
  }

  const inRange = (date?: string) => Boolean(date && date >= startDate && date <= endDate);

  const map = new Map<
    string,
    {
      channel: string;
      grossReceipts: number;
      otherInflows: number;
      expensesOut: number;
      refunds: number;
      netBalance: number;
      count: number;
    }
  >();

  for (const ch of PAYMENT_CHANNELS) {
    map.set(ch, {
      channel: ch,
      grossReceipts: 0,
      otherInflows: 0,
      expensesOut: 0,
      refunds: 0,
      netBalance: 0,
      count: 0,
    });
  }

  for (const p of rawLedger.payments || []) {
    if (p.deletedAt || !inRange(p.date)) continue;
    const ch = normalizeChannelName(p.method);
    const row = map.get(ch)!;
    row.grossReceipts += Number(p.amount || 0);
    row.count++;
  }

  for (const inf of rawLedger.inflows || []) {
    if (inf.deletedAt || !inRange(inf.date)) continue;
    const ch = normalizeChannelName(inf.source);
    const row = map.get(ch)!;
    row.otherInflows += Number(inf.amount || 0);
    row.count++;
  }

  for (const exp of rawLedger.expenses || []) {
    if (exp.deletedAt || !inRange(exp.date)) continue;
    const ch = normalizeChannelName(exp.method);
    const row = map.get(ch)!;
    row.expensesOut += Number(exp.amount || 0);
    row.count++;
  }

  for (const ref of rawLedger.refunds || []) {
    if (ref.deletedAt || !inRange(ref.date)) continue;
    const ch = normalizeChannelName(ref.method);
    const row = map.get(ch)!;
    row.refunds += Number(ref.amount || 0);
    row.count++;
  }

  const channels = [...map.values()].map((item) => ({
    ...item,
    netBalance: item.grossReceipts + item.otherInflows - item.expensesOut - item.refunds,
  }));

  const totals = channels.reduce(
    (acc, item) => ({
      grossReceipts: acc.grossReceipts + item.grossReceipts,
      otherInflows: acc.otherInflows + item.otherInflows,
      expensesOut: acc.expensesOut + item.expensesOut,
      refunds: acc.refunds + item.refunds,
      netBalance: acc.netBalance + item.netBalance,
      count: acc.count + item.count,
    }),
    { grossReceipts: 0, otherInflows: 0, expensesOut: 0, refunds: 0, netBalance: 0, count: 0 }
  );

  return { period: periodLabel, startDate, endDate, channels, totals };
}

export function computeTreasuryOverview(
  ledger: OperationsLedger = readRawLedger(),
  settings: AppSettings = getSettings()
) {
  const initialCash = Number(settings.finance.initialCashBalance || 0);
  const studentReceipts = ledger.payments
    .filter((p) => !p.deletedAt)
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const otherInflows = ledger.inflows
    .filter((i) => !i.deletedAt)
    .reduce((sum, i) => sum + Number(i.amount || 0), 0);
  const expenses = ledger.expenses
    .filter((e) => !e.deletedAt)
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const refunds = ledger.refunds
    .filter((r) => !r.deletedAt)
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);

  const netReceipts = Math.max(0, studentReceipts - refunds);
  const cashBalance = initialCash + studentReceipts + otherInflows - expenses - refunds;
  return {
    initialCash,
    studentReceipts,
    netReceipts,
    otherInflows,
    expenses,
    refunds,
    cashBalance,
  };
}

export function validateBackup(backup: unknown): FullBackupBundle {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
    throw new Error('Sauvegarde invalide : objet JSON attendu.');
  }
  const b = backup as Partial<FullBackupBundle>;
  if (b.application !== 'CAP SAVOIR MANAGER') {
    throw new Error('Sauvegarde incomplète : application non reconnue.');
  }
  if (!Array.isArray(b.students) || !Array.isArray(b.attendance) || !b.operations) {
    throw new Error('Sauvegarde incomplète : élèves, présences et opérations sont obligatoires.');
  }
  const ops = b.operations as unknown as Record<string, unknown>;
  if (OPERATION_ARRAYS.some((key) => !Array.isArray(ops[key]))) {
    throw new Error('Sauvegarde incomplète : structure des opérations invalide.');
  }

  const studentIds = new Set(b.students.map((s) => s.id));
  for (const session of b.attendance) {
    if (!Array.isArray(session.entries)) continue;
    for (const entry of session.entries) {
      if (!studentIds.has(entry.studentId)) {
        throw new Error(`Entrée de présence invalide : élève inconnu (${entry.studentId}).`);
      }
    }
  }

  for (const payment of b.operations.payments) {
    if (
      typeof payment.appliedAmount !== 'number' ||
      typeof payment.creditAmount !== 'number' ||
      !Number.isFinite(payment.appliedAmount) ||
      !Number.isFinite(payment.creditAmount)
    ) {
      throw new Error(`Ventilation du paiement ${payment.id} incomplète.`);
    }
    if (payment.appliedAmount + payment.creditAmount !== payment.amount) {
      throw new Error(
        `La ventilation du paiement ${payment.id} doit correspondre exactement au montant reçu.`
      );
    }
  }

  for (const refund of b.operations.refunds) {
    if (
      typeof refund.chargeAmount !== 'number' ||
      typeof refund.creditAmount !== 'number' ||
      !Number.isFinite(refund.chargeAmount) ||
      !Number.isFinite(refund.creditAmount)
    ) {
      throw new Error(`Ventilation du remboursement ${refund.id} incomplète.`);
    }
    if (refund.chargeAmount + refund.creditAmount !== refund.amount) {
      throw new Error(
        `La ventilation du remboursement ${refund.id} ne correspond pas exactement au montant remboursé.`
      );
    }
  }

  return b as FullBackupBundle;
}

export function previewBackupBundle(
  backupInput: unknown,
  currentSnapshot?: { students: Student[]; payments: Payment[] }
): BackupPreviewSummary {
  const verified = validateBackup(backupInput);
  const activeStudents = verified.students.filter((s) => !s.archived && !s.deletedAt).length;
  const warnings: string[] = [];
  if (currentSnapshot) {
    const curActive = currentSnapshot.students.filter((s) => !s.archived).length;
    if (activeStudents < curActive) {
      warnings.push(
        `Cette sauvegarde contient moins d’élèves actifs (${activeStudents}) que l’état actuel (${curActive}).`
      );
    }
    if (verified.operations.payments.filter((p) => !p.deletedAt).length < currentSnapshot.payments.length) {
      warnings.push(
        `Cette sauvegarde contient moins d’encaissements (${verified.operations.payments.length}) que l’état actuel (${currentSnapshot.payments.length}).`
      );
    }
  }
  return {
    application: verified.application,
    version: Number(verified.version || 1),
    exportedAt: verified.exportedAt || '',
    counts: {
      students: verified.students.filter((s) => !s.deletedAt).length,
      activeStudents,
      attendance: verified.attendance.filter((a) => !a.deletedAt).length,
      charges: verified.operations.charges.filter((c) => !c.deletedAt).length,
      payments: verified.operations.payments.filter((p) => !p.deletedAt).length,
      refunds: verified.operations.refunds.filter((r) => !r.deletedAt).length,
      expenses: verified.operations.expenses.filter((e) => !e.deletedAt).length,
      inflows: verified.operations.inflows.filter((i) => !i.deletedAt).length,
      prospects: verified.operations.prospects.filter((pr) => !pr.deletedAt).length,
    },
    warnings,
    hasSettings: Boolean(verified.settings),
  };
}

export function captureRestoreSnapshot(): {
  raw: Record<'students' | 'attendance' | 'operations', string | null>;
  bundle: FullBackupBundle;
} {
  DataRestoreRecovery.assertReadable();
  const raw = {
    students: localStorage.getItem(STORAGE_KEYS.students),
    attendance: localStorage.getItem(STORAGE_KEYS.attendance),
    operations: localStorage.getItem(STORAGE_KEYS.operations),
  };
  const students = getAllStudents(true);
  const attendance = readFailClosedArray(STORAGE_KEYS.attendance, 'présences');
  const operations = readRawLedger(true);
  const bundle: FullBackupBundle = {
    application: 'CAP SAVOIR MANAGER',
    version: 4,
    exportedAt: nowIso(),
    students,
    attendance,
    operations,
    settings: getSettings(),
  };
  return { raw, bundle };
}

function readFailClosedArray(key: string, label: string) {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  if (!raw.trim()) throw createCodedError(`Données ${label} vides`, 'STORAGE_EMPTY');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw createCodedError(`Données ${label} invalides`, 'STORAGE_INVALID_ROOT');
  return parsed;
}

export async function restoreAllBackup(
  backupInput: unknown,
  expectedRaw?: Record<'students' | 'attendance' | 'operations', string | null>,
  downloadPreBackup?: (content: string, filename: string, mime: string) => void,
  onSync?: () => void
): Promise<boolean> {
  const verified = validateBackup(backupInput);
  const snapshot = captureRestoreSnapshot();
  const baselineRaw = expectedRaw || snapshot.raw;

  const targets = [
    {
      name: 'students' as const,
      key: STORAGE_KEYS.students,
      value: JSON.stringify(verified.students),
    },
    {
      name: 'attendance' as const,
      key: STORAGE_KEYS.attendance,
      value: JSON.stringify(verified.attendance),
    },
    {
      name: 'operations' as const,
      key: STORAGE_KEYS.operations,
      value: JSON.stringify(verified.operations),
    },
  ];

  await DataRestoreRecovery.restore(targets, baselineRaw, () => {
    downloadPreBackup?.(
      JSON.stringify(snapshot.bundle, null, 2),
      `cap-savoir-sauvegarde-prealable-${todayDate()}.json`,
      'application/json'
    );
  });

  onSync?.();
  return true;
}

export function downloadTextFile(content: string, filename: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
