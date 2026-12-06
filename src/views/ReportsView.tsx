import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { formatDate, formatMoney, todayDate } from '../core/abidjan-time.ts';
import { downloadTextFile } from '../core/finance-engine.ts';
import { buildOverdueListPrintHtml, printHtmlViaIframe } from '../core/receipt-printer.ts';
import {
  buildOverdueCsv,
  buildReportsSummary,
  resolveReportRange,
  type ReportPreset,
} from '../core/reports-engine.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

const MONTH_SHORT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];

export function ReportsView() {
  const { students, ledger, attendance } = useWorkspace();
  const [preset, setPreset] = useState<ReportPreset>('current_month');
  const [customStart, setCustomStart] = useState(todayDate().slice(0, 7) + '-01');
  const [customEnd, setCustomEnd] = useState(todayDate());
  const [dueFilter, setDueFilter] = useState<'all' | 'overdue' | 'upcoming'>('all');

  const range = useMemo(
    () => resolveReportRange(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const summary = useMemo(
    () => buildReportsSummary(range, students, ledger, attendance),
    [range, students, ledger, attendance]
  );

  const filteredDue = useMemo(() => {
    if (dueFilter === 'overdue') return summary.reminders.filter((r) => r.dueNow > 0);
    if (dueFilter === 'upcoming') return summary.reminders.filter((r) => r.dueNow === 0);
    return summary.reminders;
  }, [summary.reminders, dueFilter]);

  const maxChannelGross = Math.max(
    1,
    ...summary.closure.channels.map((c) => c.grossReceipts + c.otherInflows)
  );

  // Real 6-month trend derived strictly from ledger.payments + attendance
  const monthlySeries = useMemo(() => {
    const today = todayDate();
    const [curY, curM] = today.split('-').map(Number);
    const months: Array<{ ym: string; label: string; collected: number; attendancePct: number | null }> = [];

    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(Date.UTC(curY, curM - 1 - offset, 1));
      const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = MONTH_SHORT[d.getUTCMonth()] || ym.slice(5);

      const collected = ledger.payments
        .filter((p) => !p.deletedAt && p.date.startsWith(ym))
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);

      let totalEntries = 0;
      let presentCount = 0;
      for (const s of attendance) {
        if (s.deletedAt || s.sessionStatus === 'cancelled' || !s.date.startsWith(ym)) continue;
        for (const e of s.entries || []) {
          totalEntries++;
          if (e.status === 'present' || e.status === 'late') presentCount++;
        }
      }
      const attendancePct = totalEntries > 0 ? Math.round((presentCount / totalEntries) * 100) : null;
      months.push({ ym, label, collected, attendancePct });
    }
    return months;
  }, [ledger.payments, attendance]);

  const maxCollected = Math.max(1, ...monthlySeries.map((m) => m.collected));
  const chartW = 560;
  const chartH = 150;
  const padX = 28;
  const padY = 18;
  const innerW = chartW - padX * 2;
  const innerH = chartH - padY * 2;

  const collectedPoints = monthlySeries.map((m, idx) => {
    const x = padX + (idx / Math.max(1, monthlySeries.length - 1)) * innerW;
    const y = padY + innerH - (m.collected / maxCollected) * innerH;
    return { x, y, ...m };
  });

  const collectedPolyline = collectedPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const collectedArea = `${padX},${padY + innerH} ${collectedPolyline} ${padX + innerW},${padY + innerH}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-[#172B46]">Rapports &amp; Pilotage</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Période analysée : {formatDate(range.start)} → {formatDate(range.end)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-x-auto no-scrollbar rounded-2xl bg-white p-1 border border-slate-200/80 shadow-2xs max-w-full">
            {(
              [
                ['current_month', 'Ce mois'],
                ['previous_month', 'Mois précédent'],
                ['last_3_months', '3 mois'],
                ['school_year', 'Année'],
                ['all_time', 'Tout'],
                ['custom', 'Dates'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={preset === k}
                onClick={() => setPreset(k)}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                  preset === k ? 'bg-[#F28A45] text-white' : 'text-slate-600 hover:text-[#172B46]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                aria-label="Date de début"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-2.5 tabular-nums"
              />
              <span>→</span>
              <input
                type="date"
                aria-label="Date de fin"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-2.5 tabular-nums"
              />
            </div>
          )}
        </div>
      </div>

      {/* Period Financial KPIs (2x2 on mobile, 4-col desktop) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-2xs">
          <div className="text-xs text-slate-500">Scolarités encaissées</div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold font-mono tabular-nums text-[#27856F]">
            {formatMoney(summary.studentReceipts)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-2xs">
          <div className="text-xs text-slate-500">Autres recettes</div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold font-mono tabular-nums text-[#172B46]">
            {formatMoney(summary.otherInflows)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-2xs">
          <div className="text-xs text-slate-500">Dépenses &amp; remb.</div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold font-mono tabular-nums text-[#DC2626]">
            {formatMoney(summary.totalOut + summary.totalRefunds)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-[#DCE8F0]/45 p-4 sm:p-5 shadow-2xs">
          <div className="text-xs font-semibold text-[#172B46]">Flux net de la période</div>
          <div className="mt-1.5 text-lg sm:text-xl font-extrabold font-mono tabular-nums text-[#172B46]">
            {formatMoney(summary.netCashFlow)}
          </div>
        </div>
      </section>

      {/* Real 6-Month Collections Trend Chart */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#172B46]">
              Évolution des encaissements (6 derniers mois)
            </h3>
            <p className="text-xs text-slate-500">
              Données calculées directement depuis les paiements validés et l’assiduité mensuelle
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#172B46]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#172B46]" />
              Encaissements
            </span>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <svg viewBox={`0 0 ${chartW} ${chartH + 24}`} className="w-full min-w-[320px] h-44">
            <defs>
              <linearGradient id="capReportArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#172B46" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#172B46" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            {[0, 0.5, 1].map((t) => {
              const y = padY + innerH * (1 - t);
              return (
                <line
                  key={t}
                  x1={padX}
                  x2={chartW - padX}
                  y1={y}
                  y2={y}
                  stroke="#E2E8F0"
                  strokeDasharray="3 3"
                />
              );
            })}
            <polygon points={collectedArea} fill="url(#capReportArea)" />
            <polyline
              fill="none"
              stroke="#172B46"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={collectedPolyline}
            />
            {collectedPoints.map((pt) => (
              <g key={pt.ym}>
                <circle cx={pt.x} cy={pt.y} r="4" fill="#F28A45" stroke="#FFFFFF" strokeWidth="1.5" />
                <text
                  x={pt.x}
                  y={chartH + 14}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#64748B"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {pt.label}
                </text>
              </g>
            ))}
          </svg>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-slate-100 text-center">
          {monthlySeries.map((m) => (
            <div key={m.ym} className="rounded-xl bg-[#F5F4F0]/70 p-2">
              <div className="text-[11px] font-semibold text-slate-500">{m.label}</div>
              <div className="text-xs font-bold font-mono tabular-nums text-[#172B46] mt-0.5">
                {formatMoney(m.collected, false)}
              </div>
              <div className="text-[10px] text-[#27856F] font-mono tabular-nums">
                {m.attendancePct !== null ? `${m.attendancePct}% prés.` : '—'}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Visual Channel Bars & Group Attendance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4 shadow-2xs">
          <h3 className="text-base font-bold text-[#172B46]">
            Répartition des encaissements par canal
          </h3>
          <div className="space-y-3">
            {summary.closure.channels.map((ch) => {
              const gross = ch.grossReceipts + ch.otherInflows;
              const pct = Math.round((gross / maxChannelGross) * 100);
              return (
                <div key={ch.channel} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-[#172B46]">{ch.channel}</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatMoney(gross)} (net {formatMoney(ch.netBalance)})
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-[#172B46] rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
          <div className="px-5 py-4 border-b border-slate-100">
            <h3 className="text-base font-bold text-[#172B46]">
              Effectifs &amp; assiduité par groupe
            </h3>
          </div>
          {/* Mobile Compact Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {summary.byGroup.map((g) => {
              const rate =
                g.totalEntries > 0
                  ? `${Math.round((g.presentCount / g.totalEntries) * 100)} %`
                  : '—';
              return (
                <div key={g.group} className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[#172B46]">{g.group}</div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {g.activeCount} actif(s) · {g.sessionsCount} séance(s)
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-sm font-bold text-[#27856F]">{rate}</div>
                    <div className="text-[11px] text-slate-400">Présence</div>
                  </div>
                </div>
              );
            })}
          </div>
          {/* Desktop Table */}
          <div className="hidden md:block">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F5F4F0]/80 text-xs text-slate-600">
                  <th className="py-2.5 px-4">Groupe</th>
                  <th className="py-2.5 px-4 text-right">Actifs</th>
                  <th className="py-2.5 px-4 text-right">Séances</th>
                  <th className="py-2.5 px-4 text-right">Taux présence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.byGroup.map((g) => {
                  const rate =
                    g.totalEntries > 0
                      ? `${Math.round((g.presentCount / g.totalEntries) * 100)} %`
                      : '—';
                  return (
                    <tr key={g.group}>
                      <td className="py-2.5 px-4 font-semibold text-[#172B46]">{g.group}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{g.activeCount}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{g.sessionsCount}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#27856F] font-semibold">
                        {rate}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Overdue Breakdown */}
      <section className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#172B46]">
              Créances &amp; Soldes ouverts ({filteredDue.length})
            </h3>
            <p className="text-xs text-slate-500 tabular-nums">
              En retard : {formatMoney(summary.totalDueNow)} · À venir : {formatMoney(summary.totalUpcoming)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-[#F5F4F0] p-1 border border-slate-200/80">
              {(['all', 'overdue', 'upcoming'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={dueFilter === f}
                  onClick={() => setDueFilter(f)}
                  className={`min-h-[40px] px-3 py-1 rounded-lg text-xs font-semibold ${
                    dueFilter === f ? 'bg-white text-[#172B46] shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  {f === 'all' ? 'Tous' : f === 'overdue' ? 'En retard' : 'À venir'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => printHtmlViaIframe(buildOverdueListPrintHtml(filteredDue))}
              className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#172B46] text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimer</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  buildOverdueCsv(filteredDue),
                  `cap-savoir-creances-${todayDate()}.csv`,
                  'text/csv;charset=utf-8'
                )
              }
              className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exporter CSV</span>
            </button>
          </div>
        </div>

        {filteredDue.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Aucune créance ouverte.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredDue.slice(0, 25).map((item) => (
              <div key={item.student.id} className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
                <div>
                  <div className="font-semibold text-[#172B46]">{item.student.name}</div>
                  <div className="text-xs text-slate-500">
                    {item.student.level} · {item.student.group}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className={`font-bold ${item.dueNow > 0 ? 'text-[#DC2626]' : 'text-[#D97706]'}`}>
                    {formatMoney(item.totalDue)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
