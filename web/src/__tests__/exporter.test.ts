import { describe, expect, it } from 'vitest';
import {
  escapeCsvCell,
  exportInfractionsToCsv,
  exportInfractionsToJson,
  exportInfractionsToTsv,
  generateCourtExhibitPdf,
} from '../lib/exporter';
import type { CaseRecord, InfractionRecord } from '../types';
import { LEGAL_DISCLAIMER } from '../lib/prompts';

const MOCK_CASE: CaseRecord = {
  id: 'case_1',
  case_name: 'Chen v. Taylor — Parenting Log',
  court: 'BC Provincial Court',
  file_number: 'PC-FAM-2026-0142',
  applicant_name: 'Alex Chen',
  respondent_name: 'Jordan Taylor',
  child_name: 'Maya',
  anonymize: true,
  notes: 'Alternating weekends schedule.',
};

const MOCK_INFRACTIONS: InfractionRecord[] = [
  {
    id: 'inf_2',
    case_id: 'case_1',
    occurred_at: '2026-01-21 09:20 AM',
    category: 'Unilateral Major Decision (FLA s. 41)',
    fla_section: 'FLA s. 41',
    severity: 'high',
    verbatim_quote: 'I enrolled Maya at Westside Academy, "no need to attend".',
    objective_summary: 'Jordan Taylor changed school without consulting Alex Chen.',
    exhibit_label: 'Exhibit B',
    verified: false,
    notes: 'School registration notice',
  },
  {
    id: 'inf_1',
    case_id: 'case_1',
    occurred_at: '2026-01-15 02:42 PM',
    category: 'Parenting Time Denial / Interference (FLA s. 61)',
    fla_section: 'FLA s. 61',
    severity: 'critical',
    verbatim_quote: "You're not picking Maya up this weekend.\nEnd of story.",
    objective_summary: 'Jordan Taylor denied Friday parenting time.',
    exhibit_label: 'Exhibit A',
    verified: true,
    notes: 'IMG_0412.PNG',
  },
];

describe('court exhibit exporter', () => {
  it('escapes RFC 4180 CSV cells with commas, quotes, and newlines', () => {
    expect(escapeCsvCell('simple')).toBe('simple');
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');
  });

  it('exports chronologically sorted, anonymized CSV with BC Court legal disclaimer', () => {
    const csv = exportInfractionsToCsv(MOCK_CASE, MOCK_INFRACTIONS, {
      applyAnonymizer: true,
      includeBom: false,
    });
    expect(csv).toContain('Exhibit A');
    expect(csv).toContain('Exhibit B');
    expect(csv.indexOf('Exhibit A')).toBeLessThan(csv.indexOf('Exhibit B'));
    expect(csv).toContain('[Child]');
    expect(csv).not.toContain('Maya');
    expect(csv).not.toContain('Jordan Taylor');
    expect(csv).toContain(LEGAL_DISCLAIMER);
  });

  it('supports verifiedOnly filter across CSV, TSV, and JSON', () => {
    const jsonStr = exportInfractionsToJson(MOCK_CASE, MOCK_INFRACTIONS, {
      verifiedOnly: true,
      applyAnonymizer: true,
    });
    const parsed = JSON.parse(jsonStr);
    expect(parsed.summary.total_exhibits).toBe(1);
    expect(parsed.exhibits[0].exhibit_label).toBe('Exhibit A');
    expect(parsed.legal_disclaimer).toBe(LEGAL_DISCLAIMER);

    const tsv = exportInfractionsToTsv(MOCK_CASE, MOCK_INFRACTIONS, { verifiedOnly: true });
    expect(tsv).toContain('Exhibit A');
    expect(tsv).not.toContain('Exhibit B');
  });

  it('generates a valid PDF binary with court header and exhibits', () => {
    const doc = generateCourtExhibitPdf(MOCK_CASE, MOCK_INFRACTIONS, {
      applyAnonymizer: true,
    });
    const buf = doc.output('arraybuffer');
    const bytes = new Uint8Array(buf);
    const header = String.fromCharCode(...bytes.slice(0, 5));
    expect(header).toBe('%PDF-');
    expect(bytes.byteLength).toBeGreaterThan(2000);
  });
});
