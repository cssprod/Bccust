import { describe, expect, it, vi } from 'vitest';
import {
  analyzeWithHanzoAi,
  analyzeWithOllama,
  HANZO_AI_ENDPOINT,
  HANZO_AI_MODEL,
  indexToExhibitLabel,
  parseLlmInfractionsJson,
  runHeuristicPreScan,
  verifyQuotes,
} from '../lib/analyzer';
import { anonymizeMessages, buildRedactionRules } from '../lib/anonymizer';
import { parseMessages } from '../lib/parser';
import { SAMPLE_CASE, SAMPLE_CUSTODY_THREAD } from '../data/sampleThread';

describe('BC FLA analyzer', () => {
  it('generates court-style exhibit labels A..Z, AA', () => {
    expect(indexToExhibitLabel(0)).toBe('Exhibit A');
    expect(indexToExhibitLabel(1)).toBe('Exhibit B');
    expect(indexToExhibitLabel(25)).toBe('Exhibit Z');
    expect(indexToExhibitLabel(26)).toBe('Exhibit AA');
  });

  it('parses LLM JSON wrapped in markdown fences and prose, normalizing severity & FLA section', () => {
    const raw = `Here is the extracted evidence:
\`\`\`json
{
  "infractions": [
    {
      "timestamp": "2026-01-15 02:42 PM",
      "category": "Parenting Time Denial / Interference (FLA s. 61)",
      "severity": "HIGH",
      "verbatim_quote": "you're not picking [Child] up this weekend.",
      "objective_summary": "Respondent refused scheduled weekend parenting time."
    },
    {
      "occurred_at": "2026-01-15 02:51 PM",
      "category": "Family Violence / Coercive Control (FLA s. 1)",
      "fla_section": "FLA s. 1",
      "severity": "CRITICAL",
      "verbatim_quote": "I'll make sure you regret it.",
      "objective_summary": "Respondent issued an explicit threat."
    }
  ]
}
\`\`\``;

    const items = parseLlmInfractionsJson(raw);
    expect(items).toHaveLength(2);
    expect(items[0].severity).toBe('high');
    expect(items[0].fla_section).toBe('FLA s. 61');
    expect(items[0].occurred_at).toBe('2026-01-15 02:42 PM');
    expect(items[1].severity).toBe('critical');
    expect(items[1].fla_section).toBe('FLA s. 1');
  });

  it('verifies quotes against source messages and filters hallucinations & duplicates', () => {
    const sourceMessages = [
      {
        timestamp_str: '2026-01-15 02:42 PM',
        body: "Actually you're not picking [Child] up this weekend.",
      },
    ];
    const candidates = [
      {
        occurred_at: '2026-01-15 02:42 PM',
        category: 'Parenting Time Denial / Interference (FLA s. 61)',
        fla_section: 'FLA s. 61',
        severity: 'high' as const,
        verbatim_quote: "you're not picking [Child] up this weekend.",
        objective_summary: 'Valid quote',
        notes: '',
      },
      {
        occurred_at: '2026-01-15 02:42 PM',
        category: 'Parenting Time Denial / Interference (FLA s. 61)',
        fla_section: 'FLA s. 61',
        severity: 'high' as const,
        verbatim_quote: "you're not picking [Child] up this weekend.",
        objective_summary: 'Duplicate from overlapping chunk',
        notes: '',
      },
      {
        occurred_at: '2026-01-15 02:42 PM',
        category: 'Gatekeeping / Alienation (FLA s. 37)',
        fla_section: 'FLA s. 37',
        severity: 'medium' as const,
        verbatim_quote: 'Invented quote never written in thread.',
        objective_summary: 'Hallucinated',
        notes: '',
      },
    ];

    const { verified, dropped } = verifyQuotes(candidates, sourceMessages);
    expect(verified).toHaveLength(1);
    expect(dropped).toHaveLength(1);
  });

  it('detects FLA ss. 1, 37, 41, 61 and Self-Audit deterministically on the sample thread', () => {
    const rules = buildRedactionRules({
      applicantName: SAMPLE_CASE.applicant_name,
      respondentName: SAMPLE_CASE.respondent_name,
      childName: SAMPLE_CASE.child_name,
    });
    const parsed = anonymizeMessages(parseMessages(SAMPLE_CUSTODY_THREAD), rules);
    const outcome = runHeuristicPreScan('case-1', parsed, {
      applicantLabel: '[Applicant]',
      anonymizedInput: true,
    });

    expect(outcome.engine).toBe('heuristic');
    expect(outcome.infractions.length).toBeGreaterThanOrEqual(6);
    const sections = new Set(outcome.infractions.map((i) => i.fla_section));
    expect(sections.has('FLA s. 61')).toBe(true);
    expect(sections.has('FLA s. 41')).toBe(true);
    expect(sections.has('FLA s. 1')).toBe(true);
    expect(sections.has('FLA s. 37')).toBe(true);
    expect(sections.has('Self-Audit (FLA s. 37)')).toBe(true);
    expect(outcome.infractions[0].exhibit_label).toBe('Exhibit A');
  });

  it('calls Hanzo AI endpoint with enso-auto model and Bearer token', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                infractions: [
                  {
                    occurred_at: '2026-01-15 02:42 PM',
                    category: 'Parenting Time Denial / Interference (FLA s. 61)',
                    fla_section: 'FLA s. 61',
                    severity: 'high',
                    verbatim_quote: 'Not picking [Child] up.',
                    objective_summary: 'Respondent refused scheduled pickup.',
                    notes: 'Friday pickup dispute',
                  },
                ],
              }),
            },
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const outcome = await analyzeWithHanzoAi(
      'case-1',
      [{ timestamp_str: '2026-01-15 02:42 PM', sender: '[Respondent]', body: 'Not picking [Child] up.' }],
      'iam-token-123',
      { fetchImpl: mockFetch },
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = (mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe(HANZO_AI_ENDPOINT);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer iam-token-123');
    expect(JSON.parse(init.body as string).model).toBe(HANZO_AI_MODEL);
    expect(outcome.verifiedQuotesCount).toBe(1);
    expect(outcome.infractions[0].exhibit_label).toBe('Exhibit A');
  });

  it('calls local Ollama /api/chat endpoint and verifies returned quotes', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        message: {
          content: JSON.stringify({
            infractions: [
              {
                occurred_at: '2026-01-21 09:20 AM',
                category: 'Unilateral Major Decision (FLA s. 41)',
                fla_section: 'FLA s. 41',
                severity: 'high',
                verbatim_quote: 'I enrolled [Child] at Westside Academy.',
                objective_summary: 'Respondent enrolled child without prior consultation.',
                notes: '',
              },
            ],
          }),
        },
      }),
    })) as unknown as typeof fetch;

    const outcome = await analyzeWithOllama(
      'case-1',
      [{ timestamp_str: '2026-01-21 09:20 AM', sender: '[Respondent]', body: 'I enrolled [Child] at Westside Academy.' }],
      { fetchImpl: mockFetch, model: 'llama3.1:8b' },
    );

    expect(outcome.engine).toBe('ollama');
    expect(outcome.infractions).toHaveLength(1);
    expect(outcome.infractions[0].fla_section).toBe('FLA s. 41');
  });
});
