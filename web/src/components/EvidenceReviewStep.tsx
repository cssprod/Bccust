import { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  CheckCircle2,
  ListOrdered,
  ArrowLeft,
  ArrowRight,
  Search,
  Save,
} from 'lucide-react';
import type {
  AnalysisEngine,
  CaseRecord,
  InfractionInput,
  InfractionRecord,
  Severity,
} from '../types';
import { BC_FLA_CATEGORIES, inferFlaSection } from '../lib/prompts';
import { indexToExhibitLabel } from '../lib/analyzer';

interface EvidenceReviewStepProps {
  activeCase: CaseRecord;
  infractions: InfractionRecord[];
  lastEngine: AnalysisEngine | null;
  saving: boolean;
  onCreateInfraction: (input: InfractionInput) => Promise<void>;
  onUpdateInfraction: (id: string, patch: Partial<InfractionInput>) => Promise<void>;
  onDeleteInfraction: (id: string) => Promise<void>;
  onResequenceLabels: () => Promise<void>;
  onBack: () => void;
  onContinue: () => void;
}

const SEVERITIES: Severity[] = ['low', 'medium', 'high', 'critical'];

export function EvidenceReviewStep({
  activeCase,
  infractions,
  lastEngine,
  saving,
  onCreateInfraction,
  onUpdateInfraction,
  onDeleteInfraction,
  onResequenceLabels,
  onBack,
  onContinue,
}: EvidenceReviewStepProps) {
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [verifiedFilter, setVerifiedFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<InfractionInput>>({});
  const [addingNew, setAddingNew] = useState(false);

  const [newForm, setNewForm] = useState<Omit<InfractionInput, 'case_id'>>({
    occurred_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
    category: BC_FLA_CATEGORIES[0].category,
    fla_section: BC_FLA_CATEGORIES[0].flaSection,
    severity: 'medium',
    verbatim_quote: '',
    objective_summary: '',
    exhibit_label: indexToExhibitLabel(infractions.length),
    verified: false,
    notes: '',
  });

  const sections = useMemo(
    () => Array.from(new Set(infractions.map((i) => i.fla_section).filter(Boolean))).sort(),
    [infractions],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return infractions.filter((inf) => {
      if (severityFilter !== 'all' && inf.severity !== severityFilter) return false;
      if (sectionFilter !== 'all' && inf.fla_section !== sectionFilter) return false;
      if (verifiedFilter === 'verified' && !inf.verified) return false;
      if (verifiedFilter === 'unverified' && inf.verified) return false;
      if (q) {
        const hay = `${inf.exhibit_label} ${inf.occurred_at} ${inf.category} ${inf.fla_section} ${inf.verbatim_quote} ${inf.objective_summary} ${inf.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [infractions, search, severityFilter, sectionFilter, verifiedFilter]);

  const verifiedCount = infractions.filter((i) => i.verified).length;
  const highOrCritical = infractions.filter(
    (i) => i.severity === 'high' || i.severity === 'critical',
  ).length;
  const selfAuditCount = infractions.filter((i) =>
    i.category.toLowerCase().includes('self-audit'),
  ).length;

  const beginEdit = (inf: InfractionRecord) => {
    setEditingId(inf.id);
    setDraft({
      exhibit_label: inf.exhibit_label,
      occurred_at: inf.occurred_at,
      category: inf.category,
      fla_section: inf.fla_section,
      severity: inf.severity,
      verbatim_quote: inf.verbatim_quote,
      objective_summary: inf.objective_summary,
      verified: inf.verified,
      notes: inf.notes,
    });
  };

  const commitEdit = async (id: string) => {
    await onUpdateInfraction(id, draft);
    setEditingId(null);
    setDraft({});
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.verbatim_quote.trim()) return;
    await onCreateInfraction({
      ...newForm,
      case_id: activeCase.id,
      exhibit_label: newForm.exhibit_label.trim() || indexToExhibitLabel(infractions.length),
    });
    setAddingNew(false);
    setNewForm({
      occurred_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
      category: BC_FLA_CATEGORIES[0].category,
      fla_section: BC_FLA_CATEGORIES[0].flaSection,
      severity: 'medium',
      verbatim_quote: '',
      objective_summary: '',
      exhibit_label: indexToExhibitLabel(infractions.length + 1),
      verified: false,
      notes: '',
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      {/* Summary KPIs */}
      <div className="grid-4">
        <div className="metric-card">
          <div className="metric-label">Total Exhibits</div>
          <div className="metric-value">{infractions.length}</div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Verified w/ Screenshot</div>
          <div className="metric-value" style={{ color: 'var(--emerald-700)' }}>
            {verifiedCount} / {infractions.length}
          </div>
        </div>
        <div className="metric-card">
          <div className="metric-label">High / Critical</div>
          <div className="metric-value" style={{ color: 'var(--red-700)' }}>
            {highOrCritical}
          </div>
        </div>
        <div className="metric-card">
          <div className="metric-label">Self-Audit Items</div>
          <div className="metric-value" style={{ color: 'var(--gold-600)' }}>
            {selfAuditCount}
          </div>
        </div>
      </div>

      {/* Review Card */}
      <section className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">Step 4 — Review &amp; Verify Evidence Table</h1>
            <p className="card-subtitle">
              Verify each verbatim quote against original unedited device screenshots, refine neutral court summaries, and assign exhibit labels.
            </p>
          </div>
          <div className="btn-row">
            {lastEngine && (
              <span className={`badge ${lastEngine === 'heuristic' ? 'badge-gold' : 'badge-blue'}`}>
                {lastEngine === 'heuristic'
                  ? 'Source: Rule-Based Pre-Scan'
                  : lastEngine === 'hanzo-ai'
                    ? 'Source: Hanzo AI (enso-auto)'
                    : 'Source: Local Ollama'}
              </span>
            )}
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              disabled={saving || infractions.length === 0}
              onClick={() => void onResequenceLabels()}
              title="Sort chronologically and relabel Exhibit A, Exhibit B, ..."
            >
              <ListOrdered size={14} />
              Re-sequence A–Z
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                setNewForm((f) => ({ ...f, exhibit_label: indexToExhibitLabel(infractions.length) }));
                setAddingNew((v) => !v);
              }}
            >
              <Plus size={14} />
              Add Manual Exhibit
            </button>
          </div>
        </div>

        {/* Manual entry drawer */}
        {addingNew && (
          <form
            onSubmit={(e) => void handleAddManual(e)}
            style={{
              background: 'var(--slate-50)',
              border: '1px solid var(--slate-300)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem',
              marginBottom: '1rem',
            }}
          >
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem' }}>Add Manual Evidence Exhibit</h3>
            <div className="grid-4">
              <div className="field">
                <label>Exhibit Label</label>
                <input
                  className="input"
                  value={newForm.exhibit_label}
                  onChange={(e) => setNewForm({ ...newForm, exhibit_label: e.target.value })}
                  placeholder="Exhibit A"
                />
              </div>
              <div className="field">
                <label>Date &amp; Time</label>
                <input
                  className="input"
                  value={newForm.occurred_at}
                  onChange={(e) => setNewForm({ ...newForm, occurred_at: e.target.value })}
                />
              </div>
              <div className="field">
                <label>BC FLA Category</label>
                <select
                  className="select"
                  value={newForm.category}
                  onChange={(e) =>
                    setNewForm({
                      ...newForm,
                      category: e.target.value,
                      fla_section: inferFlaSection(e.target.value),
                    })
                  }
                >
                  {BC_FLA_CATEGORIES.map((c) => (
                    <option key={c.category} value={c.category}>
                      {c.category}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Severity</label>
                <select
                  className="select"
                  value={newForm.severity}
                  onChange={(e) => setNewForm({ ...newForm, severity: e.target.value as Severity })}
                >
                  {SEVERITIES.map((s) => (
                    <option key={s} value={s}>
                      {s.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Verbatim Quote *</label>
                <textarea
                  className="textarea textarea-mono"
                  rows={3}
                  required
                  value={newForm.verbatim_quote}
                  onChange={(e) => setNewForm({ ...newForm, verbatim_quote: e.target.value })}
                  placeholder="Exact word-for-word quote from message…"
                />
              </div>
              <div className="field">
                <label>Objective Court Summary</label>
                <textarea
                  className="textarea"
                  rows={3}
                  value={newForm.objective_summary}
                  onChange={(e) => setNewForm({ ...newForm, objective_summary: e.target.value })}
                  placeholder="Neutral third-person affidavit wording…"
                />
              </div>
            </div>

            <div className="field">
              <label>Notes / Screenshot File Reference</label>
              <input
                className="input"
                value={newForm.notes}
                onChange={(e) => setNewForm({ ...newForm, notes: e.target.value })}
                placeholder="e.g., IMG_4821.PNG — unedited iPhone screenshot archived"
              />
            </div>

            <div className="btn-row">
              <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                <Save size={14} />
                Save Exhibit
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAddingNew(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Filter toolbar */}
        <div
          style={{
            display: 'flex',
            gap: '0.65rem',
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: '0.9rem',
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }}
            />
            <input
              className="input"
              style={{ paddingLeft: 30 }}
              placeholder="Search quotes, summaries, exhibit labels…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by severity"
            className="select"
            style={{ width: 'auto' }}
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            aria-label="Filter by FLA section"
            className="select"
            style={{ width: 'auto' }}
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
          >
            <option value="all">All FLA Sections</option>
            {sections.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by verification status"
            className="select"
            style={{ width: 'auto' }}
            value={verifiedFilter}
            onChange={(e) => setVerifiedFilter(e.target.value as 'all' | 'verified' | 'unverified')}
          >
            <option value="all">All Statuses</option>
            <option value="verified">Verified Only</option>
            <option value="unverified">Unverified Only</option>
          </select>
        </div>

        {/* Table */}
        {filtered.length === 0 ? (
          <div
            style={{
              padding: '2.5rem 1rem',
              textAlign: 'center',
              color: 'var(--slate-500)',
              background: 'var(--slate-50)',
              borderRadius: 'var(--radius-md)',
              border: '1px dashed var(--slate-300)',
            }}
          >
            {infractions.length === 0
              ? 'No exhibits yet. Run Step 3 (BC FLA Analysis) or click "Add Manual Exhibit".'
              : 'No exhibits match the current filter criteria.'}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Exhibit</th>
                  <th>Date &amp; Time</th>
                  <th>BC FLA Section &amp; Category</th>
                  <th>Severity</th>
                  <th>Verbatim Quote</th>
                  <th>Objective Court Summary &amp; Notes</th>
                  <th>Verified</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((inf) => {
                  const isEditing = editingId === inf.id;
                  return (
                    <tr key={inf.id}>
                      <td style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>
                        {isEditing ? (
                          <input
                            className="input"
                            style={{ width: 96 }}
                            value={draft.exhibit_label ?? ''}
                            onChange={(e) => setDraft({ ...draft, exhibit_label: e.target.value })}
                          />
                        ) : (
                          inf.exhibit_label
                        )}
                      </td>

                      <td style={{ whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}>
                        {isEditing ? (
                          <input
                            className="input"
                            style={{ width: 150 }}
                            value={draft.occurred_at ?? ''}
                            onChange={(e) => setDraft({ ...draft, occurred_at: e.target.value })}
                          />
                        ) : (
                          inf.occurred_at
                        )}
                      </td>

                      <td style={{ minWidth: 180 }}>
                        {isEditing ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <select
                              className="select"
                              value={draft.category ?? ''}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  category: e.target.value,
                                  fla_section: inferFlaSection(e.target.value),
                                })
                              }
                            >
                              {BC_FLA_CATEGORIES.map((c) => (
                                <option key={c.category} value={c.category}>
                                  {c.category}
                                </option>
                              ))}
                            </select>
                            <input
                              className="input"
                              value={draft.fla_section ?? ''}
                              onChange={(e) => setDraft({ ...draft, fla_section: e.target.value })}
                              placeholder="FLA s. 61"
                            />
                          </div>
                        ) : (
                          <div>
                            <span className="badge badge-slate">{inf.fla_section}</span>
                            <div style={{ fontSize: '0.78rem', color: 'var(--slate-600)', marginTop: 4 }}>
                              {inf.category}
                            </div>
                          </div>
                        )}
                      </td>

                      <td>
                        {isEditing ? (
                          <select
                            className="select"
                            value={draft.severity ?? 'medium'}
                            onChange={(e) =>
                              setDraft({ ...draft, severity: e.target.value as Severity })
                            }
                          >
                            {SEVERITIES.map((s) => (
                              <option key={s} value={s}>
                                {s.toUpperCase()}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={`badge sev-${inf.severity}`}>
                            {inf.severity.toUpperCase()}
                          </span>
                        )}
                      </td>

                      <td style={{ minWidth: 220 }}>
                        {isEditing ? (
                          <textarea
                            className="textarea textarea-mono"
                            rows={4}
                            value={draft.verbatim_quote ?? ''}
                            onChange={(e) => setDraft({ ...draft, verbatim_quote: e.target.value })}
                          />
                        ) : (
                          <div className="quote-box">“{inf.verbatim_quote}”</div>
                        )}
                      </td>

                      <td style={{ minWidth: 240 }}>
                        {isEditing ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <textarea
                              className="textarea"
                              rows={3}
                              value={draft.objective_summary ?? ''}
                              onChange={(e) =>
                                setDraft({ ...draft, objective_summary: e.target.value })
                              }
                            />
                            <input
                              className="input"
                              placeholder="Notes / screenshot ref"
                              value={draft.notes ?? ''}
                              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                            />
                          </div>
                        ) : (
                          <div>
                            <div>{inf.objective_summary}</div>
                            {inf.notes && (
                              <div style={{ fontSize: '0.74rem', color: 'var(--slate-500)', marginTop: 4 }}>
                                Note: {inf.notes}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td style={{ textAlign: 'center' }}>
                        <label
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                          title="Mark verified against original unedited screenshot"
                        >
                          <input
                            type="checkbox"
                            checked={isEditing ? Boolean(draft.verified) : inf.verified}
                            onChange={(e) => {
                              if (isEditing) {
                                setDraft({ ...draft, verified: e.target.checked });
                              } else {
                                void onUpdateInfraction(inf.id, { verified: e.target.checked });
                              }
                            }}
                          />
                          {inf.verified && !isEditing && (
                            <CheckCircle2 size={14} color="var(--emerald-700)" />
                          )}
                        </label>
                      </td>

                      <td style={{ whiteSpace: 'nowrap' }}>
                        {isEditing ? (
                          <div className="btn-row">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={saving}
                              onClick={() => void commitEdit(inf.id)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => setEditingId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="btn-row">
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => beginEdit(inf)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              title="Delete exhibit"
                              aria-label={`Delete ${inf.exhibit_label}`}
                              onClick={() => {
                                if (window.confirm(`Remove ${inf.exhibit_label} from the evidence log?`)) {
                                  void onDeleteInfraction(inf.id);
                                }
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="btn-row" style={{ justifyContent: 'space-between', marginTop: '1rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            <ArrowLeft size={14} />
            Back to Analysis
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={infractions.length === 0}
            onClick={onContinue}
          >
            Continue to Court Exhibit Export
            <ArrowRight size={15} />
          </button>
        </div>
      </section>
    </div>
  );
}
