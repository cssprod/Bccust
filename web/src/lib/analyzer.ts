import type {
  AnalysisOutcome,
  AnalysisProgress,
  InfractionInput,
  MessageRecord,
  Severity,
} from '../types';
import { BC_FLA_SYSTEM_PROMPT, inferFlaSection } from './prompts';
import { chunkMessages, formatChunkForLlm } from './parser';

export const HANZO_AI_ENDPOINT = 'https://api.hanzo.ai/v1/chat/completions';
export const HANZO_AI_MODEL = 'enso-auto';
export const DEFAULT_OLLAMA_ENDPOINT = 'http://127.0.0.1:11434/api/chat';
export const DEFAULT_OLLAMA_MODEL = 'llama3.1:8b';

export interface CandidateInfraction {
  occurred_at: string;
  category: string;
  fla_section: string;
  severity: Severity;
  verbatim_quote: string;
  objective_summary: string;
  notes: string;
}

/** Convert 0-based index to Excel/Court-style Exhibit label: 0 -> "Exhibit A", 26 -> "Exhibit AA". */
export function indexToExhibitLabel(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let letters = '';
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `Exhibit ${letters}`;
}

export function normalizeSeverity(raw: unknown): Severity {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'critical') return 'critical';
  if (s === 'high') return 'high';
  if (s === 'low') return 'low';
  return 'medium';
}

function extractJsonSlice(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const firstObj = trimmed.indexOf('{');
  const firstArr = trimmed.indexOf('[');
  if (firstObj === -1 && firstArr === -1) return trimmed;

  const useArray = firstArr !== -1 && (firstObj === -1 || firstArr < firstObj);
  const start = useArray ? firstArr : firstObj;
  const end = useArray ? trimmed.lastIndexOf(']') : trimmed.lastIndexOf('}');
  if (end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed.slice(start);
}

/**
 * Parse LLM output into normalized CandidateInfraction items.
 * Resilient to markdown code fences, prose wrappers, and `{ infractions: [...] }` vs `[...]` payloads.
 */
export function parseLlmInfractionsJson(raw: string): CandidateInfraction[] {
  if (!raw || !raw.trim()) return [];
  const slice = extractJsonSlice(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(slice);
  } catch {
    return [];
  }

  const list: unknown[] = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { infractions?: unknown[] }).infractions)
      ? (parsed as { infractions: unknown[] }).infractions
      : [];

  const results: CandidateInfraction[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const quote = String(obj.verbatim_quote ?? obj.quote ?? '').trim();
    if (!quote) continue;

    const category = String(obj.category ?? 'Gatekeeping / Alienation (FLA s. 37)').trim();
    const flaSection = inferFlaSection(category, typeof obj.fla_section === 'string' ? obj.fla_section : undefined);
    const occurredAt = String(obj.occurred_at ?? obj.timestamp ?? '').trim();
    const summary = String(obj.objective_summary ?? obj.summary ?? '').trim();
    const notes = String(obj.notes ?? obj.context_before_after ?? '').trim();

    results.push({
      occurred_at: occurredAt,
      category,
      fla_section: flaSection,
      severity: normalizeSeverity(obj.severity),
      verbatim_quote: quote,
      objective_summary:
        summary || `Recorded communication categorized under ${flaSection}.`,
      notes,
    });
  }
  return results;
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Verify that each candidate's verbatim quote actually exists in the analyzed source messages
 * (exact or whitespace-normalized match) to prevent AI hallucinations from entering court exhibits.
 */
