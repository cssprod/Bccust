import { useMemo, useRef, useState } from 'react';
import { Upload, Sparkles, Eye, EyeOff, Trash2, ArrowRight, ArrowLeft, FileText } from 'lucide-react';
import type { CaseRecord, MessageInput, MessageRecord } from '../types';
import { parseMessages } from '../lib/parser';
import { anonymizeMessages, countRedactions, rulesFromCase } from '../lib/anonymizer';
import { SAMPLE_CUSTODY_THREAD } from '../data/sampleThread';

interface MessageImportStepProps {
  activeCase: CaseRecord;
  savedMessages: MessageRecord[];
  saving: boolean;
  onSaveMessages: (inputs: MessageInput[], replaceExisting: boolean) => Promise<void>;
  onClearMessages: () => Promise<void>;
  onBack: () => void;
  onContinue: () => void;
}

export function MessageImportStep({
  activeCase,
  savedMessages,
  saving,
  onSaveMessages,
  onClearMessages,
  onBack,
  onContinue,
}: MessageImportStepProps) {
  const [rawText, setRawText] = useState('');
  const [sourceFile, setSourceFile] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(savedMessages.length === 0);
  const [showAnonymized, setShowAnonymized] = useState(activeCase.anonymize);
  const [dragging, setDragging] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const rules = useMemo(() => rulesFromCase(activeCase), [activeCase]);

  const parsedPreview = useMemo(() => {
    if (!rawText.trim()) return [];
    return parseMessages(rawText, { filename: sourceFile || undefined });
  }, [rawText, sourceFile]);

  const previewToDisplay = useMemo(() => {
    if (!showAnonymized || rules.length === 0) return parsedPreview;
    return anonymizeMessages(parsedPreview, rules);
  }, [parsedPreview, showAnonymized, rules]);

  const savedToDisplay = useMemo(() => {
    if (!showAnonymized || rules.length === 0) return savedMessages;
    return anonymizeMessages(savedMessages, rules);
  }, [savedMessages, showAnonymized, rules]);

  const redactionHits = useMemo(() => {
    if (!rawText || rules.length === 0) return 0;
    return countRedactions(rawText, rules);
  }, [rawText, rules]);

  const handleFileRead = async (file: File) => {
    const text = await file.text();
    setRawText(text);
    setSourceFile(file.name);
    setFeedback(`Loaded "${file.name}" (${text.length.toLocaleString()} characters).`);
  };

  const handleSaveParsed = async (goNext: boolean) => {
    if (parsedPreview.length === 0) return;
    const inputs: MessageInput[] = parsedPreview.map((m) => ({
      case_id: activeCase.id,
      timestamp_str: m.timestamp_str,
      sender: m.sender,
      body: m.body,
      source_format: m.source_format,
      source_file: sourceFile || 'pasted-thread.txt',
    }));
    await onSaveMessages(inputs, replaceExisting);
    setFeedback(`Saved ${inputs.length} messages to "${activeCase.case_name}".`);
    setRawText('');
    setSourceFile('');
    if (goNext) onContinue();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      <div className="grid-2">
        {/* Left: Input & file upload */}
        <section className="card">
          <div className="card-header">
            <div>
              <h1 className="card-title">Step 2 — Import Text Conversations</h1>
              <p className="card-subtitle">
                Supports WhatsApp (12h &amp; 24h), iMessage, SMS, ISO logs, and CSV exports.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-accent"
              onClick={() => {
                setRawText(SAMPLE_CUSTODY_THREAD);
                setSourceFile('sample-bc-custody-thread.txt');
                setFeedback('Loaded 12-message realistic BC custody thread covering FLA ss. 1, 37, 41, 61.');
              }}
            >
              <Sparkles size={14} />
              Load Sample Custody Thread
            </button>
          </div>

          <div
            className={`dropzone ${dragging ? 'dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFileRead(f);
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
          >
            <Upload size={18} style={{ marginBottom: 4, color: 'var(--navy-700)' }} />
            <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>
              Drop a .txt or .csv export here, or click to browse
            </div>
            <div className="field-hint">
              Formats: <code>[DD/MM/YYYY, HH:MM:SS] Sender: text</code> ·{' '}
              <code>MM/DD/YY, HH:MM - Sender: text</code> · <code>YYYY-MM-DD HH:MM - Sender: text</code> · CSV
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.csv,text/plain,text/csv"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFileRead(f);
                e.target.value = '';
              }}
            />
          </div>

          <div className="field" style={{ marginTop: '0.9rem' }}>
            <label htmlFor="raw-thread">Or paste raw messages below</label>
            <textarea
              id="raw-thread"
              className="textarea textarea-mono"
              rows={11}
              placeholder={`[15/01/2026, 14:30:45] Jordan: You're not picking Maya up this weekend.\n[15/01/2026, 14:33:10] Alex: That is my scheduled parenting time under our agreement.`}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />
          </div>

          {feedback && (
            <div className="alert alert-info" style={{ marginBottom: '0.85rem' }}>
              <FileText size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{feedback}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
              />
              Replace existing saved messages ({savedMessages.length})
            </label>

            <div className="btn-row">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving || parsedPreview.length === 0}
                onClick={() => void handleSaveParsed(false)}
              >
                {saving ? 'Saving…' : `Save ${parsedPreview.length} Parsed`}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving || parsedPreview.length === 0}
                onClick={() => void handleSaveParsed(true)}
              >
                Save &amp; Analyze
                <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </section>

        {/* Right: Live parsed preview */}
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Live Parse Preview ({parsedPreview.length})
              </h2>
              <p className="card-subtitle">
                {parsedPreview.length > 0
                  ? `Detected format: ${parsedPreview[0].source_format.toUpperCase()}${redactionHits > 0 ? ` · ${redactionHits} PII match(es) redacted in preview` : ''}`
                  : 'Paste a thread or click "Load Sample Custody Thread" to inspect parsed messages.'}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => setShowAnonymized((v) => !v)}
            >
              {showAnonymized ? <Eye size={14} /> : <EyeOff size={14} />}
              {showAnonymized ? 'Anonymized' : 'Original'}
            </button>
          </div>

          {previewToDisplay.length > 0 ? (
            <div className="table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Sender</th>
                    <th>Message</th>
                  </tr>
                </thead>
                <tbody>
                  {previewToDisplay.slice(0, 50).map((m, idx) => (
                    <tr key={`${m.timestamp_str}-${idx}`}>
                      <td style={{ whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}>
                        {m.timestamp_str}
                      </td>
                      <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{m.sender}</td>
                      <td style={{ whiteSpace: 'pre-wrap' }}>{m.body}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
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
              No unparsed messages staged yet.
            </div>
          )}
        </section>
      </div>

      {/* Saved Messages in Case */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Saved Case Messages ({savedMessages.length})</h2>
            <p className="card-subtitle">
              Persisted messages ready for BC Family Law Act analysis.
            </p>
          </div>
          <div className="btn-row">
            {savedMessages.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={saving}
                onClick={() => {
                  if (window.confirm(`Remove all ${savedMessages.length} saved messages from this case?`)) {
                    void onClearMessages();
                  }
                }}
              >
                <Trash2 size={14} />
                Clear Messages
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={onBack}>
              <ArrowLeft size={14} />
              Back to Setup
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={savedMessages.length === 0}
              onClick={onContinue}
            >
              Continue to BC FLA Analysis
              <ArrowRight size={15} />
            </button>
          </div>
        </div>

        {savedToDisplay.length > 0 ? (
          <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Timestamp</th>
                  <th>Sender</th>
                  <th>Message Body</th>
                  <th>Format</th>
                </tr>
              </thead>
              <tbody>
                {savedToDisplay.slice(0, 100).map((m, idx) => (
                  <tr key={m.id}>
                    <td>{idx + 1}</td>
                    <td style={{ whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}>
                      {m.timestamp_str}
                    </td>
                    <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{m.sender}</td>
                    <td style={{ whiteSpace: 'pre-wrap' }}>{m.body}</td>
                    <td>
                      <span className="badge badge-slate">{m.source_format || 'text'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ margin: 0, color: 'var(--slate-500)', fontSize: '0.86rem' }}>
            No messages saved to this case yet. Paste a conversation or load the sample custody thread above, then click <strong>Save &amp; Analyze</strong>.
          </p>
        )}
      </section>
    </div>
  );
}
