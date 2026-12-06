import { formatDate, formatMoney } from './abidjan-time.ts';
import { readRawLedger } from './finance-engine.ts';
import { formatGroupDays, getGroups } from './settings-store.ts';
import { getAllStudents, getStudentMatricule } from './students-store.ts';

export type SearchResultDomain =
  | 'Élève'
  | 'Groupe'
  | 'Prospect'
  | 'Paiement / Reçu'
  | 'Dépense'
  | 'Remboursement'
  | 'Autre recette';

export interface GlobalSearchResult {
  id: string;
  type: SearchResultDomain;
  title: string;
  subtitle: string;
  view: 'students' | 'groups' | 'prospects' | 'operations';
  targetId?: string;
  subTab?: string;
  searchFilter?: string;
}

const MAX_RESULTS_PER_GROUP = 6;

function normalize(value: unknown): string {
  return String(value ?? '').trim().toLocaleLowerCase('fr');
}

export function queryGlobalSearch(rawQuery: string, includeFinance = true): GlobalSearchResult[] {
  const q = normalize(rawQuery);
  if (!q) return [];

  const results: GlobalSearchResult[] = [];

  // 1. Élèves
  try {
    const students = getAllStudents();
    let count = 0;
    for (const student of students) {
      const matricule = getStudentMatricule(student);
      const hay = normalize(
        [matricule, student.name, student.parent, student.phone, student.neighborhood, student.level, student.group]
          .filter(Boolean)
          .join(' ')
      );
      if (!hay.includes(q)) continue;
      results.push({
        id: `stu-${student.id}`,
        type: 'Élève',
        title: `${student.name} (${matricule})`,
        subtitle: `${student.level} · ${student.group}${student.neighborhood ? ` · ${student.neighborhood}` : ''}${student.phone ? ` · ${student.phone}` : ''} · ${student.archived ? 'Archivé' : 'Actif'}`,
        view: 'students',
        targetId: student.id,
      });
      count++;
      if (count >= MAX_RESULTS_PER_GROUP) break;
    }
  } catch {
    // Ignore locked store
  }

  // 2. Groupes
  try {
    const groups = getGroups(true);
    for (const group of groups) {
      const daysText = formatGroupDays(group.days);
      const hay = normalize([group.name, ...(group.aliases || []), daysText, group.hours].join(' '));
      if (!hay.includes(q)) continue;
      results.push({
        id: `grp-${group.id}`,
        type: 'Groupe',
        title: `${group.name}${group.active === false ? ' (inactif)' : ''}`,
        subtitle: `${daysText} · ${group.hours}`,
        view: 'groups',
        targetId: group.name,
      });
    }
  } catch {
    // Ignore
  }

  if (!includeFinance) return results;

  // 3. Prospects, Paiements, Dépenses, Remboursements, Autres recettes
  try {
    const ledger = readRawLedger();

    let prospectCount = 0;
    for (const prospect of ledger.prospects) {
      const hay = normalize(
        [prospect.name, prospect.phone, prospect.level, prospect.group, prospect.status]
          .filter(Boolean)
          .join(' ')
      );
      if (!hay.includes(q)) continue;
      results.push({
        id: `prs-${prospect.id}`,
        type: 'Prospect',
        title: prospect.name,
        subtitle: `${prospect.level || 'Niveau'} · ${prospect.group || 'Groupe'} · ${prospect.status || 'À contacter'}${prospect.phone ? ` · ${prospect.phone}` : ''}`,
        view: 'prospects',
        searchFilter: prospect.name,
      });
      prospectCount++;
      if (prospectCount >= MAX_RESULTS_PER_GROUP) break;
    }

    let payCount = 0;
    for (const payment of [...ledger.payments].reverse()) {
      const digitalId = `DIG-${payment.id}`;
      const hay = normalize(
        [
          payment.studentName,
          digitalId,
          payment.reference,
          payment.paperReceipt,
          payment.method,
          payment.date,
          formatDate(payment.date),
          payment.amount,
        ]
          .filter(Boolean)
          .join(' ')
      );
      if (!hay.includes(q)) continue;
      const refs = [
        `${digitalId.slice(0, 12)}…`,
        payment.reference ? `Réf. ${payment.reference}` : '',
        payment.paperReceipt ? `Cahier n° ${payment.paperReceipt}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      results.push({
        id: `pay-${payment.id}`,
        type: 'Paiement / Reçu',
        title: `${payment.studentName || 'Élève'} — ${formatMoney(payment.amount)}`,
        subtitle: `${formatDate(payment.date)} · ${payment.method || 'Paiement'}${refs ? ` · ${refs}` : ''}`,
        view: 'operations',
        subTab: 'journal',
        searchFilter: payment.paperReceipt || payment.reference || payment.studentName || '',
      });
      payCount++;
      if (payCount >= MAX_RESULTS_PER_GROUP) break;
    }

    const otherOps: Array<{
      id: string;
      type: SearchResultDomain;
      title: string;
      subtitle: string;
      searchTerm: string;
      hay: string;
    }> = [
      ...ledger.expenses.map((item) => ({
        id: `exp-${item.id}`,
        type: 'Dépense' as const,
        title: `${item.label} — ${formatMoney(item.amount)}`,
        subtitle: `${formatDate(item.date)} · ${item.category || 'Dépense'} · ${item.method || ''}${item.reference ? ` · Réf. ${item.reference}` : ''}`,
        searchTerm: item.label,
        hay: normalize(
          [item.label, item.category, item.method, item.reference, item.date, formatDate(item.date), item.amount]
            .filter(Boolean)
            .join(' ')
        ),
      })),
      ...ledger.refunds.map((item) => ({
        id: `ref-${item.id}`,
        type: 'Remboursement' as const,
        title: `${item.studentName || 'Élève'} — ${formatMoney(item.amount)}`,
        subtitle: `${formatDate(item.date)} · ${item.reason || 'Remboursement'}`,
        searchTerm: item.studentName || item.reason || '',
        hay: normalize(
          [item.studentName, item.reason, item.reference, item.method, item.date, item.amount]
            .filter(Boolean)
            .join(' ')
        ),
      })),
      ...ledger.inflows.map((item) => ({
        id: `inf-${item.id}`,
        type: 'Autre recette' as const,
        title: `${item.label} — ${formatMoney(item.amount)}`,
        subtitle: `${formatDate(item.date)} · ${item.source || 'Recette'}${item.reference ? ` · Réf. ${item.reference}` : ''}`,
        searchTerm: item.label,
        hay: normalize([item.label, item.source, item.reference, item.date, item.amount].filter(Boolean).join(' ')),
      })),
    ];

    let opsCount = 0;
    for (const op of otherOps) {
      if (!op.hay.includes(q)) continue;
      results.push({
        id: op.id,
        type: op.type,
        title: op.title,
        subtitle: op.subtitle,
        view: 'operations',
        subTab: 'journal',
        searchFilter: op.searchTerm,
      });
      opsCount++;
      if (opsCount >= MAX_RESULTS_PER_GROUP) break;
    }
  } catch {
    // Ignore locked ledger
  }

  return results;
}