export function verifyQuotes(
  candidates: CandidateInfraction[],
  messages: Array<Pick<MessageRecord, 'timestamp_str' | 'body'>>,
): { verified: CandidateInfraction[]; dropped: CandidateInfraction[] } {
  const normalizedBodies = messages.map((m) => ({
    ts: m.timestamp_str,
    raw: m.body,
    norm: collapseWhitespace(m.body),
  }));

  const verified: CandidateInfraction[] = [];
  const dropped: CandidateInfraction[] = [];
  const dedupe = new Set<string>();

  for (const c of candidates) {
    const qRaw = c.verbatim_quote.trim();
    const qNorm = collapseWhitespace(qRaw);
    if (!qNorm) {
      dropped.push(c);
      continue;
    }

    const matchedMsg = normalizedBodies.find(
      (b) => b.raw.includes(qRaw) || b.norm.includes(qNorm),
    );
    if (!matchedMsg) {
      dropped.push(c);
      continue;
    }

    const occurredAt = c.occurred_at || matchedMsg.ts;
    const key = `${occurredAt}::${qNorm.toLowerCase()}::${c.fla_section}`;
    if (dedupe.has(key)) continue;
    dedupe.add(key);

    verified.push({
      ...c,
      occurred_at: occurredAt,
    });
  }

  return { verified, dropped };
}

interface HeuristicRule {
  category: string;
  fla_section: string;
  severity: Severity;
  patterns: RegExp[];
  summaryTemplate: (ts: string, sender: string) => string;
  applicantOnly?: boolean;
}

