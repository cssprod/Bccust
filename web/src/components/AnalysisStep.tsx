import { useMemo, useState } from 'react';
import {
  Cpu,
  Laptop,
  ShieldCheck,
  Sparkles,
  Play,
  ArrowLeft,
  ArrowRight,
  LogIn,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type {
  AnalysisEngine,
  AnalysisOutcome,
  AnalysisProgress,
  AuthSession,
  CaseRecord,
  InfractionInput,
  MessageRecord,
} from '../types';
import {
  analyzeWithHanzoAi,
  analyzeWithOllama,
  DEFAULT_OLLAMA_ENDPOINT,
  DEFAULT_OLLAMA_MODEL,
  HANZO_AI_MODEL,
  runHeuristicPreScan,
} from '../lib/analyzer';
import { anonymizeMessages, countRedactions, rulesFromCase } from '../lib/anonymizer';
import { BC_FLA_CATEGORIES } from '../lib/prompts';

interface AnalysisStepProps {
  activeCase: CaseRecord;
  messages: MessageRecord[];
  existingInfractionsCount: number;
  session: AuthSession | null;
  onSignIn: () => void;
  onSaveInfractions: (
    inputs: InfractionInput[],
    replaceExisting: boolean,
    outcome: AnalysisOutcome,
  ) => Promise<void>;
  onBack: () => void;
  onContinue: () => void;
}

export function AnalysisStep({
  activeCase,
  messages,
  existingInfractionsCount,
  session,
  onSignIn,
  onSaveInfractions,
  onBack,
  onContinue,
}: AnalysisStepProps) {
  const [engine, setEngine] = useState<AnalysisEngine>(session ? 'hanzo-ai' : 'heuristic');
  const [ollamaEndpoint, setOllamaEndpoint] = useState(DEFAULT_OLLAMA_ENDPOINT);
  const [ollamaModel, setOllamaModel] = useState(DEFAULT_OLLAMA_MODEL);
  const [chunkSize, setChunkSize] = useState(40);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [outcome, setOutcome] = useState<AnalysisOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rules = useMemo(() => rulesFromCase(activeCase), [activeCase]);

  const preparedMessages = useMemo(() => {
    if (!activeCase.anonymize || rules.length === 0) return messages;
    return anonymizeMessages(messages, rules);
  }, [messages, activeCase.anonymize, rules]);

  const totalRedactions = useMemo(() => {
    if (!activeCase.anonymize || rules.length === 0) return 0;
    return messages.reduce(
      (sum, m) => sum + countRedactions(`${m.sender} ${m.body}`, rules),
      0,
    );
  }, [messages, activeCase.anonymize, rules]);

  const handleRun = async () => {
    setError(null);
    setOutcome(null);
    setRunning(true);
    setProgress({ chunkIndex: 0, totalChunks: 1, status: 'Preparing anonymized chunks…' });

    try {
      let result: AnalysisOutcome;
      if (engine === 'hanzo-ai') {
        if (!session?.access_token) {
          throw new Error('Sign in with Hanzo IAM to use Hanzo AI (enso-auto), or select Local Ollama / Rule-Based Pre-Scan.');
        }
        result = await analyzeWithHanzoAi(activeCase.id, preparedMessages, session.access_token, {
          model: HANZO_AI_MODEL,
          chunkSize,
          anonymizedInput: activeCase.anonymize,
          onProgress: setProgress,
        });
      } else if (engine === 'ollama') {
        result = await analyzeWithOllama(activeCase.id, preparedMessages, {
          endpoint: ollamaEndpoint.trim() || DEFAULT_OLLAMA_ENDPOINT,
          model: ollamaModel.trim() || DEFAULT_OLLAMA_MODEL,
          chunkSize,
          anonymizedInput: activeCase.anonymize,
          onProgress: setProgress,
        });
      } else {
        setProgress({ chunkIndex: 1, totalChunks: 1, status: 'Running client-side BC FLA rule-based pre-scan…' });
        result = runHeuristicPreScan(activeCase.id, preparedMessages, {
          applicantLabel: activeCase.anonymize ? '[Applicant]' : activeCase.applicant_name || '[Applicant]',
          anonymizedInput: activeCase.anonymize,
        });
      }

      setOutcome(result);
      if (result.infractions.length > 0) {
        await onSaveInfractions(result.infractions, replaceExisting, result);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      <section className="card">
        <div className="card-header">
          <div>
            <h1 className="card-title">Step 3 — BC Family Law Act Evidence Analysis</h1>
            <p className="card-subtitle">
              Choose your analysis engine. Every extracted quote is verified verbatim against your source messages.
            </p>
          </div>
          <span className={`badge ${activeCase.anonymize ? 'badge-emerald' : 'badge-gold'}`}>
            <ShieldCheck size={13} />
            {activeCase.anonymize
              ? `${totalRedactions} PII reference(s) redacted client-side before analysis`
              : 'Anonymizer OFF — unredacted text will be analyzed'}
          </span>
        </div>

        {/* Engine cards */}
        <div className="grid-3" style={{ marginBottom: '1rem' }}>
          <button
            type="button"
            className={`engine-card ${engine === 'hanzo-ai' ? 'selected' : ''}`}
            onClick={() => setEngine('hanzo-ai')}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={16} color="var(--gold-600)" />
                Hanzo AI ({HANZO_AI_MODEL})
              </strong>
              <span className="badge badge-blue">AI Analysis</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--slate-600)' }}>
              Deep BC FLA ss. 1, 37, 41, 61 legal categorization and neutral court affidavit summaries via{' '}
              <code>api.hanzo.ai</code> using your Hanzo IAM token. Only redacted chunks are transmitted.
            </p>
            <div style={{ fontSize: '0.76rem', color: session ? 'var(--emerald-700)' : 'var(--gold-600)', fontWeight: 600 }}>
              {session ? '✓ Signed in with Hanzo IAM' : 'Requires Hanzo IAM sign-in'}
            </div>
          </button>

          <button
            type="button"
            className={`engine-card ${engine === 'ollama' ? 'selected' : ''}`}
            onClick={() => setEngine('ollama')}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Laptop size={16} color="var(--navy-800)" />
                Local Ollama
              </strong>
              <span className="badge badge-emerald">Air-Gapped</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--slate-600)' }}>
              Connect directly from your browser to a local Ollama instance on{' '}
              <code>127.0.0.1:11434</code>. Nothing leaves your computer.
            </p>
            <div style={{ fontSize: '0.76rem', color: 'var(--slate-600)' }}>
              Requires local Ollama with CORS enabled
            </div>
          </button>

          <button
            type="button"
            className={`engine-card ${engine === 'heuristic' ? 'selected' : ''}`}
            onClick={() => setEngine('heuristic')}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Cpu size={16} color="var(--emerald-700)" />
                Rule-Based Pre-Scan
              </strong>
              <span className="badge badge-slate">Instant / Offline</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--slate-600)' }}>
              Deterministic browser-only scanner flagging parenting denial, unilateral decisions, threats, gatekeeping, and Applicant self-audit remarks immediately.
            </p>
            <div style={{ fontSize: '0.76rem', color: 'var(--emerald-700)', fontWeight: 600 }}>
              ✓ Works offline · No sign-in required
            </div>
          </button>
        </div>

        {/* Engine-specific settings */}
        {engine === 'hanzo-ai' && !session && (
          <div className="alert alert-info" style={{ marginBottom: '1rem', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
            <span>Sign in with Hanzo IAM to run <strong>Hanzo AI ({HANZO_AI_MODEL})</strong>, or switch to Rule-Based Pre-Scan for instant offline review.</span>
            <button type="button" className="btn btn-sm btn-accent" onClick={onSignIn}>
              <LogIn size={14} />
              Sign in with Hanzo
            </button>
          </div>
        )}

        {engine === 'ollama' && (
          <div className="grid-2" style={{ marginBottom: '1rem', background: 'var(--slate-50)', padding: '0.9rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--slate-200)' }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="ollama-url">Local Ollama Endpoint</label>
              <input
                id="ollama-url"
                className="input"
                value={ollamaEndpoint}
                onChange={(e) => setOllamaEndpoint(e.target.value)}
              />
              <span className="field-hint">
                Start Ollama with <code>OLLAMA_ORIGINS="*" ollama serve</code> if connecting from HTTPS.
              </span>
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="ollama-model">Local Model</label>
              <input
                id="ollama-model"
                className="input"
                value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)}
                placeholder="llama3.1:8b"
              />
              <span className="field-hint">Recommended: llama3.1:8b, qwen2.5:14b, mistral-nemo</span>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
            {engine !== 'heuristic' && (
              <label style={{ fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <strong>Messages per chunk:</strong>
                <input
                  type="number"
                  className="input"
                  style={{ width: 78 }}
                  min={10}
                  max={100}
                  value={chunkSize}
                  onChange={(e) => setChunkSize(Math.max(10, Math.min(100, Number(e.target.value) || 40)))}
                />
              </label>
            )}

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
              />
              Replace existing exhibits ({existingInfractionsCount}) on run
            </label>
          </div>

          <div className="btn-row">
            <button type="button" className="btn btn-secondary" onClick={onBack} disabled={running}>
              <ArrowLeft size={14} />
              Back to Import
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={running || messages.length === 0 || (engine === 'hanzo-ai' && !session)}
              onClick={() => void handleRun()}
            >
              <Play size={15} />
              {running
                ? 'Analyzing…'
                : engine === 'heuristic'
                  ? `Run Rule-Based Pre-Scan (${messages.length} msgs)`
                  : engine === 'hanzo-ai'
                    ? `Analyze with Hanzo AI (${messages.length} msgs)`
                    : `Analyze with Local Ollama (${messages.length} msgs)`}
            </button>
          </div>
        </div>

        {/* Progress indicator */}
        {progress && (
          <div style={{ marginTop: '1rem' }}>
            <div style={{ fontSize: '0.84rem', marginBottom: 6, color: 'var(--navy-800)' }}>
              {progress.status}
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.max(10, Math.round((progress.chunkIndex / Math.max(1, progress.totalChunks)) * 100))}%`,
                }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="alert alert-error" style={{ marginTop: '1rem' }}>
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Analysis Error:</strong> {error}
            </div>
          </div>
        )}

        {outcome && (
          <div className="alert alert-success" style={{ marginTop: '1rem', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle2 size={18} />
              <div>
                <strong>
                  {outcome.engine === 'heuristic'
                    ? 'Rule-Based Pre-Scan Complete'
                    : `AI Analysis Complete (${outcome.model})`}
                  :
                </strong>{' '}
                {outcome.verifiedQuotesCount} verbatim-verified exhibit(s) saved
                {outcome.droppedUnverifiedCount > 0
                  ? ` (${outcome.droppedUnverifiedCount} unverified candidate(s) filtered out).`
                  : '.'}
              </div>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={onContinue}>
              Review &amp; Verify Exhibits
              <ArrowRight size={14} />
            </button>
          </div>
        )}
      </section>

      {/* BC FLA Statutory Reference Guide */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: '0.75rem' }}>
          BC Family Law Act Statutory Framework Applied
        </h2>
        <div className="grid-3">
          {BC_FLA_CATEGORIES.map((cat) => (
            <div
              key={cat.category}
              style={{
                padding: '0.75rem',
                border: '1px solid var(--slate-200)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--slate-50)',
              }}
            >
              <span className="badge badge-slate" style={{ marginBottom: 6 }}>
                {cat.flaSection}
              </span>
              <div style={{ fontWeight: 700, fontSize: '0.86rem', marginBottom: 4 }}>{cat.shortLabel}</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--slate-600)' }}>{cat.description}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
