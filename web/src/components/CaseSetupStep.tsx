import { useEffect, useState } from 'react';
import { Plus, Trash2, ShieldCheck, ArrowRight, Sparkles } from 'lucide-react';
import type { CaseInput, CaseRecord, CourtType } from '../types';
import { anonymizeText, buildRedactionRules } from '../lib/anonymizer';
import { SAMPLE_CASE } from '../data/sampleThread';

interface CaseSetupStepProps {
  cases: CaseRecord[];
  activeCase: CaseRecord | null;
  saving: boolean;
  onSelectCase: (caseId: string) => void;
  onSaveCase: (input: CaseInput, existingId?: string) => Promise<void>;
  onDeleteCase: (caseId: string) => Promise<void>;
  onLoadSampleCase: () => Promise<void>;
  onContinue: () => void;
}

const EMPTY_FORM: CaseInput = {
  case_name: '',
  court: 'BC Provincial Court',
  file_number: '',
  applicant_name: '',
  respondent_name: '',
  child_name: '',
  anonymize: true,
  notes: '',
};

export function CaseSetupStep({
  cases,
  activeCase,
  saving,
  onSelectCase,
  onSaveCase,
  onDeleteCase,
  onLoadSampleCase,
  onContinue,
}: CaseSetupStepProps) {
  const [creatingNew, setCreatingNew] = useState(!activeCase);
  const [form, setForm] = useState<CaseInput>(activeCase ? { ...activeCase } : EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (creatingNew) return;
    if (activeCase) {
      setForm({
        case_name: activeCase.case_name,
        court: activeCase.court || 'BC Provincial Court',
        file_number: activeCase.file_number || '',
        applicant_name: activeCase.applicant_name || '',
        respondent_name: activeCase.respondent_name || '',
        child_name: activeCase.child_name || '',
        anonymize: activeCase.anonymize ?? true,
        notes: activeCase.notes || '',
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [activeCase, creatingNew]);

  const rules = buildRedactionRules({
    applicantName: form.applicant_name,
    respondentName: form.respondent_name,
    childName: form.child_name,
  });

  const sampleSentence = `${form.applicant_name || 'Alex Chen'} reminded ${form.respondent_name || 'Jordan Taylor'} about ${form.child_name?.split(',')[0]?.trim() || 'Maya'}'s Friday pickup.`;
  const redactedPreview = form.anonymize ? anonymizeText(sampleSentence, rules) : sampleSentence;

  const handleSubmit = async (e: React.FormEvent, goNext: boolean) => {
    e.preventDefault();
    setError(null);
    if (!form.case_name.trim()) {
      setError('Please enter a case name (e.g., "Smith v. Smith — Parenting Log").');
      return;
    }
    await onSaveCase(
      { ...form, case_name: form.case_name.trim() },
      creatingNew ? undefined : activeCase?.id,
    );
    setCreatingNew(false);
    if (goNext) onContinue();
  };

  return (
    <div className="grid-sidebar">
      {/* Left sidebar: Saved cases */}
      <aside className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Cases ({cases.length})</h2>
            <p className="card-subtitle">Manage multiple BC family matters.</p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              setCreatingNew(true);
              setForm(EMPTY_FORM);
              setError(null);
            }}
          >
            <Plus size={14} />
            New
          </button>
        </div>

        {cases.length === 0 ? (
          <div style={{ padding: '0.5rem 0', fontSize: '0.85rem', color: 'var(--slate-600)' }}>
            <p style={{ marginTop: 0 }}>
              No cases yet. Create one on the right or load a realistic BC sample thread to try the full workflow immediately.
            </p>
            <button
              type="button"
              className="btn btn-accent"
              style={{ width: '100%' }}
              disabled={saving}
              onClick={onLoadSampleCase}
            >
              <Sparkles size={15} />
              Load Sample BC Custody Case
            </button>
          </div>
        ) : (
          <div>
            {cases.map((c) => {
              const selected = !creatingNew && activeCase?.id === c.id;
              return (
                <div
                  key={c.id}
                  className={`case-item ${selected ? 'selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setCreatingNew(false);
                    onSelectCase(c.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setCreatingNew(false);
                      onSelectCase(c.id);
                    }
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem', wordBreak: 'break-word' }}>
                        {c.case_name}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--slate-600)', marginTop: 2 }}>
                        {c.court}
                        {c.file_number ? ` · ${c.file_number}` : ''}
                      </div>
                      <div style={{ marginTop: 6, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <span className={`badge ${c.anonymize ? 'badge-emerald' : 'badge-gold'}`}>
                          {c.anonymize ? 'Anonymized' : 'Unredacted'}
                        </span>
                        {c._localOnly && <span className="badge badge-slate">Local only</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      title="Delete case"
                      aria-label={`Delete ${c.case_name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Delete case "${c.case_name}" and all its messages & exhibits?`)) {
                          void onDeleteCase(c.id);
                        }
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ width: '100%', marginTop: 8 }}
              disabled={saving}
              onClick={onLoadSampleCase}
            >
              <Sparkles size={14} />
              Create Sample Demo Case
            </button>
          </div>
        )}
      </aside>

      {/* Main form: Create or edit case */}
      <section className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">
              {creatingNew || !activeCase ? 'Step 1 — Create BC Family Law Case' : 'Step 1 — Case Setup & Privacy'}
            </h1>
            <p className="card-subtitle">
              Configure your court details and client-side PII anonymizer before importing text records.
            </p>
          </div>
          {!activeCase && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setForm(SAMPLE_CASE)}
            >
              Fill sample fields
            </button>
          )}
        </div>

        {error && (
          <div className="alert alert-error" style={{ marginBottom: '1rem' }}>
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e, true)}>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="case_name">Case Name *</label>
              <input
                id="case_name"
                className="input"
                required
                placeholder="e.g., Chen v. Taylor — Parenting Time Log"
                value={form.case_name}
                onChange={(e) => setForm({ ...form, case_name: e.target.value })}
              />
            </div>

            <div className="field">
              <label htmlFor="court">BC Court</label>
              <select
                id="court"
                className="select"
                value={form.court}
                onChange={(e) => setForm({ ...form, court: e.target.value as CourtType })}
              >
                <option value="BC Provincial Court">BC Provincial Court</option>
                <option value="BC Supreme Court">BC Supreme Court</option>
              </select>
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="file_number">Court File Number (optional)</label>
              <input
                id="file_number"
                className="input"
                placeholder="e.g., PC-FAM-2026-0142 or VLC-S-E-241092"
                value={form.file_number}
                onChange={(e) => setForm({ ...form, file_number: e.target.value })}
              />
            </div>

            <div className="field">
              <label htmlFor="notes">Parenting Schedule / Order Context</label>
              <input
                id="notes"
                className="input"
                placeholder="e.g., Consent order dated Jan 2025: alt. weekends Fri 5pm–Sun 6pm"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>

          {/* Privacy & PII Anonymizer Box */}
          <div
            style={{
              background: 'var(--slate-50)',
              border: '1px solid var(--slate-200)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem',
              margin: '0.5rem 0 1rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.92rem' }}>
                <ShieldCheck size={17} color="var(--emerald-700)" />
                Client-Side PII Anonymizer
              </div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={form.anonymize}
                  onChange={(e) => setForm({ ...form, anonymize: e.target.checked })}
                />
                Redact real names in browser before AI analysis &amp; export
              </label>
            </div>

            <div className="grid-3">
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="applicant_name">Applicant Name → [Applicant]</label>
                <input
                  id="applicant_name"
                  className="input"
                  placeholder="Your name (e.g., Alex Chen)"
                  value={form.applicant_name}
                  onChange={(e) => setForm({ ...form, applicant_name: e.target.value })}
                />
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="respondent_name">Respondent Name → [Respondent]</label>
                <input
                  id="respondent_name"
                  className="input"
                  placeholder="Co-parent name (e.g., Jordan Taylor)"
                  value={form.respondent_name}
                  onChange={(e) => setForm({ ...form, respondent_name: e.target.value })}
                />
              </div>

              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="child_name">Child Name(s) → [Child]</label>
                <input
                  id="child_name"
                  className="input"
                  placeholder="Comma-separated (e.g., Maya)"
                  value={form.child_name}
                  onChange={(e) => setForm({ ...form, child_name: e.target.value })}
                />
              </div>
            </div>

            <div className="redaction-preview" style={{ marginTop: '0.85rem' }}>
              <strong>Live Redaction Preview ({rules.length} rule{rules.length === 1 ? '' : 's'}):</strong>{' '}
              <span style={{ fontFamily: 'var(--font-mono)' }}>{redactedPreview}</span>
            </div>
          </div>

          <div className="btn-row" style={{ justifyContent: 'space-between' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={saving}
              onClick={(e) => void handleSubmit(e, false)}
            >
              {saving ? 'Saving…' : 'Save Case Details'}
            </button>

            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save & Continue to Message Import'}
              <ArrowRight size={15} />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
