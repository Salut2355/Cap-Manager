import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, MessageCircle, Printer, Search, X } from 'lucide-react';
import { formatDate, formatMoney, todayDate } from '../core/abidjan-time.ts';
import {
  ATTENDANCE_STATUS_META,
} from '../core/attendance-store.ts';
import {
  buildOverdueReminderWhatsAppUrl,
  computeStudentBalance,
  downloadTextFile,
  getChargeBalance,
  getReminders,
  markReceiptPrinted,
} from '../core/finance-engine.ts';
import { buildOfficialReceiptHtml, printHtmlViaIframe } from '../core/receipt-printer.ts';
import { getFeeForLevel } from '../core/settings-store.ts';
import {
  LEVELS,
  addStudent,
  buildStudentsCsv,
  checkGroupAssignmentCompatibility,
  findDuplicateStudent,
  getEffectiveMonthlyFee,
  getStudentMatricule,
  matchesGroup,
  setStudentArchived,
  updateStudent,
} from '../core/students-store.ts';
import type { DiscountType, Payment, Student } from '../core/types.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

type DetailTab = 'profile' | 'finance' | 'attendance';

export function StudentsView() {
  const {
    students,
    attendance,
    ledger,
    settings,
    cloud,
    selectedStudentId,
    setSelectedStudentId,
    setView,
    syncDomain,
    canWriteDomain,
    confirmDialog,
    openPromiseModal,
    notify,
  } = useWorkspace();

  const isTeacher = cloud.role === 'enseignant';
  const canEdit = canWriteDomain('students');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all' | 'attention'>('active');
  const [groupFilter, setGroupFilter] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [detailTab, setDetailTab] = useState<DetailTab>('profile');

  const [drawerMode, setDrawerMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);

  // Form state
  const [formName, setFormName] = useState('');
  const [formLevel, setFormLevel] = useState<string>('CP1');
  const [formParent, setFormParent] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formNeighborhood, setFormNeighborhood] = useState('');
  const [formGroup, setFormGroup] = useState<string>(settings.groups[0]?.name || 'G1');
  const [formStartDate, setFormStartDate] = useState<string>(todayDate());
  const [formExempted, setFormExempted] = useState(false);
  const [formDiscountType, setFormDiscountType] = useState<DiscountType>('none');
  const [formDiscountValue, setFormDiscountValue] = useState('0');
  const [formOverrideReason, setFormOverrideReason] = useState('');
  const [saving, setSaving] = useState(false);

  // Departure modal state
  const [departureTarget, setDepartureTarget] = useState<Student | null>(null);
  const [departureDate, setDepartureDate] = useState(todayDate());
  const [departureReason, setDepartureReason] = useState('');
  const departureDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = departureDialogRef.current;
    if (!dlg) return;
    if (departureTarget && !dlg.open) dlg.showModal();
    else if (!departureTarget && dlg.open) dlg.close();
  }, [departureTarget]);

  const openCreateDrawer = React.useCallback(() => {
    setEditingStudent(null);
    setFormName('');
    setFormLevel(settings.levels.find((l) => l.active)?.name || 'CP1');
    setFormParent('');
    setFormPhone('');
    setFormNeighborhood('');
    setFormGroup(settings.groups.find((g) => g.active)?.name || 'G1');
    setFormStartDate(todayDate());
    setFormExempted(false);
    setFormDiscountType('none');
    setFormDiscountValue('0');
    setFormOverrideReason('');
    setDrawerMode('create');
  }, [settings.levels, settings.groups]);

  const openEditDrawer = (stu: Student) => {
    setEditingStudent(stu);
    setFormName(stu.name);
    setFormLevel(stu.level);
    setFormParent(stu.parent);
    setFormPhone(stu.phone);
    setFormNeighborhood(stu.neighborhood || '');
    setFormGroup(stu.group);
    setFormStartDate(stu.startDate);
    setFormExempted(stu.registrationExempted);
    setFormDiscountType(stu.discountType || 'none');
    setFormDiscountValue(String(stu.discountValue || 0));
    setFormOverrideReason('');
    setDrawerMode('edit');
  };

  useEffect(() => {
    const handler = () => openCreateDrawer();
    window.addEventListener('cap-savoir:new-student', handler);
    return () => window.removeEventListener('cap-savoir:new-student', handler);
  }, [openCreateDrawer]);

  useEffect(() => {
    if (!selectedStudentId && drawerMode === 'closed') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (drawerMode !== 'closed') setDrawerMode('closed');
        else if (selectedStudentId) setSelectedStudentId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedStudentId, drawerMode, setSelectedStudentId]);

  useEffect(() => {
    setDetailTab('profile');
  }, [selectedStudentId]);

  const attentionMap = useMemo(() => {
    const reminders = isTeacher ? [] : getReminders(ledger, students);
    const reminderByStudent = new Map(reminders.map((r) => [r.student.id, r]));
    const reasons = new Map<string, string[]>();

    for (const s of students) {
      if (s.archived) continue;
      const list: string[] = [];
      if (s.billingHistoryVerified === false && !ledger.billingBaselines.some((b) => b.studentId === s.id)) {
        list.push('Ancien élève à régulariser');
      }
      if (!s.phone?.trim()) {
        list.push('Téléphone manquant');
      }
      const rem = reminderByStudent.get(s.id);
      if (rem && rem.dueNow > 0) {
        list.push('Impayé en retard');
      } else if (rem && rem.dueSoonJ5 > 0) {
        list.push('Échéance J-5');
      }
      const compat = checkGroupAssignmentCompatibility(s.group, s.level, students, s.id);
      if (!compat.levelAllowed) {
        list.push(`Dérogation niveau (${s.level} en ${s.group})`);
      }
      if (list.length > 0) reasons.set(s.id, list);
    }
    return reasons;
  }, [students, ledger, isTeacher]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => {
        if (statusFilter === 'active' && s.archived) return false;
        if (statusFilter === 'archived' && !s.archived) return false;
        if (statusFilter === 'attention' && (!attentionMap.has(s.id) || s.archived)) return false;
        if (groupFilter && !matchesGroup(s.group, groupFilter)) return false;
        if (levelFilter && s.level !== levelFilter) return false;
        if (q) {
          const hay = [
            getStudentMatricule(s),
            s.name,
            s.parent,
            s.phone,
            s.neighborhood || '',
            s.level,
            s.group,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [students, statusFilter, groupFilter, levelFilter, search, attentionMap]);

  const detailStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const detailBalance = useMemo(() => {
    if (!detailStudent || isTeacher) return null;
    return computeStudentBalance(detailStudent.id, ledger);
  }, [detailStudent, isTeacher, ledger]);

  const detailFinancialItems = useMemo(() => {
    if (!detailStudent || isTeacher) {
      return { charges: [], payments: [], refunds: [] };
    }
    const charges = ledger.charges
      .filter((c) => !c.deletedAt && c.studentId === detailStudent.id)
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
      .map((c) => {
        const balance = getChargeBalance(c, ledger);
        const paid = Math.max(0, Number(c.amount || 0) - balance);
        return { charge: c, balance, paid };
      });
    const payments = ledger.payments
      .filter((p) => !p.deletedAt && p.studentId === detailStudent.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    const refunds = ledger.refunds
      .filter((r) => !r.deletedAt && r.studentId === detailStudent.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    return { charges, payments, refunds };
  }, [detailStudent, isTeacher, ledger]);

  const detailAttendance = useMemo(() => {
    if (!detailStudent) return { total: 0, present: 0, late: 0, absent: 0, rows: [] as Array<{ date: string; group: string; status: keyof typeof ATTENDANCE_STATUS_META; reason: string }> };
    let total = 0;
    let present = 0;
    let late = 0;
    let absent = 0;
    const rows: Array<{ date: string; group: string; status: keyof typeof ATTENDANCE_STATUS_META; reason: string }> = [];
    const sortedSessions = [...attendance].sort((a, b) => b.date.localeCompare(a.date));
    for (const session of sortedSessions) {
      if (session.sessionStatus === 'cancelled') continue;
      const entry = session.entries?.find((e) => e.studentId === detailStudent.id);
      if (!entry) continue;
      total++;
      if (entry.status === 'present') present++;
      else if (entry.status === 'late') late++;
      else absent++;
      rows.push({
        date: session.date,
        group: session.group,
        status: entry.status,
        reason: entry.reason || '',
      });
    }
    return { total, present, late, absent, rows };
  }, [detailStudent, attendance]);

  const formCompat = useMemo(() => {
    if (drawerMode === 'closed') return null;
    return checkGroupAssignmentCompatibility(formGroup, formLevel, students, editingStudent?.id || null);
  }, [drawerMode, formGroup, formLevel, students, editingStudent]);

  const needsOverrideReason = useMemo(() => {
    if (!formCompat) return false;
    if (formCompat.levelAllowed && !formCompat.capacityFull) return false;
    if (
      drawerMode === 'edit' &&
      editingStudent &&
      editingStudent.group === formGroup &&
      editingStudent.level === formLevel
    ) {
      return false;
    }
    return true;
  }, [formCompat, drawerMode, editingStudent, formGroup, formLevel]);

  const officialFeePreview = getFeeForLevel(formLevel) ?? 5000;
  const discountPreview = getEffectiveMonthlyFee(
    { discountType: formDiscountType, discountValue: Number(formDiscountValue || 0) },
    officialFeePreview
  );

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!formName.trim()) {
      notify('Le nom de l’élève est obligatoire.', 'error');
      return;
    }
    if (needsOverrideReason && !formOverrideReason.trim()) {
      notify('Précisez le motif de dérogation pour cette affectation de groupe.', 'error');
      return;
    }

    const dup = findDuplicateStudent(
      { name: formName, phone: formPhone },
      editingStudent?.id || null
    );
    if (dup) {
      const proceed = await confirmDialog({
        title: 'Doublon potentiel détecté',
        message: `Un élève nommé « ${dup.name} » (${getStudentMatricule(dup)} · ${dup.level} · ${dup.group}) existe déjà. Voulez-vous quand même enregistrer ?`,
        confirmLabel: 'Enregistrer quand même',
      });
      if (!proceed) return;
    }

    setSaving(true);
    try {
      if (drawerMode === 'edit' && editingStudent) {
        await updateStudent(
          editingStudent.id,
          {
            name: formName,
            level: formLevel,
            parent: formParent,
            phone: formPhone,
            neighborhood: formNeighborhood,
            group: formGroup,
            discountType: formDiscountType,
            discountValue: Number(formDiscountValue || 0),
            overrideReason: formOverrideReason,
          },
          cloud.userEmail || undefined,
          () => syncDomain('students')
        );
        notify(`Fiche de ${formName.trim()} mise à jour.`, 'success');
      } else {
        const created = await addStudent(
          {
            name: formName,
            level: formLevel,
            parent: formParent,
            phone: formPhone,
            neighborhood: formNeighborhood,
            group: formGroup,
            startDate: formStartDate,
            registrationExempted: formExempted,
            discountType: formDiscountType,
            discountValue: Number(formDiscountValue || 0),
            overrideReason: formOverrideReason,
          },
          cloud.userEmail || undefined,
          () => syncDomain('students')
        );
        setSelectedStudentId(created.id);
        notify(`${created.name} (${created.matricule}) inscrit(e) dans le groupe ${created.group}.`, 'success');
      }
      setDrawerMode('closed');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Enregistrement impossible.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveAction = async (stu: Student) => {
    if (!stu.archived) {
      setDepartureDate(todayDate());
      setDepartureReason('');
      setDepartureTarget(stu);
      return;
    }
    const ok = await confirmDialog({
      title: 'Réactiver cet élève',
      message: `Réactiver ${stu.name} (${getStudentMatricule(stu)}) dans les effectifs actifs ?`,
      confirmLabel: 'Réactiver',
      tone: 'primary',
    });
    if (!ok) return;
    try {
      await setStudentArchived(stu.id, false, cloud.userEmail || undefined, () => syncDomain('students'));
      notify(`${stu.name} réactivé.`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action impossible.', 'error');
    }
  };

  const handleConfirmDeparture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!departureTarget) return;
    try {
      await setStudentArchived(
        departureTarget.id,
        true,
        cloud.userEmail || undefined,
        () => syncDomain('students'),
        {
          departureDate: departureDate || todayDate(),
          departureReason: departureReason.trim() || 'Départ / fin de suivi',
        }
      );
      notify(`${departureTarget.name} archivé (départ le ${formatDate(departureDate || todayDate())}).`, 'info');
      setDepartureTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Archivage impossible.', 'error');
    }
  };

  const handlePrintStudentReceipt = async (payment: Payment, student: Student) => {
    const isDuplicate = Number(payment.receiptPrintCount || 0) >= 1;
    const updated = await markReceiptPrinted(payment.id, () => syncDomain('operations'));
    const charge = ledger.charges.find((c) => c.id === payment.chargeId) || null;
    printHtmlViaIframe(
      buildOfficialReceiptHtml({
        payment: updated || payment,
        charge,
        student,
        isDuplicate,
      })
    );
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Count & Export Bar */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          <strong className="font-semibold text-[#172B46]">{filteredStudents.length}</strong> sur{' '}
          {students.length} élève(s)
        </p>
        <button
          type="button"
          onClick={() =>
            downloadTextFile(
              buildStudentsCsv(filteredStudents),
              `cap-savoir-eleves-${todayDate()}.csv`,
              'text/csv;charset=utf-8'
            )
          }
          className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#172B46] hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Exporter CSV</span>
        </button>
      </div>

      {/* Filters Bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 flex flex-col lg:flex-row lg:items-center gap-3 shadow-2xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, parent, téléphone, matricule ou quartier…"
            className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 bg-[#F5F4F0] text-sm focus:bg-white focus:border-[#F28A45] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-x-auto no-scrollbar rounded-xl bg-[#F5F4F0] p-1 border border-slate-200/80 max-w-full">
            {([
              { id: 'all', label: `Tous (${students.length})` },
              { id: 'active', label: `Actifs (${students.filter((s) => !s.archived).length})` },
              { id: 'attention', label: `À traiter (${attentionMap.size})` },
              { id: 'archived', label: 'Archivés' },
            ] as const).map((st) => (
              <button
                key={st.id}
                type="button"
                aria-pressed={statusFilter === st.id}
                onClick={() => setStatusFilter(st.id)}
                className={`min-h-[40px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  statusFilter === st.id
                    ? 'bg-[#F28A45] text-white shadow-2xs'
                    : st.id === 'attention' && attentionMap.size > 0
                      ? 'text-[#D97706] hover:text-[#172B46]'
                      : 'text-slate-600 hover:text-[#172B46]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filtrer par groupe"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-[#172B46]"
          >
            <option value="">Tous les groupes</option>
            {settings.groups.map((g) => (
              <option key={g.id} value={g.name}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrer par niveau"
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-[#172B46]"
          >
            <option value="">Tous les niveaux</option>
            {settings.levels.map((l) => (
              <option key={l.name} value={l.name}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Data Grid (Desktop) / Touch Cards (Mobile) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
        {filteredStudents.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500">
              {students.length === 0
                ? 'Aucun élève inscrit pour le moment.'
                : 'Aucun élève ne correspond aux critères sélectionnés.'}
            </p>
            {students.length === 0 && canEdit ? (
              <button
                type="button"
                onClick={openCreateDrawer}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-xs font-semibold text-white"
              >
                Inscrire le premier élève
              </button>
            ) : students.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                  setGroupFilter('');
                  setLevelFilter('');
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-[#F5F4F0] hover:bg-slate-100 text-xs font-semibold text-[#172B46]"
              >
                Réinitialiser les filtres
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F5F4F0]/80 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Élève &amp; Matricule</th>
                    <th className="py-3 px-4">Niveau &amp; Groupe</th>
                    <th className="py-3 px-4">Parent / Contact</th>
                    <th className="py-3 px-4">Entrée</th>
                    {!isTeacher && <th className="py-3 px-4 text-right">Tarif mensuel</th>}
                    {!isTeacher && <th className="py-3 px-4 text-right">Solde dû</th>}
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredStudents.map((stu) => {
                    const baseFee = getFeeForLevel(stu.level) ?? 5000;
                    const eff = getEffectiveMonthlyFee(stu, baseFee);
                    const bal = isTeacher ? null : computeStudentBalance(stu.id, ledger);
                    const attention = attentionMap.get(stu.id);
                    const matricule = getStudentMatricule(stu);
                    return (
                      <tr
                        key={stu.id}
                        className="hover:bg-[#F5F4F0]/60 transition-colors cursor-pointer"
                        onClick={() => setSelectedStudentId(stu.id)}
                      >
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-[#172B46]">{stu.name}</span>
                            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[#DCE8F0]/70 text-[#172B46]">
                              {matricule}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {stu.archived ? `Archivé${stu.departureDate ? ` (${formatDate(stu.departureDate)})` : ''}` : 'Actif'}
                            {stu.neighborhood ? ` · ${stu.neighborhood}` : ''}
                            {eff.discountAmount > 0 ? ` · ${eff.label}` : ''}
                            {stu.paymentPromiseDate
                              ? ` · Promesse ${formatDate(stu.paymentPromiseDate)}`
                              : ''}
                          </div>
                          {attention && attention.length > 0 && (
                            <div className="text-[11px] font-medium text-[#D97706] mt-0.5">
                              {attention.join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                          {stu.level} · {stu.group}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="text-slate-700 truncate max-w-[180px]">{stu.parent || '—'}</div>
                          <div className="text-xs font-mono text-slate-500 tabular-nums">{stu.phone || '—'}</div>
                        </td>
                        <td className="py-2.5 px-4 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatDate(stu.startDate)}
                        </td>
                        {!isTeacher && (
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatMoney(eff.effectiveFee)}
                          </td>
                        )}
                        {!isTeacher && (
                          <td
                            className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              (bal?.remaining || 0) > 0 ? 'text-[#DC2626]' : 'text-[#27856F]'
                            }`}
                          >
                            {formatMoney(bal?.remaining || 0)}
                          </td>
                        )}
                        <td
                          className="py-2.5 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedStudentId(stu.id)}
                            className="text-xs font-semibold text-[#172B46] hover:text-[#F28A45] px-2 py-1"
                          >
                            Détails
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditDrawer(stu)}
                              className="text-xs font-medium text-slate-600 hover:text-[#172B46] px-2 py-1"
                            >
                              Modifier
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Touch Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredStudents.map((stu) => {
                const bal = isTeacher ? null : computeStudentBalance(stu.id, ledger);
                const matricule = getStudentMatricule(stu);
                const initials = stu.name
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase() || '')
                  .join('');
                return (
                  <button
                    key={stu.id}
                    type="button"
                    onClick={() => setSelectedStudentId(stu.id)}
                    className="w-full min-h-[68px] px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#F5F4F0] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center text-xs font-bold ${
                          stu.archived
                            ? 'bg-slate-100 text-slate-500'
                            : 'bg-[#DCE8F0] text-[#172B46]'
                        }`}
                      >
                        {initials || 'CS'}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-sm font-bold text-[#172B46] truncate">{stu.name}</span>
                          <span className="text-[11px] font-mono text-slate-500 shrink-0">
                            {matricule}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 truncate mt-0.5">
                          {stu.level} · {stu.group}
                          {stu.neighborhood ? ` · ${stu.neighborhood}` : ''}
                          {stu.phone ? ` · ${stu.phone}` : ''}
                        </div>
                      </div>
                    </div>
                    {!isTeacher ? (
                      <div className="text-right shrink-0">
                        <div
                          className={`text-xs font-bold font-mono tabular-nums ${
                            (bal?.remaining || 0) > 0 ? 'text-[#DC2626]' : 'text-[#27856F]'
                          }`}
                        >
                          {formatMoney(bal?.remaining || 0)}
                        </div>
                        <div
                          className={`text-[10px] font-semibold mt-0.5 ${
                            stu.archived
                              ? 'text-slate-400'
                              : (bal?.remaining || 0) > 0
                                ? 'text-[#D97706]'
                                : 'text-[#27856F]'
                          }`}
                        >
                          {stu.archived ? 'Archivé' : (bal?.remaining || 0) > 0 ? 'À suivre' : 'À jour'}
                        </div>
                      </div>
                    ) : (
                      <span className="text-[11px] font-semibold text-[#27856F] shrink-0">
                        {stu.archived ? 'Archivé' : 'Actif'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* 360° Student Detail Slide-Over Drawer (3 Tabs) */}
      {detailStudent && (
        <div
          className="fixed inset-0 z-40 bg-[#172B46]/50 backdrop-blur-xs flex justify-end"
          onClick={() => setSelectedStudentId(null)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-detail-title"
            className="w-full max-w-xl bg-white h-full overflow-y-auto p-6 space-y-5 border-l border-slate-200 sm:rounded-l-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 id="student-detail-title" className="text-lg font-bold text-[#172B46]">
                    {detailStudent.name}
                  </h3>
                  <span className="text-xs font-mono text-slate-500">
                    {getStudentMatricule(detailStudent)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {detailStudent.level} · {detailStudent.group} · Entré(e) le{' '}
                  {formatDate(detailStudent.startDate)} ·{' '}
                  {detailStudent.archived ? 'Archivé' : 'Actif'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudentId(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="Fermer la fiche"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 3 Drawer Tabs */}
            <div role="tablist" className="grid grid-cols-3 gap-1 rounded-lg bg-[#F5F4F0] p-1 border border-slate-200">
              {([
                { id: 'profile', label: 'Dossier & groupes' },
                { id: 'finance', label: 'Échéances & reçus', hidden: isTeacher },
                { id: 'attendance', label: 'Présences' },
              ] as Array<{ id: DetailTab; label: string; hidden?: boolean }>)
                .filter((t) => !t.hidden)
                .map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={detailTab === tab.id}
                    onClick={() => setDetailTab(tab.id)}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                      detailTab === tab.id
                        ? 'bg-white text-[#172B46] shadow-xs'
                        : 'text-slate-600 hover:text-[#172B46]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
            </div>

            {/* Tab 1: Dossier & groupes */}
            {detailTab === 'profile' && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3 text-sm rounded-lg border border-slate-200 p-3.5 bg-[#F5F4F0]/50">
                  <div>
                    <span className="text-xs text-slate-500 block">Parent / Tuteur</span>
                    <strong className="font-medium text-[#172B46]">{detailStudent.parent || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Téléphone</span>
                    <strong className="font-mono text-[#172B46] tabular-nums">
                      {detailStudent.phone || '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Quartier / Secteur</span>
                    <strong className="font-medium text-[#172B46]">{detailStudent.neighborhood || 'Non renseigné'}</strong>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Remise / Bourse</span>
                    <strong className="font-medium text-[#172B46]">
                      {getEffectiveMonthlyFee(
                        detailStudent,
                        getFeeForLevel(detailStudent.level) ?? 5000
                      ).label || 'Tarif normal'}
                    </strong>
                  </div>
                </div>

                {detailStudent.archived && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                    <div className="font-semibold">
                      Élève archivé{detailStudent.departureDate ? ` · Départ effectif le ${formatDate(detailStudent.departureDate)}` : ''}
                    </div>
                    {detailStudent.departureReason && (
                      <div>Motif : {detailStudent.departureReason}</div>
                    )}
                    <div>Aucune nouvelle échéance n’est générée après la date de départ.</div>
                  </div>
                )}

                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openEditDrawer(detailStudent)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] hover:bg-slate-50"
                    >
                      Modifier la fiche
                    </button>
                    {!isTeacher && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStudentId(null);
                            setView('operations', { subTab: 'payments', filter: detailStudent.name });
                          }}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F28A45] text-xs font-semibold text-white"
                        >
                          Encaisser
                        </button>
                        <button
                          type="button"
                          onClick={() => openPromiseModal(detailStudent)}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium text-[#172B46] hover:bg-slate-50"
                        >
                          Promesse de paiement
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleArchiveAction(detailStudent)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium ${
                        detailStudent.archived
                          ? 'text-[#27856F] hover:bg-emerald-50'
                          : 'text-[#DC2626] hover:bg-red-50'
                      }`}
                    >
                      {detailStudent.archived ? 'Réactiver' : 'Enregistrer un départ'}
                    </button>
                  </div>
                )}

                <div className="border-t border-slate-200 pt-4 space-y-2">
                  <h4 className="text-sm font-semibold text-[#172B46]">Historique parcours</h4>
                  <div className="space-y-2 text-xs text-slate-600">
                    {(detailStudent.groupHistory || []).map((g, i) => (
                      <div key={i} className="rounded-lg border border-slate-100 bg-[#F5F4F0]/50 px-3 py-2">
                        <div className="flex justify-between font-medium text-[#172B46]">
                          <span>
                            {g.previousGroup ? `Transfert ${g.previousGroup} → ${g.group}` : `Groupe ${g.group}`}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {formatDate(g.effectiveFrom)}
                          </span>
                        </div>
                        {g.overrideReason && (
                          <div className="text-[11px] text-[#D97706] mt-0.5">
                            Dérogation : {g.overrideReason}
                          </div>
                        )}
                      </div>
                    ))}
                    {(detailStudent.levelHistory || []).map((l, i) => (
                      <div key={`lvl-${i}`} className="flex justify-between text-slate-500 px-1">
                        <span>Niveau {l.level}</span>
                        <span className="font-mono tabular-nums">{formatDate(l.effectiveFrom)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Échéances & reçus */}
            {detailTab === 'finance' && !isTeacher && detailBalance && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-[#172B46]">Situation financière</h4>
                  {detailBalance.remaining > 0 &&
                    buildOverdueReminderWhatsAppUrl(
                      detailStudent,
                      detailBalance.remaining,
                      0,
                      settings.school.name
                    ) && (
                      <a
                        href={buildOverdueReminderWhatsAppUrl(
                          detailStudent,
                          detailBalance.remaining,
                          0,
                          settings.school.name
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#27856F] hover:underline"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Relancer WhatsApp</span>
                      </a>
                    )}
                </div>

                <div className="grid grid-cols-3 gap-3 text-center rounded-lg border border-slate-200 p-3 bg-[#F5F4F0]/70">
                  <div>
                    <div className="text-[11px] text-slate-500">Facturé</div>
                    <div className="text-sm font-bold font-mono tabular-nums text-[#172B46]">
                      {formatMoney(detailBalance.billed)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Payé</div>
                    <div className="text-sm font-bold font-mono tabular-nums text-[#27856F]">
                      {formatMoney(detailBalance.paid)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Reste dû</div>
                    <div
                      className={`text-sm font-bold font-mono tabular-nums ${
                        detailBalance.remaining > 0 ? 'text-[#DC2626]' : 'text-[#27856F]'
                      }`}
                    >
                      {formatMoney(detailBalance.remaining)}
                    </div>
                  </div>
                </div>

                {detailBalance.creditAvailable > 0 && (
                  <p className="text-xs text-[#27856F] font-medium">
                    Avoir disponible : {formatMoney(detailBalance.creditAvailable)}
                  </p>
                )}
                {detailStudent.paymentPromiseDate && (
                  <p className="text-xs text-[#D97706] font-medium">
                    Promesse de paiement : {formatDate(detailStudent.paymentPromiseDate)}
                    {detailStudent.paymentPromiseNote ? ` — ${detailStudent.paymentPromiseNote}` : ''}
                  </p>
                )}

                <div className="space-y-2">
                  <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Échéances ({detailFinancialItems.charges.length})
                  </h5>
                  {detailFinancialItems.charges.length === 0 ? (
                    <p className="text-xs text-slate-400">Aucune échéance générée.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {detailFinancialItems.charges.map(({ charge, balance, paid }) => (
                        <div key={charge.id} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-semibold text-[#172B46]">{charge.label}</div>
                            <div className="text-slate-500">
                              Échéance {formatDate(charge.dueDate)} · Payé {formatMoney(paid)} / {formatMoney(charge.amount)}
                            </div>
                          </div>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              balance === 0 ? 'text-[#27856F]' : 'text-[#DC2626]'
                            }`}
                          >
                            {balance === 0 ? 'Soldée' : formatMoney(balance)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Paiements &amp; reçus ({detailFinancialItems.payments.length})
                  </h5>
                  {detailFinancialItems.payments.length === 0 ? (
                    <p className="text-xs text-slate-400">Aucun encaissement enregistré.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {detailFinancialItems.payments.map((pay) => {
                        const isDup = Number(pay.receiptPrintCount || 0) >= 1;
                        return (
                          <div key={pay.id} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-[#172B46] font-mono tabular-nums">
                                {formatMoney(pay.amount)} · {pay.method}
                              </div>
                              <div className="text-slate-500 truncate">
                                {formatDate(pay.date)} · DIG-{pay.id.slice(0, 8)}
                                {pay.paperReceipt ? ` · Cahier ${pay.paperReceipt}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handlePrintStudentReceipt(pay, detailStudent)}
                              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-[#172B46] hover:bg-slate-50 inline-flex items-center gap-1 shrink-0"
                            >
                              <Printer className="w-3 h-3" />
                              <span>{isDup ? 'Duplicata' : 'Reçu'}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {detailFinancialItems.refunds.length > 0 && (
                  <div className="space-y-2">
                    <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Remboursements ({detailFinancialItems.refunds.length})
                    </h5>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {detailFinancialItems.refunds.map((ref) => (
                        <div key={ref.id} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-semibold text-[#DC2626] font-mono">
                              -{formatMoney(ref.amount)} · {ref.method}
                            </div>
                            <div className="text-slate-500">
                              {formatDate(ref.date)} · {ref.reason}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Présences */}
            {detailTab === 'attendance' && (
              <div className="space-y-4">
                <h4 className="text-sm font-semibold text-[#172B46]">Assiduité enregistrée</h4>
                <div className="text-xs text-slate-600 flex flex-wrap gap-3 tabular-nums rounded-lg border border-slate-200 p-3 bg-[#F5F4F0]/60">
                  <span>Séances : <strong>{detailAttendance.total}</strong></span>
                  <span className="text-[#27856F]">✓ Présent : <strong>{detailAttendance.present}</strong></span>
                  <span className="text-[#D97706]">◷ Retard : <strong>{detailAttendance.late}</strong></span>
                  <span className="text-[#DC2626]">✕ Absence : <strong>{detailAttendance.absent}</strong></span>
                </div>

                {detailAttendance.rows.length === 0 ? (
                  <p className="text-xs text-slate-400">Aucune séance pointée pour cet élève.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {detailAttendance.rows.map((row, idx) => {
                      const meta = ATTENDANCE_STATUS_META[row.status];
                      return (
                        <div key={`${row.date}-${row.group}-${idx}`} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-semibold text-[#172B46] font-mono tabular-nums">
                              {formatDate(row.date)} · {row.group}
                            </div>
                            {row.reason && <div className="text-slate-500 mt-0.5">{row.reason}</div>}
                          </div>
                          <span
                            className={`font-semibold ${
                              meta.tone === 'success'
                                ? 'text-[#27856F]'
                                : meta.tone === 'warning'
                                  ? 'text-[#D97706]'
                                  : meta.tone === 'danger'
                                    ? 'text-[#DC2626]'
                                    : 'text-[#29445F]'
                            }`}
                          >
                            {meta.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Departure Archive Modal (<dialog>) */}
      <dialog
        ref={departureDialogRef}
        onCancel={(e) => {
          e.preventDefault();
          setDepartureTarget(null);
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
      >
        <form onSubmit={handleConfirmDeparture} className="p-5 space-y-4">
          <h3 className="text-base font-bold text-[#172B46]">
            Enregistrer le départ de {departureTarget?.name}
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            L’élève passera en statut archivé. Toutes les échéances antérieures, reçus et présences restent conservés sans prorata, mais aucune nouvelle mensualité ne sera générée après la date de départ.
          </p>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700">Date effective de départ</span>
            <input
              type="date"
              required
              value={departureDate}
              onChange={(e) => setDepartureDate(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700">Motif du départ</span>
            <input
              type="text"
              value={departureReason}
              onChange={(e) => setDepartureReason(e.target.value)}
              placeholder="Ex. Déménagement, changement d’horaire, fin de suivi…"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDepartureTarget(null)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-red-700 text-xs font-semibold text-white"
            >
              Confirmer le départ
            </button>
          </div>
        </form>
      </dialog>

      {/* Create / Edit Slide-Over Form Drawer */}
      {drawerMode !== 'closed' && (
        <div
          className="fixed inset-0 z-50 bg-[#172B46]/50 backdrop-blur-xs flex justify-end"
          onClick={() => setDrawerMode('closed')}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-drawer-title"
            className="w-full max-w-md bg-white h-full overflow-y-auto p-6 border-l border-slate-200 sm:rounded-l-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-5">
              <div>
                <h3 id="student-drawer-title" className="text-lg font-bold text-[#172B46]">
                  {drawerMode === 'edit' ? 'Modifier la fiche élève' : 'Nouvelle inscription élève'}
                </h3>
                {editingStudent && (
                  <div className="text-xs font-mono text-slate-500 mt-0.5">
                    {getStudentMatricule(editingStudent)}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDrawerMode('closed')}
                aria-label="Fermer le formulaire élève"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Nom complet de l’élève</span>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ex. Kouadio Aya"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-[#F28A45] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Niveau</span>
                  <select
                    value={formLevel}
                    onChange={(e) => setFormLevel(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    {(settings.levels.length ? settings.levels.map((l) => l.name) : [...LEVELS]).map(
                      (lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      )
                    )}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Groupe</span>
                  <select
                    value={formGroup}
                    onChange={(e) => setFormGroup(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    {settings.groups.map((g) => (
                      <option key={g.id} value={g.name}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {formCompat?.warningMessage && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs text-amber-900">
                  <div className="flex items-start gap-2 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706]" />
                    <span>{formCompat.warningMessage}</span>
                  </div>
                  {needsOverrideReason && (
                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-amber-950">
                        Motif de dérogation (obligatoire pour enregistrer cette affectation)
                      </span>
                      <input
                        type="text"
                        required
                        value={formOverrideReason}
                        onChange={(e) => setFormOverrideReason(e.target.value)}
                        placeholder="Ex. Accord direction / contrainte horaire parents"
                        className="w-full min-h-[40px] rounded-xl border border-amber-300 bg-white px-2.5 text-xs text-[#172B46]"
                      />
                    </label>
                  )}
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Parent / Tuteur légal</span>
                <input
                  type="text"
                  value={formParent}
                  onChange={(e) => setFormParent(e.target.value)}
                  placeholder="Ex. M. Kouadio Marc"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-[#F28A45] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Téléphone (WhatsApp CI)</span>
                  <input
                    type="tel"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="Ex. 07 01 02 03 04"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono focus:border-[#F28A45] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Quartier / Secteur</span>
                  <input
                    type="text"
                    value={formNeighborhood}
                    onChange={(e) => setFormNeighborhood(e.target.value)}
                    placeholder="Ex. Siporex, Maroc…"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-[#F28A45] focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Date d’entrée</span>
                <input
                  type="date"
                  value={formStartDate}
                  disabled={drawerMode === 'edit'}
                  onChange={(e) => setFormStartDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums disabled:bg-slate-100"
                />
              </label>

              {/* Discount */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3 bg-[#F5F4F0]/70">
                <div className="text-xs font-semibold text-[#172B46]">
                  Réduction / Bourse / Fratrie
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={formDiscountType}
                    onChange={(e) => setFormDiscountType(e.target.value as DiscountType)}
                    className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
                  >
                    <option value="none">Aucune remise</option>
                    <option value="percent">Pourcentage (%)</option>
                    <option value="fixed">Montant fixe (FCFA)</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    max={formDiscountType === 'percent' ? 100 : undefined}
                    disabled={formDiscountType === 'none'}
                    value={formDiscountValue}
                    onChange={(e) => setFormDiscountValue(e.target.value)}
                    className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-mono tabular-nums disabled:bg-slate-100"
                  />
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  Tarif mensuel effectif :{' '}
                  <strong className="text-[#172B46]">{formatMoney(discountPreview.effectiveFee)}</strong>{' '}
                  (officiel : {formatMoney(officialFeePreview)})
                </div>
              </div>

              {drawerMode === 'create' && (
                <label className="flex items-center gap-2.5 text-xs text-slate-700 pt-1">
                  <input
                    type="checkbox"
                    checked={formExempted}
                    onChange={(e) => setFormExempted(e.target.checked)}
                    className="w-4 h-4 accent-[#F28A45]"
                  />
                  <span>Exonéré des frais d’inscription ({formatMoney(settings.finance.registrationFee)})</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-4 pb-safe border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setDrawerMode('closed')}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-sm font-semibold text-white disabled:opacity-60"
                >
                  {saving ? 'Enregistrement…' : drawerMode === 'edit' ? 'Mettre à jour' : 'Inscrire'}
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}
