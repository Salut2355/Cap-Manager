export type SyncDomain = 'students' | 'attendance' | 'operations' | 'settings';
export type TeamRole = 'direction' | 'secretariat' | 'enseignant';
export type DiscountType = 'none' | 'percent' | 'fixed';
export type AttendanceStatus = 'present' | 'late' | 'absent_justified' | 'absent_unjustified';
export type SessionStatus = 'completed' | 'cancelled';
export type ScheduleExceptionType = 'closure' | 'cancelled' | 'extra' | 'rescheduled';

export interface LevelHistoryEntry {
  level: string;
  effectiveFrom: string;
}

export interface GroupHistoryEntry {
  group: string;
  previousGroup?: string;
  effectiveFrom: string;
  changedAt?: string;
  overrideReason?: string;
}

export interface Student {
  id: string;
  matricule?: string;
  name: string;
  level: string;
  parent: string;
  phone: string;
  neighborhood?: string;
  group: string;
  startDate: string;
  createdAt: string;
  levelHistory: LevelHistoryEntry[];
  groupHistory: GroupHistoryEntry[];
  billingHistoryVerified: boolean;
  archived: boolean;
  archivedAt: string | null;
  departureDate?: string | null;
  departureReason?: string | null;
  originProspectId?: string | null;
  registrationExempted: boolean;
  discountType: DiscountType;
  discountValue: number;
  paymentPromiseDate?: string;
  paymentPromiseNote?: string;
  updatedByEmail?: string;
  deletedAt?: string;
}

export interface AttendanceEntry {
  studentId: string;
  studentName: string;
  status: AttendanceStatus;
  reason?: string;
}

export interface AttendanceRevision {
  editedAt: string;
  editorEmail?: string;
  note?: string;
  previousStatus?: SessionStatus;
  entries?: AttendanceEntry[];
}

export interface AttendanceSession {
  id: string;
  date: string;
  group: string;
  sessionStatus: SessionStatus;
  entries: AttendanceEntry[];
  revisions: AttendanceRevision[];
  createdAt?: string;
  updatedAt?: string;
  updatedByEmail?: string;
  deletedAt?: string;
}

export interface Charge {
  id: string;
  studentId: string;
  studentName: string;
  kind: 'registration' | 'tuition' | 'opening_balance' | string;
  label: string;
  amount: number;
  periodStart: string;
  dueDate: string;
  graceUntil: string;
  level?: string;
  evidence?: string;
  deletedAt?: string;
  createdAt: string;
}

export interface PaymentAllocation {
  chargeId: string;
  chargeLabel?: string;
  amount: number;
}

export interface Payment {
  id: string;
  chargeId: string;
  studentId: string;
  studentName: string;
  amount: number;
  appliedAmount: number;
  creditAmount: number;
  allocations?: PaymentAllocation[];
  date: string;
  method: string;
  reference: string;
  paperReceipt: string;
  receiptPrintCount?: number;
  lastPrintedAt?: string;
  createdByEmail?: string;
  deletedAt?: string;
  receivedAt: string;
}

export interface Refund {
  id: string;
  paymentId: string;
  creditId: string | null;
  chargeId: string;
  studentId: string;
  studentName: string;
  amount: number;
  creditAmount: number;
  chargeAmount: number;
  date: string;
  method: string;
  reference: string;
  reason: string;
  createdByEmail?: string;
  deletedAt?: string;
  createdAt: string;
}

export interface Credit {
  id: string;
  paymentId: string;
  studentId: string;
  studentName: string;
  amount: number;
  createdAt: string;
}

export interface CreditApplication {
  id: string;
  creditId: string;
  studentId: string;
  chargeId: string;
  amount: number;
  appliedAt: string;
}

export interface Expense {
  id: string;
  label: string;
  category: string;
  amount: number;
  date: string;
  method: string;
  reference?: string;
  createdByEmail?: string;
  deletedAt?: string;
  createdAt: string;
}

export interface Inflow {
  id: string;
  label: string;
  amount: number;
  date: string;
  source: string;
  reference?: string;
  createdByEmail?: string;
  deletedAt?: string;
  createdAt: string;
}

export interface ProspectFollowUp {
  id: string;
  date: string;
  note: string;
  authorEmail?: string;
}

export interface Prospect {
  id: string;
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
  createdByEmail?: string;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BillingBaseline {
  id: string;
  studentId: string;
  studentName: string;
  anchorDate: string;
  firstBillPeriod: string;
  level: string;
  registrationStatus: 'paid' | 'exempted' | string;
  openingBalance: number;
  evidence?: string;
  reconciledAt: string;
}

export interface OperationsLedger {
  charges: Charge[];
  payments: Payment[];
  refunds: Refund[];
  credits: Credit[];
  creditApplications: CreditApplication[];
  expenses: Expense[];
  inflows: Inflow[];
  prospects: Prospect[];
  billingBaselines: BillingBaseline[];
}

export interface GroupConfigHistoryEntry {
  changedAt: string;
  summary: string;
  actorEmail?: string;
}

export interface GroupConfig {
  id: string;
  name: string;
  aliases: string[];
  days: number[];
  hours: string;
  room?: string;
  capacity?: number;
  allowedLevels?: string[];
  active: boolean;
  history?: GroupConfigHistoryEntry[];
}

export interface LevelTariffHistoryEntry {
  monthlyFee: number;
  effectiveFrom: string;
}

export interface LevelConfig {
  name: string;
  monthlyFee: number;
  active: boolean;
  tariffHistory?: LevelTariffHistoryEntry[];
}

export interface ScheduleException {
  id: string;
  date: string;
  endDate?: string;
  group: string;
  type: ScheduleExceptionType;
  hours?: string;
  reason: string;
  createdAt: string;
  createdByEmail?: string;
}

export interface AppSettings {
  version: number;
  regional: {
    country: string;
    timeZone: string;
    locale: string;
    dateFormat: string;
    timeFormat: string;
    currencyCode: string;
    currencyLabel: string;
  };
  school: {
    name: string;
    location: string;
    phone: string;
    currency: string;
    receiptFooter: string;
  };
  finance: {
    initialCashBalance: number;
    initialCashNote: string;
    registrationFee: number;
    graceDays: number;
    lastBackupExportAt?: string;
  };
  groups: GroupConfig[];
  levels: LevelConfig[];
  scheduleExceptions?: ScheduleException[];
}

export interface FullBackupBundle {
  application: string;
  version: number;
  exportedAt: string;
  students: Student[];
  attendance: AttendanceSession[];
  operations: OperationsLedger;
  settings?: AppSettings;
}

export interface BackupPreviewSummary {
  application: string;
  version: number;
  exportedAt: string;
  counts: {
    students: number;
    activeStudents: number;
    attendance: number;
    charges: number;
    payments: number;
    refunds: number;
    expenses: number;
    inflows: number;
    prospects: number;
  };
  warnings: string[];
  hasSettings: boolean;
}

export interface ChannelClosureItem {
  channel: string;
  grossReceipts: number;
  otherInflows: number;
  expensesOut: number;
  refunds: number;
  netBalance: number;
  count: number;
}

export interface CashClosureReport {
  period: string;
  startDate: string;
  endDate: string;
  channels: ChannelClosureItem[];
  totals: {
    grossReceipts: number;
    otherInflows: number;
    expensesOut: number;
    refunds: number;
    netBalance: number;
    count: number;
  };
}

export interface AppWorkspaceEvent {
  studentsChanged: boolean;
  attendanceChanged: boolean;
  operationsChanged: boolean;
  settingsChanged: boolean;
}
