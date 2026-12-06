import { formatDate, formatMoney, todayDate } from './abidjan-time.ts';
import { getSettings } from './settings-store.ts';
import { getStudentMatricule } from './students-store.ts';
import type { CashClosureReport, Charge, Payment, Student } from './types.ts';
import type { StudentReminder } from './finance-engine.ts';

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function printHtmlViaIframe(html: string): boolean {
  if (typeof document === 'undefined') return false;
  let frame = document.getElementById('receipt-print-frame') as HTMLIFrameElement | null;
  if (!frame) {
    frame = document.createElement('iframe');
    frame.id = 'receipt-print-frame';
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    frame.style.opacity = '0';
    frame.style.pointerEvents = 'none';
    document.body.appendChild(frame);
  }
  const doc = frame.contentDocument || frame.contentWindow?.document;
  if (!doc) return false;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      frame?.contentWindow?.focus();
      frame?.contentWindow?.print();
    } catch {
      // Ignore print cancellation errors
    }
  }, 60);
  return true;
}

export function buildOfficialReceiptHtml(params: {
  payment: Payment;
  charge?: Charge | null;
  student?: Student | null;
  isDuplicate?: boolean;
}): string {
  const { payment, charge, student } = params;
  const settings = getSettings();
  const printCount = Number(payment.receiptPrintCount || 0);
  const isDuplicate = params.isDuplicate !== undefined ? params.isDuplicate : printCount >= 1;
  const schoolName = escapeHtml(settings.school.name || 'CAP SAVOIR');
  const schoolLoc = escapeHtml(settings.school.location || 'Yopougon Siporex, Abidjan');
  const schoolPhone = escapeHtml(settings.school.phone || '');
  const footer = escapeHtml(settings.school.receiptFooter || 'Document généré depuis CAP SAVOIR MANAGER.');
  const receiptNo = escapeHtml(`DIG-${payment.id}`);
  const studentName = escapeHtml(student?.name || payment.studentName);
  const matricule = escapeHtml(
    student ? getStudentMatricule(student) : `ID-${payment.studentId.slice(0, 6).toUpperCase()}`
  );
  const parentName = escapeHtml(student?.parent || 'Non renseigné');
  const levelGroup = escapeHtml(
    [student?.level || charge?.level, student?.group].filter(Boolean).join(' · ') || '—'
  );

  const allocs = Array.isArray(payment.allocations) && payment.allocations.length > 0
    ? payment.allocations
    : null;

  const chargeLabel = allocs && allocs.length > 1
    ? escapeHtml(`${allocs.length} échéances réglées`)
    : escapeHtml(allocs?.[0]?.chargeLabel || charge?.label || 'Règlement scolarité');

  const allocDetailsHtml = allocs && allocs.length > 1
    ? `<div class="alloc-box">
         <div class="alloc-title">Ventilation multi-échéances</div>
         ${allocs
           .map(
             (a) =>
               `<div class="alloc-row"><span>${escapeHtml(a.chargeLabel || a.chargeId)}</span><strong class="mono">${escapeHtml(formatMoney(a.amount))}</strong></div>`
           )
           .join('')}
       </div>`
    : '';

  const method = escapeHtml(payment.method || 'Espèces');
  const reference = escapeHtml(payment.reference || '—');
  const paperReceipt = escapeHtml(payment.paperReceipt || 'Non rattaché');
  const dateStr = escapeHtml(formatDate(payment.date));
  const amountStr = escapeHtml(formatMoney(payment.amount));
  const appliedStr = escapeHtml(formatMoney(payment.appliedAmount ?? payment.amount));
  const creditStr = payment.creditAmount > 0 ? escapeHtml(formatMoney(payment.creditAmount)) : '';
  const operatorEmail = escapeHtml(payment.createdByEmail || 'Secrétariat');
  const discountTrace = charge?.evidence ? escapeHtml(charge.evidence) : '';

  const duplicateBanner = isDuplicate
    ? `<div class="dup-badge">DUPLICATA — Copie conforme de l’original n° ${receiptNo}</div>`
    : '';

  const rawSchoolName = settings.school.name || 'CAP SAVOIR';
  const showCustomBrandTitle = rawSchoolName.trim().toUpperCase() !== 'CAP SAVOIR';
  const renderStub = (stubTitle: string) => `
    <section class="stub">
      <header class="stub-head">
        <div class="brand-wrap">
          <img src="/assets/brand/source/cap-savoir-horizontal.png.png" alt="CAP SAVOIR" class="logo" />
          <div class="brand-meta">
            ${showCustomBrandTitle ? `<div class="brand">${schoolName}</div>` : ''}
            <div class="meta">${schoolLoc}${schoolPhone ? ` · ${schoolPhone}` : ''}</div>
          </div>
        </div>
        <div class="stub-right">
          <div class="stub-badge">${escapeHtml(stubTitle)}</div>
          <div class="mono">${receiptNo}</div>
        </div>
      </header>
      ${duplicateBanner}
      <div class="grid">
        <div><span>Élève (${matricule})</span><strong>${studentName}</strong></div>
        <div><span>Classe / Groupe</span><strong>${levelGroup}</strong></div>
        <div><span>Parent / Tuteur</span><strong>${parentName}</strong></div>
        <div><span>Date d’encaissement</span><strong>${dateStr}</strong></div>
        <div><span>Échéance(s) réglée(s)</span><strong>${chargeLabel}</strong></div>
        <div><span>Mode de règlement</span><strong>${method}</strong></div>
        <div><span>Référence opérateur</span><strong class="mono">${reference}</strong></div>
        <div><span>N° cahier physique</span><strong class="mono">${paperReceipt}</strong></div>
      </div>
      ${allocDetailsHtml}
      ${discountTrace ? `<div class="note">${discountTrace}</div>` : ''}
      <div class="totals">
        <div>
          <span class="label">Montant encaissé</span>
          <strong class="amount">${amountStr}</strong>
        </div>
        <div class="split">
          <span>Affecté aux échéances : ${appliedStr}</span>
          ${creditStr ? `<span>Avoir crédité : ${creditStr}</span>` : ''}
        </div>
      </div>
      <footer class="stub-foot">
        <div class="sign">
          <div>Saisi par : ${operatorEmail}</div>
          <div class="sign-box">Visa &amp; cachet secrétariat</div>
        </div>
        <div class="foot-note">${footer}</div>
      </footer>
    </section>
  `;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>${isDuplicate ? 'DUPLICATA ' : ''}Reçu ${receiptNo}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, sans-serif; color: #172B46; margin: 0; padding: 0; font-size: 12px; }
  .sheet { display: flex; flex-direction: column; gap: 14px; }
  .stub { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; page-break-inside: avoid; }
  .stub-head { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 10px; margin-bottom: 10px; gap: 12px; }
  .brand-wrap { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
  .brand-meta { display: flex; flex-direction: column; gap: 1px; }
  .logo { height: 42px; width: auto; object-fit: contain; display: block; }
  .brand { font-size: 14px; font-weight: 700; color: #172B46; }
  .meta { font-size: 10.5px; color: #475569; }
  .stub-right { text-align: right; }
  .stub-badge { font-weight: 700; font-size: 11px; color: #F28A45; margin-bottom: 2px; }
  .dup-badge { background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; font-size: 10px; font-weight: 700; padding: 4px 8px; border-radius: 4px; margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.03em; }
  .mono { font-family: ui-monospace, monospace; font-size: 11px; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 14px; margin-bottom: 10px; }
  .grid div span { display: block; font-size: 10px; color: #64748b; }
  .grid div strong { font-size: 12px; color: #0f172a; }
  .alloc-box { background: #f8fafc; border: 1px solid #e2e8f0; padding: 6px 10px; border-radius: 4px; margin-bottom: 8px; font-size: 11px; }
  .alloc-title { font-size: 10px; font-weight: 700; color: #475569; margin-bottom: 3px; }
  .alloc-row { display: flex; justify-content: space-between; gap: 8px; padding: 1px 0; }
  .note { background: #f8fafc; border: 1px solid #e2e8f0; padding: 6px 8px; border-radius: 4px; font-size: 11px; margin-bottom: 8px; }
  .totals { display: flex; justify-content: space-between; align-items: center; background: #f8fafc; border: 1px solid #cbd5e1; padding: 8px 12px; border-radius: 6px; margin-bottom: 10px; }
  .totals .label { display: block; font-size: 10px; color: #475569; }
  .totals .amount { font-size: 16px; font-weight: 800; color: #172B46; }
  .totals .split { text-align: right; font-size: 11px; color: #334155; display: flex; flex-direction: column; gap: 2px; }
  .stub-foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; border-top: 1px dashed #cbd5e1; padding-top: 8px; }
  .sign { font-size: 10px; color: #475569; }
  .sign-box { margin-top: 16px; border-top: 1px solid #94a3b8; padding-top: 2px; width: 170px; }
  .foot-note { font-size: 10px; color: #64748b; text-align: right; max-width: 240px; }
  .cut-line { border-top: 1px dashed #94a3b8; text-align: center; font-size: 10px; color: #64748b; line-height: 0.1em; margin: 4px 0; }
  .cut-line span { background: #fff; padding: 0 8px; }
</style>
</head>
<body>
  <main class="sheet">
    ${renderStub('Souche Parent / Élève')}
    <div class="cut-line"><span>Découper ici</span></div>
    ${renderStub('Souche Secrétariat / Caisse')}
  </main>
</body>
</html>`;
}

export function buildCashClosurePrintHtml(closure: CashClosureReport): string {
  const settings = getSettings();
  const rowsHtml = closure.channels
    .map(
      (c) => `
      <tr>
        <td>${escapeHtml(c.channel)}</td>
        <td class="num">${escapeHtml(formatMoney(c.grossReceipts))}</td>
        <td class="num">${escapeHtml(formatMoney(c.otherInflows))}</td>
        <td class="num">${escapeHtml(formatMoney(c.expensesOut))}</td>
        <td class="num">${escapeHtml(formatMoney(c.refunds))}</td>
        <td class="num"><strong>${escapeHtml(formatMoney(c.netBalance))}</strong></td>
        <td class="num">${c.count}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Clôture de caisse · ${escapeHtml(closure.period)}</title>
<style>
  body { font-family: system-ui, sans-serif; color: #172B46; padding: 18px; font-size: 12px; }
  h1 { margin: 0 0 4px; font-size: 18px; }
  p { margin: 0 0 14px; color: #475569; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left; }
  th { background: #f8fafc; font-weight: 600; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  tfoot td { background: #f1f5f9; font-weight: 700; }
</style>
</head>
<body>
  <h1>${escapeHtml(settings.school.name)} — Clôture de caisse par canal</h1>
  <p>Période du ${escapeHtml(formatDate(closure.startDate))} au ${escapeHtml(formatDate(closure.endDate))} · Imprimé le ${escapeHtml(formatDate(todayDate()))}</p>
  <table>
    <thead>
      <tr>
        <th>Canal</th>
        <th class="num">Encaissements</th>
        <th class="num">Autres recettes</th>
        <th class="num">Dépenses</th>
        <th class="num">Remboursements</th>
        <th class="num">Solde net</th>
        <th class="num">Opérations</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td>Total cumulé</td>
        <td class="num">${escapeHtml(formatMoney(closure.totals.grossReceipts))}</td>
        <td class="num">${escapeHtml(formatMoney(closure.totals.otherInflows))}</td>
        <td class="num">${escapeHtml(formatMoney(closure.totals.expensesOut))}</td>
        <td class="num">${escapeHtml(formatMoney(closure.totals.refunds))}</td>
        <td class="num">${escapeHtml(formatMoney(closure.totals.netBalance))}</td>
        <td class="num">${closure.totals.count}</td>
      </tr>
    </tfoot>
  </table>
</body>
</html>`;
}

export function buildOverdueListPrintHtml(reminders: StudentReminder[]): string {
  const settings = getSettings();
  const rows = reminders
    .map(
      (r) => `
      <tr>
        <td>${escapeHtml(r.student.name)} (${escapeHtml(getStudentMatricule(r.student))})</td>
        <td>${escapeHtml(r.student.level)} · ${escapeHtml(r.student.group)}</td>
        <td>${escapeHtml(r.student.parent || '—')} (${escapeHtml(r.student.phone || '—')})</td>
        <td class="num">${escapeHtml(formatMoney(r.dueNow))}</td>
        <td class="num">${escapeHtml(formatMoney(r.upcoming))}</td>
        <td class="num"><strong>${escapeHtml(formatMoney(r.totalDue))}</strong></td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Liste des impayés et échéances</title>
<style>
  body { font-family: system-ui, sans-serif; color: #172B46; padding: 18px; font-size: 12px; }
  h1 { margin: 0 0 4px; font-size: 18px; }
  p { margin: 0 0 14px; color: #475569; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left; }
  th { background: #f8fafc; font-weight: 600; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
  <h1>${escapeHtml(settings.school.name)} — État des soldes dus</h1>
  <p>Édition au ${escapeHtml(formatDate(todayDate()))} · ${reminders.length} élève(s)</p>
  <table>
    <thead>
      <tr>
        <th>Élève</th>
        <th>Niveau / Groupe</th>
        <th>Parent / Téléphone</th>
        <th class="num">En retard</th>
        <th class="num">À venir</th>
        <th class="num">Total dû</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`;
}
