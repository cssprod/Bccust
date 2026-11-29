import { useMemo, useState } from 'react';
import {
  FileDown,
  Printer,
  FileSpreadsheet,
  FileJson,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';
import type { CaseRecord, InfractionRecord } from '../types';
import {
  exportInfractionsToCsv,
  exportInfractionsToJson,
  exportInfractionsToTsv,
  generateCourtExhibitPdf,
  safeFileSlug,
  triggerFileDownload,
} from '../lib/exporter';
import { anonymizeText, rulesFromCase } from '../lib/anonymizer';
import { LEGAL_DISCLAIMER } from '../lib/prompts';

interface ExhibitExportStepProps {
  activeCase: CaseRecord;
  infractions: InfractionRecord[];
  onBack: () => void;
}

export function ExhibitExportStep({
  activeCase,
  infractions,
  onBack,
}: ExhibitExportStepProps) {
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [applyAnonymizer, setApplyAnonymizer] = useState(activeCase.anonymize);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const rules = useMemo(() => rulesFromCase(activeCase), [activeCase]);

  const previewRows = useMemo(() => {
    const base = verifiedOnly ? infractions.filter((i) => i.verified) : [...infractions];
    base.sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
    if (!applyAnonymizer || rules.length === 0) return base;
    return base.map((i) => ({
      ...i,
      verbatim_quote: anonymizeText(i.verbatim_quote, rules),
      objective_summary: anonymizeText(i.objective_summary, rules),
      notes: anonymizeText(i.notes, rules),
    }));
  }, [infractions, verifiedOnly, applyAnonymizer, rules]);

  const slug = safeFileSlug(activeCase.file_number || activeCase.case_name);
  const today = new Date().toISOString().slice(0, 10);

  const exportOpts = { verifiedOnly, applyAnonymizer, includeBom: true };

  const handleDownloadPdf = () => {
    const doc = generateCourtExhibitPdf(activeCase, infractions, exportOpts);
    const filename = `${slug}-exhibits-${today}.pdf`;
    doc.save(filename);
    setStatusMsg(`Downloaded Court Exhibit PDF: ${filename}`);
  };

  const handleDownloadCsv = () => {
    const csv = exportInfractionsToCsv(activeCase, infractions, exportOpts);
    const filename = `${slug}-exhibits-${today}.csv`;
    triggerFileDownload(csv, filename, 'text/csv;charset=utf-8');
    setStatusMsg(`Downloaded RFC 4180 CSV: ${filename}`);
  };

  const handleDownloadTsv = () => {
    const tsv = exportInfractionsToTsv(activeCase, infractions, exportOpts);
    const filename = `${slug}-exhibits-${today}.tsv`;
    triggerFileDownload(tsv, filename, 'text/tab-separated-values;charset=utf-8');
    setStatusMsg(`Downloaded Excel-compatible TSV: ${filename}`);
  };

  const handleDownloadJson = () => {
    const json = exportInfractionsToJson(activeCase, infractions, exportOpts);
    const filename = `${slug}-exhibits-${today}.json`;
    triggerFileDownload(json, filename, 'application/json;charset=utf-8');
    setStatusMsg(`Downloaded Structured Exhibit JSON: ${filename}`);
  };

  const courtHeading =
    activeCase.court === 'BC Supreme Court'
      ? 'IN THE SUPREME COURT OF BRITISH COLUMBIA'
      : 'IN THE PROVINCIAL COURT OF BRITISH COLUMBIA';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      {/* Export Controls (hidden on print) */}
      <section className="card no-print">
        <div className="card-header">
          <div>
            <h1 className="card-title">Step 5 — Export Court-Ready Exhibit Package</h1>
            <p className="card-subtitle">
              All exports are generated locally in your browser with exhibit labels, chronological timeline, and BC Court authentication notice.
            </p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            <ArrowLeft size={14} />
            Back to Review
          </button>
        </div>

        <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(e) => setVerifiedOnly(e.target.checked)}
            />
            Export verified exhibits only ({infractions.filter((i) => i.verified).length} of {infractions.length})
          </label>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={applyAnonymizer}
              onChange={(e) => setApplyAnonymizer(e.target.checked)}
            />
            <ShieldCheck size={15} color="var(--emerald-700)" />
            Redact party &amp; child names in exported files
          </label>
        </div>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={previewRows.length === 0}
            onClick={handleDownloadPdf}
          >
            <FileDown size={15} />
            Download Court Exhibit PDF
          </button>

          <button
            type="button"
            className="btn btn-accent"
            disabled={previewRows.length === 0}
            onClick={() => window.print()}
          >
            <Printer size={15} />
            Print / Browser PDF Brief
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={previewRows.length === 0}
            onClick={handleDownloadCsv}
          >
            <FileSpreadsheet size={15} />
            Download CSV (RFC 4180)
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={previewRows.length === 0}
            onClick={handleDownloadTsv}
          >
            <FileSpreadsheet size={15} />
            Download Excel TSV
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={previewRows.length === 0}
            onClick={handleDownloadJson}
          >
            <FileJson size={15} />
            Download JSON Package
          </button>
        </div>

        {statusMsg && (
          <div className="alert alert-success" style={{ marginTop: '0.85rem' }}>
            {statusMsg}
          </div>
        )}
      </section>

      {/* Printable Chronological Court Brief Preview */}
      <article className="court-brief">
        <div className="court-brief-header">
          <h2>{courtHeading}</h2>
          <p>BC FAMILY LAW ACT (ss. 1, 37, 41, 61) — CHRONOLOGICAL COMMUNICATION EXHIBIT SCHEDULE</p>
        </div>

        <div className="court-meta-grid">
          <div>
            <strong>Case Name:</strong> {activeCase.case_name}
          </div>
          <div>
            <strong>Court File Number:</strong> {activeCase.file_number || 'Not Assigned'}
          </div>
          <div>
            <strong>Prepared Date:</strong> {today}
          </div>
          <div>
            <strong>Privacy Mode:</strong>{' '}
            {applyAnonymizer ? 'Anonymized ([Applicant] / [Respondent] / [Child])' : 'Unredacted Names'}
          </div>
          <div>
            <strong>Total Exhibits Included:</strong> {previewRows.length} (
            {previewRows.filter((r) => r.verified).length} verified)
          </div>
          {activeCase.notes && (
            <div>
              <strong>Parenting Schedule Note:</strong> {activeCase.notes}
            </div>
          )}
        </div>

        {previewRows.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--slate-500)', padding: '2rem 0' }}>
            No exhibits match your current export filter. Uncheck &ldquo;Export verified exhibits only&rdquo; or verify exhibits in Step 4.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Exhibit</th>
                  <th>Date &amp; Time</th>
                  <th>FLA Section</th>
                  <th>Severity</th>
                  <th>Verbatim Quote</th>
                  <th>Objective Court Summary</th>
                  <th>Verified</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((inf) => (
                  <tr key={inf.id}>
                    <td style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>{inf.exhibit_label}</td>
                    <td style={{ whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}>
                      {inf.occurred_at}
                    </td>
                    <td>
                      <strong>{inf.fla_section}</strong>
                      <div style={{ fontSize: '0.75rem', color: 'var(--slate-600)' }}>{inf.category}</div>
                    </td>
                    <td>
                      <span className={`badge sev-${inf.severity}`}>{inf.severity.toUpperCase()}</span>
                    </td>
                    <td>
                      <div className="quote-box">“{inf.verbatim_quote}”</div>
                    </td>
                    <td>
                      <div>{inf.objective_summary}</div>
                      {inf.notes && (
                        <div style={{ fontSize: '0.74rem', color: 'var(--slate-500)', marginTop: 4 }}>
                          {inf.notes}
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: 'center', fontWeight: 600 }}>
                      {inf.verified ? 'Yes' : 'No'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div
          style={{
            marginTop: '1.25rem',
            paddingTop: '0.85rem',
            borderTop: '1px solid var(--slate-300)',
            fontSize: '0.78rem',
            color: 'var(--slate-600)',
            fontStyle: 'italic',
          }}
        >
          <strong>Authentication &amp; Legal Notice:</strong> {LEGAL_DISCLAIMER}
        </div>
      </article>
    </div>
  );
}
