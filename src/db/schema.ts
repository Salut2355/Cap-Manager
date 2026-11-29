import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const students = pgTable(
  'students',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    level: text('level').notNull(),
    parent: text('parent').default('').notNull(),
    phone: text('phone').default('').notNull(),
    group: text('group_name').notNull(),
    startDate: text('start_date').notNull(),
    levelHistory: jsonb('level_history')
      .$type<Array<{ level: string; effectiveFrom: string }>>()
      .notNull(),
    groupHistory: jsonb('group_history')
      .$type<Array<{ group: string; previousGroup?: string; effectiveFrom: string; changedAt?: string }>>()
      .default([])
      .notNull(),
    billingHistoryVerified: boolean('billing_history_verified').default(true).notNull(),
    archived: boolean('archived').default(false).notNull(),
    archivedAt: text('archived_at'),
    registrationExempted: boolean('registration_exempted').default(false).notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    date: text('date').notNull(),
    group: text('group_name').notNull(),
    sessionStatus: text('session_status').default('completed').notNull(),
    entries: jsonb('entries').$type<Array<Record<string, unknown>>>().notNull(),
    revisions: jsonb('revisions')
      .$type<Array<Record<string, unknown>>>()
      .default([])
      .notNull(),
    createdAt: text('created_at'),
    updatedAtText: text('updated_at_text'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const charges = pgTable(
  'charges',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: text('student_id').notNull(),
    studentName: text('student_name').notNull(),
    kind: text('kind').notNull(),
    label: text('label').notNull(),
    amount: integer('amount').notNull(),
    periodStart: text('period_start').notNull(),
    dueDate: text('due_date').notNull(),
    graceUntil: text('grace_until').notNull(),
    level: text('level'),
    evidence: text('evidence'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const payments = pgTable(
  'payments',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    chargeId: text('charge_id').notNull(),
    studentId: text('student_id').notNull(),
    studentName: text('student_name').notNull(),
    amount: integer('amount').notNull(),
    appliedAmount: integer('applied_amount').notNull(),
    creditAmount: integer('credit_amount').default(0).notNull(),
    date: text('date').notNull(),
    method: text('method').notNull(),
    reference: text('reference').default('').notNull(),
    paperReceipt: text('paper_receipt').default('').notNull(),
    receivedAt: text('received_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const refunds = pgTable(
  'refunds',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    paymentId: text('payment_id').notNull(),
    creditId: text('credit_id'),
    chargeId: text('charge_id').notNull(),
    studentId: text('student_id').notNull(),
    studentName: text('student_name').default('').notNull(),
    amount: integer('amount').notNull(),
    creditAmount: integer('credit_amount').default(0).notNull(),
    chargeAmount: integer('charge_amount').default(0).notNull(),
    date: text('date').notNull(),
    method: text('method').notNull(),
    reference: text('reference').default('').notNull(),
    reason: text('reason').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const credits = pgTable(
  'credits',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    paymentId: text('payment_id').notNull(),
    studentId: text('student_id').notNull(),
    studentName: text('student_name').notNull(),
    amount: integer('amount').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const creditApplications = pgTable(
  'credit_applications',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    creditId: text('credit_id').notNull(),
    studentId: text('student_id').notNull(),
    chargeId: text('charge_id').notNull(),
    amount: integer('amount').notNull(),
    appliedAt: text('applied_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const expenses = pgTable(
  'expenses',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull(),
    category: text('category').notNull(),
    amount: integer('amount').notNull(),
    date: text('date').notNull(),
    method: text('method').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const inflows = pgTable(
  'inflows',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull(),
    amount: integer('amount').notNull(),
    date: text('date').notNull(),
    source: text('source').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const prospects = pgTable(
  'prospects',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    phone: text('phone').default('').notNull(),
    level: text('level').notNull(),
    group: text('group_name').notNull(),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const billingBaselines = pgTable(
  'billing_baselines',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: text('student_id').notNull(),
    studentName: text('student_name').notNull(),
    anchorDate: text('anchor_date').notNull(),
    firstBillPeriod: text('first_bill_period').notNull(),
    level: text('level').notNull(),
    registrationStatus: text('registration_status').notNull(),
    openingBalance: integer('opening_balance').default(0).notNull(),
    evidence: text('evidence'),
    reconciledAt: text('reconciled_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })]
);

export const appSettings = pgTable('app_settings', {
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .primaryKey(),
  settings: jsonb('settings').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
  students: many(students),
  attendanceSessions: many(attendanceSessions),
  charges: many(charges),
  payments: many(payments),
  refunds: many(refunds),
  credits: many(credits),
  creditApplications: many(creditApplications),
  expenses: many(expenses),
  inflows: many(inflows),
  prospects: many(prospects),
  billingBaselines: many(billingBaselines),
  appSettings: one(appSettings),
}));
