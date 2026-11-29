import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { CaseRecord, InfractionRecord } from '../types';
import { anonymizeText, rulesFromCase } from './anonymizer';
import { LEGAL_DISCLAIMER } from './prompts';

export interface ExportOptions {
  verifiedOnly?: boolean;
  applyAnonymizer?: boolean;
  includeBom?: boolean;
}

function prepareInfractions(
  caseRecord: CaseRecord,
  infractions: InfractionRecord[],
  options?: ExportOptions,
): InfractionRecord[] {
  const filtered = options?.verifiedOnly
    ? infractions.filter((inf) => inf.verified)
    : [...infractions];

  filtered.sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));

  const shouldAnonymize = options?.applyAnonymizer ?? caseRecord.anonymize;
  if (!shouldAnonymize) return filtered;

  const rules = rulesFromCase(caseRecord);
  if (rules.length === 0) return filtered;

  return filtered.map((inf) => ({
    ...inf,
    verbatim_quote: anonymizeText(inf.verbatim_quote, rules),
    objective_summary: anonymizeText(inf.objective_summary, rules),
    notes: anonymizeText(inf.notes, rules),
  }));
}

/** RFC 4180 CSV field escaping. */
export function escapeCsvCell(value: string | boolean | number | undefined | null): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportInfractionsToCsv(
  caseRecord: CaseRecord,
  infractions: InfractionRecord[],
  options?: ExportOptions,
): string {
  const rows = prepareInfractions(caseRecord, infractions, options);
  const headers = [
    'Exhibit Label',
    'Occurred At',
    'BC FLA Section',
    'Category',
    'Severity',
    'Verbatim Quote',
    'Objective Court Summary',
    'Verified Against Original',
    'Notes / Context',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const inf of rows) {
    lines.push(
      [
        inf.exhibit_label,
        inf.occurred_at,
        inf.fla_section,
        inf.category,
        inf.severity.toUpperCase(),
        inf.verbatim_quote,
        inf.objective_summary,
        inf.verified ? 'Yes' : 'No',
        inf.notes,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  // Append legal disclaimer row for evidentiary clarity
  lines.push('');
  lines.push(['Legal Disclaimer', LEGAL_DISCLAIMER].map(escapeCsvCell).join(','));

  const bom = options?.includeBom ? '\ufeff' : '';
  return bom + lines.join('\r\n') + '\r\n';
}

/** Excel-compatible TSV export (opens cleanly in Excel/Numbers without delimiter confusion). */
export function exportInfractionsToTsv(
  caseRecord: CaseRecord,
  infractions: InfractionRecord[],
  options?: ExportOptions,
): string {
  const rows = prepareInfractions(caseRecord, infractions, options);
  const cleanTsv = (v: string) => v.replace(/[\t\r\n]+/g, ' ').trim();
  const headers = [
    'Exhibit Label',
    'Occurred At',
    'BC FLA Section',
    'Category',
    'Severity',
    'Verbatim Quote',
    'Objective Court Summary',
    'Verified',
    'Notes',
  ];

  const lines = [headers.join('\t')];
  for (const inf of rows) {
    lines.push(
      [
        inf.exhibit_label,
        inf.occurred_at,
        inf.fla_section,
        inf.category,
        inf.severity.toUpperCase(),
        inf.verbatim_quote,
        inf.objective_summary,
        inf.verified ? 'Yes' : 'No',
        inf.notes,
      ]
        .map((c) => cleanTsv(String(c ?? '')))
        .join('\t'),
    );
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

export function exportInfractionsToJson(
  caseRecord: CaseRecord,
  infractions: InfractionRecord[],
  options?: ExportOptions,
): string {
  const rows = prepareInfractions(caseRecord, infractions, options);
  const anonymize = options?.applyAnonymizer ?? caseRecord.anonymize;
  const payload = {
    schema: 'bc-parenting-log/exhibit-package/v1',
    generated_at: new Date().toISOString(),
    legal_disclaimer: LEGAL_DISCLAIMER,
    case: {
      case_name: caseRecord.case_name,
      court: caseRecord.court,
      file_number: caseRecord.file_number,
      anonymized: anonymize,
      applicant_label: anonymize ? '[Applicant]' : caseRecord.applicant_name,
      respondent_label: anonymize ? '[Respondent]' : caseRecord.respondent_name,
      child_label: anonymize ? '[Child]' : caseRecord.child_name,
      notes: caseRecord.notes,
    },
    summary: {
      total_exhibits: rows.length,
      verified_exhibits: rows.filter((r) => r.verified).length,
      by_severity: {
        critical: rows.filter((r) => r.severity === 'critical').length,
        high: rows.filter((r) => r.severity === 'high').length,
        medium: rows.filter((r) => r.severity === 'medium').length,
        low: rows.filter((r) => r.severity === 'low').length,
      },
    },
    exhibits: rows.map((r) => ({
      exhibit_label: r.exhibit_label,
      occurred_at: r.occurred_at,
      fla_section: r.fla_section,
      category: r.category,
      severity: r.severity,
      verbatim_quote: r.verbatim_quote,
      objective_summary: r.objective_summary,
      verified: r.verified,
      notes: r.notes,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

/** Generate a formatted BC Court Exhibit Package PDF via jsPDF + autoTable. */
export function generateCourtExhibitPdf(
  caseRecord: CaseRecord,
  infractions: InfractionRecord[],
  options?: ExportOptions,
): jsPDF {
  const rows = prepareInfractions(caseRecord, infractions, options);
  const anonymize = options?.applyAnonymizer ?? caseRecord.anonymize;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 44;

  // Court Header Block
  const courtHeading =
    caseRecord.court === 'BC Supreme Court'
      ? 'IN THE SUPREME COURT OF BRITISH COLUMBIA'
      : 'IN THE PROVINCIAL COURT OF BRITISH COLUMBIA';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(courtHeading, pageWidth / 2, 46, { align: 'center' });

  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text('BC FAMILY LAW ACT — CHRONOLOGICAL COMMUNICATION EXHIBIT LOG', pageWidth / 2, 62, {
    align: 'center',
  });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(1.2);
  doc.line(marginX, 72, pageWidth - marginX, 72);

  // Case Metadata
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);

  let y = 90;
  const metaRows: Array<[string, string]> = [
    ['Case Name:', caseRecord.case_name || 'Untitled Matter'],
    ['Court File No.:', caseRecord.file_number || 'Not Assigned'],
    ['Prepared Date:', new Date().toISOString().slice(0, 10)],
    [
      'Privacy Mode:',
      anonymize
        ? 'Anonymized ([Applicant] / [Respondent] / [Child])'
        : 'Unredacted Party Names',
    ],
    [
      'Exhibit Summary:',
      `${rows.length} exhibits (${rows.filter((r) => r.verified).length} verified against original screenshots)`,
    ],
  ];

  for (const [label, value] of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.text(label, marginX, y);
    doc.setFont('helvetica', 'normal');
    doc.text(value, marginX + 105, y);
    y += 14;
  }

  // Disclaimer callout box
  y += 6;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, y, pageWidth - marginX * 2, 42, 4, 4, 'FD');
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  const disclaimerLines = doc.splitTextToSize(`AUTHENTICATION NOTICE: ${LEGAL_DISCLAIMER}`, pageWidth - marginX * 2 - 16);
  doc.text(disclaimerLines, marginX + 8, y + 14);
  y += 54;

  // Chronological Exhibit Table
  const severityFill: Record<string, [number, number, number]> = {
    critical: [254, 202, 202],
    high: [254, 226, 226],
    medium: [254, 243, 199],
    low: [209, 250, 229],
  };

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 64 },
    head: [
      [
        'Exhibit',
        'Date / Time',
        'BC FLA Section & Category',
        'Severity',
        'Verbatim Quote',
        'Objective Court Summary',
        'Ver.',
      ],
    ],
    body: rows.map((inf) => [
      inf.exhibit_label,
      inf.occurred_at,
      `${inf.fla_section}\n${inf.category}`,
      inf.severity.toUpperCase(),
      `"${inf.verbatim_quote}"`,
      inf.notes ? `${inf.objective_summary}\n[${inf.notes}]` : inf.objective_summary,
      inf.verified ? 'Yes' : 'No',
    ]),
    styles: {
      fontSize: 7.5,
      cellPadding: 5,
      valign: 'top',
      overflow: 'linebreak',
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 48, fontStyle: 'bold' },
      1: { cellWidth: 66 },
      2: { cellWidth: 88 },
      3: { cellWidth: 44, halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: 132 },
      5: { cellWidth: 122 },
      6: { cellWidth: 24, halign: 'center' },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index === 3) {
        const sev = String(data.cell.raw ?? '').toLowerCase();
        if (severityFill[sev]) {
          data.cell.styles.fillColor = severityFill[sev];
        }
      }
    },
  });

  // Page numbering & footer disclaimer on every page
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.5);
    doc.line(marginX, pageHeight - 48, pageWidth - marginX, pageHeight - 48);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `BC Parenting Log — ${caseRecord.file_number || caseRecord.case_name || 'Evidence Exhibit'}`,
      marginX,
      pageHeight - 34,
    );
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - marginX, pageHeight - 34, { align: 'right' });

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.5);
    doc.text(LEGAL_DISCLAIMER.slice(0, 145) + '…', marginX, pageHeight - 22);
  }

  return doc;
}

export function triggerFileDownload(content: string | Blob, filename: string, mimeType: string): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFileSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'bc-parenting-log'
  );
}
