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

export const schools = pgTable('schools', {
  id: serial('id').primaryKey(),
  name: text('name').default('CAP SAVOIR').notNull(),
  ownerUserId: integer('owner_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  syncRevision: integer('sync_revision').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const schoolMemberships = pgTable('school_memberships', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id')
    .references(() => schools.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: text('role').default('direction').notNull(),
  status: text('status').default('active').notNull(),
  invitedByUserId: integer('invited_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const students = pgTable(
  'students',
  {
    id: text('id').notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    matricule: text('matricule'),
    name: text('name').notNull(),
    level: text('level').notNull(),
    parent: text('parent').default('').notNull(),
    phone: text('phone').default('').notNull(),
    neighborhood: text('neighborhood'),
    group: text('group_name').notNull(),
    startDate: text('start_date').notNull(),
    levelHistory: jsonb('level_history')
      .$type<Array<{ level: string; effectiveFrom: string }>>()
      .notNull(),
    groupHistory: jsonb('group_history')
      .$type<Array<{ group: string; previousGroup?: string; effectiveFrom: string; changedAt?: string; overrideReason?: string }>>()
      .default([])
      .notNull(),
    billingHistoryVerified: boolean('billing_history_verified').default(true).notNull(),
    archived: boolean('archived').default(false).notNull(),
    archivedAt: text('archived_at'),
    departureDate: text('departure_date'),
    departureReason: text('departure_reason'),
    originProspectId: text('origin_prospect_id'),
    registrationExempted: boolean('registration_exempted').default(false).notNull(),
    discountType: text('discount_type').default('none').notNull(),
    discountValue: integer('discount_value').default(0).notNull(),
    paymentPromiseDate: text('payment_promise_date'),
    paymentPromiseNote: text('payment_promise_note'),
    updatedByEmail: text('updated_by_email'),
    deletedAt: text('deleted_at'),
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
    updatedByEmail: text('updated_by_email'),
    deletedAt: text('deleted_at'),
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
    deletedAt: text('deleted_at'),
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
    allocations: jsonb('allocations').$type<Array<{ chargeId: string; chargeLabel?: string; amount: number }>>(),
    date: text('date').notNull(),
    method: text('method').notNull(),
    reference: text('reference').default('').notNull(),
    paperReceipt: text('paper_receipt').default('').notNull(),
    receiptPrintCount: integer('receipt_print_count').default(0).notNull(),
    lastPrintedAt: text('last_printed_at'),
    createdByEmail: text('created_by_email'),
    deletedAt: text('deleted_at'),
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
    createdByEmail: text('created_by_email'),
    deletedAt: text('deleted_at'),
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
    reference: text('reference'),
    createdByEmail: text('created_by_email'),
    deletedAt: text('deleted_at'),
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
    reference: text('reference'),
    createdByEmail: text('created_by_email'),
    deletedAt: text('deleted_at'),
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
    contactDate: text('contact_date'),
    source: text('source'),
    notes: text('notes'),
    followUps: jsonb('follow_ups').$type<Array<{ id: string; date: string; note: string; authorEmail?: string }>>(),
    convertedStudentId: text('converted_student_id'),
    createdByEmail: text('created_by_email'),
    deletedAt: text('deleted_at'),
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

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id')
    .references(() => schools.id, { onDelete: 'cascade' })
    .notNull(),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  domain: text('domain').notNull(),
  action: text('action').notNull(),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const schoolsRelations = relations(schools, ({ one, many }) => ({
  owner: one(users, {
    fields: [schools.ownerUserId],
    references: [users.id],
  }),
  memberships: many(schoolMemberships),
  auditLogs: many(auditLogs),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  school: one(schools, {
    fields: [auditLogs.schoolId],
    references: [schools.id],
  }),
}));

export const schoolMembershipsRelations = relations(schoolMemberships, ({ one }) => ({
  school: one(schools, {
    fields: [schoolMemberships.schoolId],
    references: [schools.id],
  }),
  user: one(users, {
    fields: [schoolMemberships.userId],
    references: [users.id],
  }),
}));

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
  ownedSchool: one(schools),
  memberships: many(schoolMemberships),
}));
