import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  appSettings,
  attendanceSessions,
  billingBaselines,
  charges,
  creditApplications,
  credits,
  expenses,
  inflows,
  payments,
  prospects,
  refunds,
  students,
} from './schema.ts';

export interface AppSyncPayload {
  students: Array<Record<string, any>>;
  attendance: Array<Record<string, any>>;
  settings?: Record<string, any> | null;
  operations: {
    charges: Array<Record<string, any>>;
    payments: Array<Record<string, any>>;
    refunds: Array<Record<string, any>>;
    credits: Array<Record<string, any>>;
    creditApplications: Array<Record<string, any>>;
    expenses: Array<Record<string, any>>;
    inflows: Array<Record<string, any>>;
    prospects: Array<Record<string, any>>;
    billingBaselines: Array<Record<string, any>>;
  };
}

export async function getUserSnapshot(userId: number): Promise<AppSyncPayload> {
  try {
    const [
      studentRows,
      attendanceRows,
      chargeRows,
      paymentRows,
      refundRows,
      creditRows,
      creditApplicationRows,
      expenseRows,
      inflowRows,
      prospectRows,
      baselineRows,
      settingsRows,
    ] = await Promise.all([
      db.select().from(students).where(eq(students.userId, userId)),
      db.select().from(attendanceSessions).where(eq(attendanceSessions.userId, userId)),
      db.select().from(charges).where(eq(charges.userId, userId)),
      db.select().from(payments).where(eq(payments.userId, userId)),
      db.select().from(refunds).where(eq(refunds.userId, userId)),
      db.select().from(credits).where(eq(credits.userId, userId)),
      db.select().from(creditApplications).where(eq(creditApplications.userId, userId)),
      db.select().from(expenses).where(eq(expenses.userId, userId)),
      db.select().from(inflows).where(eq(inflows.userId, userId)),
      db.select().from(prospects).where(eq(prospects.userId, userId)),
      db.select().from(billingBaselines).where(eq(billingBaselines.userId, userId)),
      db.select().from(appSettings).where(eq(appSettings.userId, userId)),
    ]);

    return {
      settings: settingsRows[0]?.settings ?? null,
      students: studentRows.map((row) => ({
        id: row.id,
        name: row.name,
        level: row.level,
        parent: row.parent,
        phone: row.phone,
        group: row.group,
        startDate: row.startDate,
        createdAt: row.createdAt,
        levelHistory: row.levelHistory,
        groupHistory:
          Array.isArray(row.groupHistory) && row.groupHistory.length > 0
            ? row.groupHistory
            : [{ group: row.group, effectiveFrom: row.startDate }],
        billingHistoryVerified: row.billingHistoryVerified,
        archived: row.archived,
        archivedAt: row.archivedAt,
        registrationExempted: row.registrationExempted,
      })),
      attendance: attendanceRows.map((row) => ({
        id: row.id,
        date: row.date,
        group: row.group,
        sessionStatus: row.sessionStatus,
        entries: row.entries,
        revisions: row.revisions,
        createdAt: row.createdAt ?? undefined,
        updatedAt: row.updatedAtText ?? undefined,
      })),
      operations: {
        charges: chargeRows.map((row) => ({
          id: row.id,
          studentId: row.studentId,
          studentName: row.studentName,
          kind: row.kind,
          label: row.label,
          amount: row.amount,
          periodStart: row.periodStart,
          dueDate: row.dueDate,
          graceUntil: row.graceUntil,
          ...(row.level ? { level: row.level } : {}),
          ...(row.evidence ? { evidence: row.evidence } : {}),
          createdAt: row.createdAt,
        })),
        payments: paymentRows.map((row) => ({
          id: row.id,
          chargeId: row.chargeId,
          studentId: row.studentId,
          studentName: row.studentName,
          amount: row.amount,
          appliedAmount: row.appliedAmount,
          creditAmount: row.creditAmount,
          date: row.date,
          method: row.method,
          reference: row.reference,
          paperReceipt: row.paperReceipt,
          receivedAt: row.receivedAt,
        })),
        refunds: refundRows.map((row) => ({
          id: row.id,
          paymentId: row.paymentId,
          creditId: row.creditId,
          chargeId: row.chargeId,
          studentId: row.studentId,
          studentName: row.studentName,
          amount: row.amount,
          creditAmount: row.creditAmount,
          chargeAmount: row.chargeAmount,
          date: row.date,
          method: row.method,
          reference: row.reference,
          reason: row.reason,
          createdAt: row.createdAt,
        })),
        credits: creditRows.map((row) => ({
          id: row.id,
          paymentId: row.paymentId,
          studentId: row.studentId,
          studentName: row.studentName,
          amount: row.amount,
          createdAt: row.createdAt,
        })),
        creditApplications: creditApplicationRows.map((row) => ({
          id: row.id,
          creditId: row.creditId,
          studentId: row.studentId,
          chargeId: row.chargeId,
          amount: row.amount,
          appliedAt: row.appliedAt,
        })),
        expenses: expenseRows.map((row) => ({
          id: row.id,
          label: row.label,
          category: row.category,
          amount: row.amount,
          date: row.date,
          method: row.method,
          createdAt: row.createdAt,
        })),
        inflows: inflowRows.map((row) => ({
          id: row.id,
          label: row.label,
          amount: row.amount,
          date: row.date,
          source: row.source,
          createdAt: row.createdAt,
        })),
        prospects: prospectRows.map((row) => ({
          id: row.id,
          name: row.name,
          phone: row.phone,
          level: row.level,
          group: row.group,
          status: row.status,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        })),
        billingBaselines: baselineRows.map((row) => ({
          id: row.id,
          studentId: row.studentId,
          studentName: row.studentName,
          anchorDate: row.anchorDate,
          firstBillPeriod: row.firstBillPeriod,
          level: row.level,
          registrationStatus: row.registrationStatus,
          openingBalance: row.openingBalance,
          evidence: row.evidence,
          reconciledAt: row.reconciledAt,
        })),
      },
    };
  } catch (error) {
    console.error('Database query failed in getUserSnapshot:', error);
    throw new Error('Failed to load records from database.', { cause: error });
  }
}

