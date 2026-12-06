import React, { useEffect, useMemo, useState } from 'react';
import {
  Edit2,
  MessageCircle,
  MessageSquarePlus,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { formatDate, todayDate } from '../core/abidjan-time.ts';
import {
  addProspectFollowUp,
  getWhatsAppPhone,
  saveProspect,
  softDeleteOperation,
} from '../core/finance-engine.ts';
import {
  addStudent,
  checkGroupAssignmentCompatibility,
  findDuplicateStudent,
} from '../core/students-store.ts';
import type { Prospect } from '../core/types.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

const PROSPECT_STATUSES = [
  'Nouveau',
  'À contacter',
  'En discussion',
  'Inscription envisagée',
  'Converti',
  'Abandonné',
] as const;

const PROSPECT_SOURCES = [
  'Passage sur place',
  'WhatsApp / Téléphone',
  'Recommandation parent',
  'Réseaux sociaux',
  'Autre',
] as const;

function isConvertedStatus(status: string): boolean {
  return status === 'Converti' || status === 'Inscrit';
}

export function ProspectsView() {
  const {
    students,
    ledger,
    settings,
    cloud,
    viewFilterText,
    setViewFilterText,
    canWriteDomain,
    syncDomain,
    confirmDialog,
    setView,
    notify,
  } = useWorkspace();

  const canEdit = canWriteDomain('operations');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Prospect | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [level, setLevel] = useState('CP1');
  const [group, setGroup] = useState(settings.groups[0]?.name || 'G1');
  const [status, setStatus] = useState<string>('Nouveau');
  const [contactDate, setContactDate] = useState(todayDate());
  const [source, setSource] = useState<string>('WhatsApp / Téléphone');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Follow-up note draft per prospect card
  const [followUpTargetId, setFollowUpTargetId] = useState<string | null>(null);
  const [followUpText, setFollowUpText] = useState('');

  useEffect(() => {
    if (viewFilterText) {
      setSearch(viewFilterText);
      setViewFilterText('');
    }
  }, [viewFilterText, setViewFilterText]);

  const openCreate = React.useCallback(() => {
    setEditing(null);
    setName('');
    setPhone('');
    setLevel(settings.levels[0]?.name || 'CP1');
    setGroup(settings.groups[0]?.name || 'G1');
    setStatus('Nouveau');
    setContactDate(todayDate());
    setSource('WhatsApp / Téléphone');
    setNotes('');
    setDrawerOpen(true);
  }, [settings.levels, settings.groups]);

  const openEdit = (p: Prospect) => {
    setEditing(p);
    setName(p.name);
    setPhone(p.phone || '');
    setLevel(p.level || settings.levels[0]?.name || 'CP1');
    setGroup(p.group || settings.groups[0]?.name || 'G1');
    setStatus(p.status || 'Nouveau');
    setContactDate(p.contactDate || p.createdAt?.slice(0, 10) || todayDate());
    setSource(p.source || 'WhatsApp / Téléphone');
    setNotes(p.notes || '');
    setDrawerOpen(true);
  };

  useEffect(() => {
    window.addEventListener('cap-savoir:new-prospect', openCreate);
    return () => window.removeEventListener('cap-savoir:new-prospect', openCreate);
  }, [openCreate]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const pipelineStats = useMemo(() => {
    const total = ledger.prospects.length;
    const converted = ledger.prospects.filter((p) => isConvertedStatus(p.status)).length;
    const abandoned = ledger.prospects.filter((p) => p.status === 'Abandonné' || p.status === 'Perdu').length;
    const active = Math.max(0, total - converted - abandoned);
    const rate = total > 0 ? Math.round((converted / total) * 100) : 0;
    return { total, active, converted, rate };
  }, [ledger.prospects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledger.prospects
      .filter((p) => {
        if (statusFilter !== 'all') {
          if (statusFilter === 'Converti') {
            if (!isConvertedStatus(p.status)) return false;
          } else if (statusFilter === 'Abandonné') {
            if (p.status !== 'Abandonné' && p.status !== 'Perdu') return false;
          } else if (p.status !== statusFilter) {
            return false;
          }
        }
        if (q) {
          const hay = [p.name, p.phone, p.level, p.group, p.status, p.source || '', p.notes || '']
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [ledger.prospects, statusFilter, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveProspect(
        {
          id: editing?.id,
          name,
          phone,
          level,
          group,
          status,
          contactDate,
          source,
          notes,
        },
        cloud.userEmail || undefined,
        () => syncDomain('operations')
      );
      notify(editing ? 'Prospect mis à jour.' : 'Prospect enregistré.', 'success');
      setDrawerOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur prospect.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFollowUp = async (e: React.FormEvent, prospectId: string) => {
    e.preventDefault();
    if (!followUpText.trim()) return;
    try {
      await addProspectFollowUp(
        prospectId,
        followUpText,
        cloud.userEmail || undefined,
        () => syncDomain('operations')
      );
      setFollowUpText('');
      setFollowUpTargetId(null);
      notify('Compte rendu d’échange ajouté.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ajout impossible.', 'error');
    }
  };

  const handleConvert = async (p: Prospect) => {
    if (isConvertedStatus(p.status) && p.convertedStudentId) {
      setView('students', { studentId: p.convertedStudentId });
      return;
    }

    const dup = findDuplicateStudent({ name: p.name, phone: p.phone });
    if (dup) {
      const proceed = await confirmDialog({
        title: 'Doublon détecté dans les élèves',
        message: `Un élève nommé « ${dup.name} » existe déjà. Voulez-vous tout de même convertir ce prospect en nouvel élève ?`,
        confirmLabel: 'Convertir quand même',
      });
      if (!proceed) return;
    } else {
      const ok = await confirmDialog({
        title: 'Convertir en élève actif',
        message: `Inscrire ${p.name} (${p.level} · ${p.group}) dans le registre des élèves actifs ?`,
        confirmLabel: 'Inscrire l’élève',
      });
      if (!ok) return;
    }

    const targetLevel = p.level || 'CP1';
    const targetGroup = p.group || 'G1';
    const compat = checkGroupAssignmentCompatibility(targetGroup, targetLevel, students);

    try {
      const created = await addStudent(
        {
          name: p.name,
          level: targetLevel,
          parent: '',
          phone: p.phone || '',
          group: targetGroup,
          startDate: todayDate(),
          registrationExempted: false,
          originProspectId: p.id,
          ...(compat.warningMessage ? { overrideReason: `Conversion prospect (${p.source || 'admission'})` } : {}),
        },
        cloud.userEmail || undefined,
        () => syncDomain('students')
      );
      await saveProspect(
        { ...p, status: 'Converti', convertedStudentId: created.id },
        cloud.userEmail || undefined,
        () => syncDomain('operations')
      );
      notify(`${created.name} (${created.matricule}) converti(e) et inscrit(e).`, 'success');
      setView('students', { studentId: created.id });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Conversion impossible.', 'error');
    }
  };

  const handleDelete = async (p: Prospect) => {
    const ok = await confirmDialog({
      title: 'Supprimer ce prospect',
      message: `Supprimer la fiche contact de ${p.name} ?`,
      confirmLabel: 'Supprimer',
      tone: 'danger',
    });
    if (!ok) return;
    await softDeleteOperation('prospects', p.id, () => syncDomain('operations'));
    notify('Prospect supprimé.', 'info');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#172B46]">Prospects &amp; Admissions</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pipeline complet, journal d’échanges et conversion traçable vers les effectifs
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F28A45] hover:bg-[#e17934] text-xs font-semibold text-white inline-flex items-center gap-1.5 self-start sm:self-auto shadow-2xs"
          >
            <Plus className="w-4 h-4" />
            <span>Ajouter un prospect</span>
          </button>
        )}
      </div>

      {ledger.prospects.length > 0 && (
        <section className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
            <div className="text-[11px] text-slate-500">Total contacts</div>
            <div className="mt-0.5 text-lg font-extrabold font-mono tabular-nums text-[#172B46]">
              {pipelineStats.total}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
            <div className="text-[11px] text-slate-500">En suivi actif</div>
            <div className="mt-0.5 text-lg font-extrabold font-mono tabular-nums text-[#F28A45]">
              {pipelineStats.active}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
            <div className="text-[11px] text-slate-500">Convertis</div>
            <div className="mt-0.5 text-lg font-extrabold font-mono tabular-nums text-[#27856F]">
              {pipelineStats.converted}{' '}
              <span className="text-xs font-semibold text-slate-500">({pipelineStats.rate}%)</span>
            </div>
          </div>
        </section>
      )}

      <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 flex flex-col lg:flex-row lg:items-center gap-3 shadow-2xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un nom, téléphone, source, note…"
            className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 bg-[#F5F4F0] text-sm focus:bg-white focus:border-[#F28A45] focus:outline-none"
          />
        </div>
        <div className="flex overflow-x-auto no-scrollbar gap-1 bg-[#F5F4F0] p-1 rounded-xl border border-slate-200/80">
          {['all', ...PROSPECT_STATUSES].map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={statusFilter === st}
              onClick={() => setStatusFilter(st)}
              className={`min-h-[40px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                statusFilter === st ? 'bg-[#F28A45] text-white shadow-2xs' : 'text-slate-600 hover:text-[#172B46]'
              }`}
            >
              {st === 'all' ? `Tous (${ledger.prospects.length})` : st}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-2xs">
        {filtered.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-slate-500">
              {ledger.prospects.length === 0
                ? 'Aucun prospect enregistré pour le moment.'
                : 'Aucun prospect ne correspond à ce filtre.'}
            </p>
            {ledger.prospects.length === 0 && canEdit ? (
              <button
                type="button"
                onClick={openCreate}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F28A45] text-xs font-semibold text-white"
              >
                Ajouter un prospect
              </button>
            ) : ledger.prospects.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-[#F5F4F0] text-xs font-semibold text-[#172B46]"
              >
                Afficher tous les prospects
              </button>
            ) : null}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((p) => {
              const waPhone = getWhatsAppPhone(p.phone);
              const converted = isConvertedStatus(p.status);
              const followUps = Array.isArray(p.followUps) ? p.followUps : [];
              const initials = p.name
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((s) => s[0]?.toUpperCase() || '')
                .join('');
              return (
                <div key={p.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span
                        className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center text-xs font-bold ${
                          converted ? 'bg-emerald-50 text-[#27856F]' : 'bg-[#E9E5F2] text-[#172B46]'
                        }`}
                      >
                        {initials || 'PR'}
                      </span>
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#172B46]">{p.name}</span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              converted
                                ? 'bg-emerald-50 text-[#27856F]'
                                : p.status === 'Abandonné' || p.status === 'Perdu'
                                  ? 'bg-slate-100 text-slate-500'
                                  : 'bg-[#E9E5F2] text-[#172B46]'
                            }`}
                          >
                            {p.status}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {p.level} · {p.group}
                          {p.phone ? ` · ${p.phone}` : ''}
                          {p.source ? ` · ${p.source}` : ''}
                          {p.contactDate ? ` · 1er contact ${formatDate(p.contactDate)}` : ''}
                          {` · maj ${formatDate(p.updatedAt)}`}
                        </div>
                        {p.notes && (
                          <div className="text-xs text-slate-600 pt-0.5">{p.notes}</div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {waPhone && (
                        <a
                          href={`https://wa.me/${waPhone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#27856F] text-xs font-semibold text-white inline-flex items-center gap-1"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setFollowUpTargetId(followUpTargetId === p.id ? null : p.id);
                              setFollowUpText('');
                            }}
                            className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] hover:bg-[#F5F4F0] inline-flex items-center gap-1"
                          >
                            <MessageSquarePlus className="w-3.5 h-3.5" />
                            <span>Relance ({followUps.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#172B46] hover:bg-[#F5F4F0] inline-flex items-center gap-1"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            <span>Modifier</span>
                          </button>
                          {!converted ? (
                            <button
                              type="button"
                              onClick={() => void handleConvert(p)}
                              className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#27856F] text-xs font-semibold text-white inline-flex items-center gap-1 hover:opacity-95"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Convertir en élève</span>
                            </button>
                          ) : p.convertedStudentId ? (
                            <button
                              type="button"
                              onClick={() => setView('students', { studentId: p.convertedStudentId })}
                              className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-semibold text-[#27856F]"
                            >
                              Voir la fiche élève
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void handleDelete(p)}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-[#DC2626] hover:bg-red-50"
                            aria-label="Supprimer le prospect"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {(followUps.length > 0 || followUpTargetId === p.id) && (
                    <div className="rounded-xl border border-slate-200/80 bg-[#F5F4F0]/60 p-3 space-y-2 text-xs">
                      {followUpTargetId === p.id && (
                        <form onSubmit={(e) => void handleAddFollowUp(e, p.id)} className="flex gap-2">
                          <input
                            type="text"
                            required
                            value={followUpText}
                            onChange={(e) => setFollowUpText(e.target.value)}
                            placeholder="Compte rendu d’appel ou de visite…"
                            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
                          />
                          <button
                            type="submit"
                            className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-[#172B46] text-xs font-semibold text-white"
                          >
                            Ajouter
                          </button>
                        </form>
                      )}
                      {followUps.map((f) => (
                        <div key={f.id} className="flex justify-between gap-3 text-slate-700">
                          <span>• {f.note}</span>
                          <span className="font-mono text-slate-400 shrink-0">
                            {formatDate(f.date)}{f.authorEmail ? ` · ${f.authorEmail}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#172B46]/50 backdrop-blur-xs flex justify-end"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="prospect-drawer-title"
            className="w-full max-w-md bg-white h-full p-6 border-l border-slate-200 overflow-y-auto sm:rounded-l-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
              <h3 id="prospect-drawer-title" className="text-lg font-bold text-[#172B46]">
                {editing ? 'Modifier le prospect' : 'Nouveau prospect'}
              </h3>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fermer le formulaire prospect"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-[#F5F4F0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Nom &amp; prénoms</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Téléphone</span>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Date 1er contact</span>
                  <input
                    type="date"
                    value={contactDate}
                    onChange={(e) => setContactDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Niveau</span>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    {settings.levels.map((l) => (
                      <option key={l.name} value={l.name}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Groupe visé</span>
                  <select
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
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

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Origine / Source</span>
                  <select
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    {PROSPECT_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">Statut</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    {PROSPECT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                    {!PROSPECT_STATUSES.includes(status as typeof PROSPECT_STATUSES[number]) && (
                      <option value={status}>{status}</option>
                    )}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Notes &amp; besoin pédagogique</span>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Matières demandées, disponibilités, remarques…"
                  className="w-full rounded-xl border border-slate-300 p-3 text-sm"
                />
              </label>

              <div className="flex justify-end gap-2 pt-4">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#F28A45] text-sm font-semibold text-white"
                >
                  {saving ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}