const HEURISTIC_RULES: HeuristicRule[] = [
  {
    category: 'Family Violence / Coercive Control (FLA s. 1)',
    fla_section: 'FLA s. 1',
    severity: 'critical',
    patterns: [
      /\b(make sure you regret|you('ll| will) regret|don'?t show up.*or|threaten|i'?ll destroy you|watch your back|ruin your life|call the cops on you if you come)\b/i,
    ],
    summaryTemplate: (ts, sender) =>
      `On ${ts}, ${sender} sent a message containing threatening or intimidating language relevant to BC FLA s. 1.`,
  },
  {
    category: 'Breach of Agreement / Order',
    fla_section: 'Order / Agreement',
    severity: 'high',
    patterns: [
      /\b(don'?t care what the (court )?order|don'?t care about the agreement|ignore the order|doesn'?t matter what the judge)\b/i,
    ],
    summaryTemplate: (ts, sender) =>
      `On ${ts}, ${sender} expressly stated disregard for an existing parenting order or written agreement.`,
  },
  {
    category: 'Parenting Time Denial / Interference (FLA s. 61)',
    fla_section: 'FLA s. 61',
    severity: 'high',
    patterns: [
      /\b(not picking .* up|can'?t have .* this weekend|keeping (him|her|them|\[child\]) here|not coming over|cancelling (your|the) visit|no pickup|better luck next week|forgot to tell you we stayed|i decide when .* goes with you)\b/i,
    ],
    summaryTemplate: (ts, sender) =>
      `On ${ts}, ${sender} communicated a refusal, unilateral cancellation, or missed exchange affecting scheduled parenting time (FLA s. 61).`,
  },
  {
    category: 'Unilateral Major Decision (FLA s. 41)',
    fla_section: 'FLA s. 41',
    severity: 'high',
    patterns: [
      /\b(enrolled .* at|switched (her|his|their) (doctor|pediatrician|dentist|school|clinic|therapist)|changed (her|his|their) (school|doctor|dentist|clinic)|already registered|booked (a )?flight|without your permission)\b/i,
    ],
    summaryTemplate: (ts, sender) =>
      `On ${ts}, ${sender} reported taking a major educational, medical, or welfare decision without prior co-guardian consultation (FLA s. 41).`,
  },
  {
    category: 'Gatekeeping / Alienation (FLA s. 37)',
    fla_section: 'FLA s. 37',
    severity: 'medium',
    patterns: [
      /\b(blocked your number|not giving you the (clinic|school|doctor|portal)|don'?t need to be involved|doesn'?t want to talk to (a |you|her |his )?(dad|mom|father|mother)|told (her|him|\[child\]) you|causes so much stress)\b/i,
    ],
    summaryTemplate: (ts, sender) =>
      `On ${ts}, ${sender} restricted communication or withheld school/medical information regarding the child (FLA s. 37).`,
  },
  {
    category: 'Self-Audit: High-Conflict Response',
    fla_section: 'Self-Audit (FLA s. 37)',
    severity: 'low',
    applicantOnly: true,
    patterns: [
      /\b(completely ridiculous|selfish|stop playing games|shut up|stupid|pathetic|crazy|insane|grow up)\b/i,
    ],
    summaryTemplate: (ts, sender) =>
      `Self-Audit: On ${ts}, ${sender} used heated or reactive phrasing. Flagged for cross-examination preparation.`,
  },
];

function toInfractionInputs(caseId: string, candidates: CandidateInfraction[], startIndex = 0): InfractionInput[] {
  return candidates.map((c, idx) => ({
    case_id: caseId,
    occurred_at: c.occurred_at,
    category: c.category,
    fla_section: c.fla_section,
    severity: c.severity,
    verbatim_quote: c.verbatim_quote,
    objective_summary: c.objective_summary,
    exhibit_label: indexToExhibitLabel(startIndex + idx),
    verified: false,
    notes: c.notes,
  }));
}

/**
 * Deterministic client-side rule-based pre-scan (works offline and without auth).
 * Clearly distinguished in UI from AI-powered analysis.
 */
export function runHeuristicPreScan(
  caseId: string,
  messages: Array<Pick<MessageRecord, 'timestamp_str' | 'sender' | 'body'>>,
  options?: { applicantLabel?: string; anonymizedInput?: boolean },
): AnalysisOutcome {
  const applicantLabel = (options?.applicantLabel ?? '[Applicant]').trim().toLowerCase();
  const candidates: CandidateInfraction[] = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const senderLower = msg.sender.trim().toLowerCase();
    const isApplicant =
      senderLower === '[applicant]' ||
      (applicantLabel.length > 0 && senderLower.includes(applicantLabel));

    for (const rule of HEURISTIC_RULES) {
      if (rule.applicantOnly && !isApplicant) continue;
      if (!rule.applicantOnly && isApplicant && rule.fla_section !== 'FLA s. 1') continue;

      if (rule.patterns.some((re) => re.test(msg.body))) {
        const prev = i > 0 ? `Prior: ${messages[i - 1].sender}: "${messages[i - 1].body.slice(0, 90)}"` : '';
        const next = i + 1 < messages.length ? `Follow-up: ${messages[i + 1].sender}: "${messages[i + 1].body.slice(0, 90)}"` : '';
        const contextNote = [prev, next].filter(Boolean).join(' | ');
        candidates.push({
          occurred_at: msg.timestamp_str,
          category: rule.category,
          fla_section: rule.fla_section,
          severity: rule.severity,
          verbatim_quote: msg.body,
          objective_summary: rule.summaryTemplate(msg.timestamp_str, msg.sender),
          notes: `[Rule-Based Pre-Scan] ${contextNote}`.trim(),
        });
        break; // One primary category per message in pre-scan
      }
    }
  }

  const { verified, dropped } = verifyQuotes(candidates, messages);
  return {
    engine: 'heuristic',
    model: 'rule-based-prescan-v1',
    infractions: toInfractionInputs(caseId, verified),
    totalRawCandidates: candidates.length,
    verifiedQuotesCount: verified.length,
    droppedUnverifiedCount: dropped.length,
    anonymizedInput: options?.anonymizedInput ?? true,
  };
}

export async function analyzeWithHanzoAi(
  caseId: string,
  messages: Array<Pick<MessageRecord, 'timestamp_str' | 'sender' | 'body'>>,
  accessToken: string,
  options?: {
    endpoint?: string;
    model?: string;
    chunkSize?: number;
    anonymizedInput?: boolean;
    onProgress?: (p: AnalysisProgress) => void;
    fetchImpl?: typeof fetch;
  },
): Promise<AnalysisOutcome> {
  if (!accessToken) {
    throw new Error('Sign in with Hanzo IAM to run Hanzo AI analysis.');
  }

  const endpoint = options?.endpoint ?? HANZO_AI_ENDPOINT;
  const model = options?.model ?? HANZO_AI_MODEL;
  const fetchFn = options?.fetchImpl ?? fetch;
  const chunks = chunkMessages(messages, options?.chunkSize ?? 40, 5);

  const rawCandidates: CandidateInfraction[] = [];

  for (let i = 0; i < chunks.length; i++) {
    options?.onProgress?.({
      chunkIndex: i + 1,
      totalChunks: chunks.length,
      status: `Analyzing chunk ${i + 1} of ${chunks.length} with Hanzo AI (${model})…`,
    });

    const chunkText = formatChunkForLlm(chunks[i]);
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: BC_FLA_SYSTEM_PROMPT },
          {
            role: 'user',
            content: `Analyze the following anonymized BC parenting communication thread and return JSON matching the schema:\n\n${chunkText}`,
          },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Hanzo AI request failed (${res.status}): ${errText.slice(0, 240) || res.statusText}`);
    }

    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content ?? '';
    rawCandidates.push(...parseLlmInfractionsJson(content));
  }

  const { verified, dropped } = verifyQuotes(rawCandidates, messages);
  return {
    engine: 'hanzo-ai',
    model,
    infractions: toInfractionInputs(caseId, verified),
    totalRawCandidates: rawCandidates.length,
    verifiedQuotesCount: verified.length,
    droppedUnverifiedCount: dropped.length,
    anonymizedInput: options?.anonymizedInput ?? true,
  };
}

export async function analyzeWithOllama(
  caseId: string,
  messages: Array<Pick<MessageRecord, 'timestamp_str' | 'sender' | 'body'>>,
  options?: {
    endpoint?: string;
    model?: string;
    chunkSize?: number;
    anonymizedInput?: boolean;
    onProgress?: (p: AnalysisProgress) => void;
    fetchImpl?: typeof fetch;
  },
): Promise<AnalysisOutcome> {
  const endpoint = options?.endpoint ?? DEFAULT_OLLAMA_ENDPOINT;
  const model = options?.model ?? DEFAULT_OLLAMA_MODEL;
  const fetchFn = options?.fetchImpl ?? fetch;
  const chunks = chunkMessages(messages, options?.chunkSize ?? 40, 5);

  const rawCandidates: CandidateInfraction[] = [];

  for (let i = 0; i < chunks.length; i++) {
    options?.onProgress?.({
      chunkIndex: i + 1,
      totalChunks: chunks.length,
      status: `Analyzing chunk ${i + 1} of ${chunks.length} locally via Ollama (${model})…`,
    });

    const chunkText = formatChunkForLlm(chunks[i]);
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        options: { temperature: 0.1 },
        messages: [
          { role: 'system', content: BC_FLA_SYSTEM_PROMPT },
          {
            role: 'user',
            content: `Analyze this conversation thread and return JSON matching the schema:\n\n${chunkText}`,
          },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Local Ollama request failed (${res.status}): ${errText.slice(0, 240) || res.statusText}`);
    }

    const payload = (await res.json()) as {
      message?: { content?: string };
      response?: string;
    };
    const content = payload.message?.content ?? payload.response ?? '';
    rawCandidates.push(...parseLlmInfractionsJson(content));
  }

  const { verified, dropped } = verifyQuotes(rawCandidates, messages);
  return {
    engine: 'ollama',
    model,
    infractions: toInfractionInputs(caseId, verified),
    totalRawCandidates: rawCandidates.length,
    verifiedQuotesCount: verified.length,
    droppedUnverifiedCount: dropped.length,
    anonymizedInput: options?.anonymizedInput ?? true,
  };
}