export async function replaceUserSnapshot(
  userId: number,
  payload: AppSyncPayload
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await Promise.all([
        tx.delete(students).where(eq(students.userId, userId)),
        tx.delete(attendanceSessions).where(eq(attendanceSessions.userId, userId)),
        tx.delete(charges).where(eq(charges.userId, userId)),
        tx.delete(payments).where(eq(payments.userId, userId)),
        tx.delete(refunds).where(eq(refunds.userId, userId)),
        tx.delete(credits).where(eq(credits.userId, userId)),
        tx.delete(creditApplications).where(eq(creditApplications.userId, userId)),
        tx.delete(expenses).where(eq(expenses.userId, userId)),
        tx.delete(inflows).where(eq(inflows.userId, userId)),
        tx.delete(prospects).where(eq(prospects.userId, userId)),
        tx.delete(billingBaselines).where(eq(billingBaselines.userId, userId)),
      ]);

      if (payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)) {
        await tx
          .insert(appSettings)
          .values({
            userId,
            settings: payload.settings,
          })
          .onConflictDoUpdate({
            target: appSettings.userId,
            set: {
              settings: payload.settings,
              updatedAt: new Date(),
            },
          });
      }

      if (payload.students.length > 0) {
        await tx.insert(students).values(
          payload.students.map((s) => ({
            id: String(s.id),
            userId,
            name: String(s.name || ''),
            level: String(s.level || ''),
            parent: String(s.parent || ''),
            phone: String(s.phone || ''),
            group: String(s.group || ''),
            startDate: String(s.startDate || ''),
            levelHistory: Array.isArray(s.levelHistory)
              ? s.levelHistory
              : [{ level: String(s.level || ''), effectiveFrom: String(s.startDate || '') }],
            groupHistory:
              Array.isArray(s.groupHistory) && s.groupHistory.length > 0
                ? s.groupHistory
                : [{ group: String(s.group || ''), effectiveFrom: String(s.startDate || '') }],
            billingHistoryVerified: s.billingHistoryVerified !== false,
            archived: Boolean(s.archived),
            archivedAt: s.archivedAt ? String(s.archivedAt) : null,
            registrationExempted: Boolean(s.registrationExempted),
            createdAt: String(s.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (payload.attendance.length > 0) {
        await tx.insert(attendanceSessions).values(
          payload.attendance.map((a) => ({
            id: String(a.id),
            userId,
            date: String(a.date || ''),
            group: String(a.group || ''),
            sessionStatus: String(a.sessionStatus || 'completed'),
            entries: Array.isArray(a.entries) ? a.entries : [],
            revisions: Array.isArray(a.revisions) ? a.revisions : [],
            createdAt: a.createdAt ? String(a.createdAt) : null,
            updatedAtText: a.updatedAt ? String(a.updatedAt) : null,
          }))
        );
      }

      const ops = payload.operations;

      if (ops.charges.length > 0) {
        await tx.insert(charges).values(
          ops.charges.map((c) => ({
            id: String(c.id),
            userId,
            studentId: String(c.studentId || ''),
            studentName: String(c.studentName || ''),
            kind: String(c.kind || ''),
            label: String(c.label || ''),
            amount: Number(c.amount || 0),
            periodStart: String(c.periodStart || ''),
            dueDate: String(c.dueDate || ''),
            graceUntil: String(c.graceUntil || ''),
            level: c.level ? String(c.level) : null,
            evidence: c.evidence ? String(c.evidence) : null,
            createdAt: String(c.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.payments.length > 0) {
        await tx.insert(payments).values(
          ops.payments.map((p) => ({
            id: String(p.id),
            userId,
            chargeId: String(p.chargeId || ''),
            studentId: String(p.studentId || ''),
            studentName: String(p.studentName || ''),
            amount: Number(p.amount || 0),
            appliedAmount: Number(p.appliedAmount ?? p.amount ?? 0),
            creditAmount: Number(p.creditAmount || 0),
            date: String(p.date || ''),
            method: String(p.method || ''),
            reference: String(p.reference || ''),
            paperReceipt: String(p.paperReceipt || ''),
            receivedAt: String(p.receivedAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.refunds.length > 0) {
        await tx.insert(refunds).values(
          ops.refunds.map((r) => ({
            id: String(r.id),
            userId,
            paymentId: String(r.paymentId || ''),
            creditId: r.creditId ? String(r.creditId) : null,
            chargeId: String(r.chargeId || ''),
            studentId: String(r.studentId || ''),
            studentName: String(r.studentName || ''),
            amount: Number(r.amount || 0),
            creditAmount: Number(r.creditAmount || 0),
            chargeAmount: Number(r.chargeAmount || 0),
            date: String(r.date || ''),
            method: String(r.method || ''),
            reference: String(r.reference || ''),
            reason: String(r.reason || ''),
            createdAt: String(r.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.credits.length > 0) {
        await tx.insert(credits).values(
          ops.credits.map((c) => ({
            id: String(c.id),
            userId,
            paymentId: String(c.paymentId || ''),
            studentId: String(c.studentId || ''),
            studentName: String(c.studentName || ''),
            amount: Number(c.amount || 0),
            createdAt: String(c.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.creditApplications.length > 0) {
        await tx.insert(creditApplications).values(
          ops.creditApplications.map((ca) => ({
            id: String(ca.id),
            userId,
            creditId: String(ca.creditId || ''),
            studentId: String(ca.studentId || ''),
            chargeId: String(ca.chargeId || ''),
            amount: Number(ca.amount || 0),
            appliedAt: String(ca.appliedAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.expenses.length > 0) {
        await tx.insert(expenses).values(
          ops.expenses.map((e) => ({
            id: String(e.id),
            userId,
            label: String(e.label || ''),
            category: String(e.category || ''),
            amount: Number(e.amount || 0),
            date: String(e.date || ''),
            method: String(e.method || ''),
            createdAt: String(e.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.inflows.length > 0) {
        await tx.insert(inflows).values(
          ops.inflows.map((i) => ({
            id: String(i.id),
            userId,
            label: String(i.label || ''),
            amount: Number(i.amount || 0),
            date: String(i.date || ''),
            source: String(i.source || ''),
            createdAt: String(i.createdAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.prospects.length > 0) {
        await tx.insert(prospects).values(
          ops.prospects.map((p) => ({
            id: String(p.id),
            userId,
            name: String(p.name || ''),
            phone: String(p.phone || ''),
            level: String(p.level || ''),
            group: String(p.group || ''),
            status: String(p.status || ''),
            createdAt: String(p.createdAt || new Date().toISOString()),
            updatedAt: String(p.updatedAt || new Date().toISOString()),
          }))
        );
      }

      if (ops.billingBaselines.length > 0) {
        await tx.insert(billingBaselines).values(
          ops.billingBaselines.map((b) => ({
            id: String(b.id),
            userId,
            studentId: String(b.studentId || ''),
            studentName: String(b.studentName || ''),
            anchorDate: String(b.anchorDate || ''),
            firstBillPeriod: String(b.firstBillPeriod || ''),
            level: String(b.level || ''),
            registrationStatus: String(b.registrationStatus || ''),
            openingBalance: Number(b.openingBalance || 0),
            evidence: b.evidence ? String(b.evidence) : null,
            reconciledAt: String(b.reconciledAt || new Date().toISOString()),
          }))
        );
      }
    });
  } catch (error) {
    console.error('Database query failed in replaceUserSnapshot:', error);
    throw new Error('Failed to save records to database.', { cause: error });
  }
}
