export const LEGAL_DISCLAIMER =
  'This tool organizes communication records for informational and clerical preparation only. ' +
  'It does not provide legal advice, and users must retain original unedited device screenshots ' +
  'to authenticate evidence for BC Provincial or Supreme Court.';

export interface FlaCategoryDefinition {
  category: string;
  flaSection: string;
  shortLabel: string;
  description: string;
}

export const BC_FLA_CATEGORIES: FlaCategoryDefinition[] = [
  {
    category: 'Parenting Time Denial / Interference (FLA s. 61)',
    flaSection: 'FLA s. 61',
    shortLabel: 'Parenting Time Denial',
    description: 'Refusing scheduled visits, late drop-offs, cancelling exchanges, or withholding the child without valid justification.',
  },
  {
    category: 'Unilateral Major Decision (FLA s. 41)',
    flaSection: 'FLA s. 41',
    shortLabel: 'Unilateral Decision',
    description: 'Making major medical, educational, extracurricular, or travel decisions without consulting a co-guardian.',
  },
  {
    category: 'Family Violence / Coercive Control (FLA s. 1)',
    flaSection: 'FLA s. 1',
    shortLabel: 'Family Violence / Coercion',
    description: 'Threats, intimidation, harassment, psychological/emotional abuse, financial control, or exposing the child to conflict.',
  },
  {
    category: 'Gatekeeping / Alienation (FLA s. 37)',
    flaSection: 'FLA s. 37',
    shortLabel: 'Gatekeeping / Best Interests',
    description: 'Blocking calls or contact, disparaging the other parent to the child, or withholding school/medical updates.',
  },
  {
    category: 'Breach of Agreement / Order',
    flaSection: 'Order / Agreement',
    shortLabel: 'Breach of Order',
    description: 'Violating existing written parenting agreements, consent orders, or BC court orders.',
  },
  {
    category: 'Self-Audit: High-Conflict Response',
    flaSection: 'Self-Audit (FLA s. 37)',
    shortLabel: 'Self-Audit',
    description: 'Messages where the Applicant reacted angrily or unproductively — flagged to prepare for cross-examination.',
  },
];

export function inferFlaSection(category: string, explicitSection?: string): string {
  if (explicitSection && explicitSection.trim()) {
    return explicitSection.trim();
  }
  const lower = category.toLowerCase();
  if (lower.includes('61') || lower.includes('denial') || lower.includes('interference')) {
    return 'FLA s. 61';
  }
  if (lower.includes('41') || lower.includes('unilateral') || lower.includes('major decision')) {
    return 'FLA s. 41';
  }
  if (lower.includes('s. 1') || lower.includes('violence') || lower.includes('coercive')) {
    return 'FLA s. 1';
  }
  if (lower.includes('self-audit') || lower.includes('high-conflict')) {
    return 'Self-Audit (FLA s. 37)';
  }
  if (lower.includes('37') || lower.includes('gatekeeping') || lower.includes('alienation')) {
    return 'FLA s. 37';
  }
  if (lower.includes('breach') || lower.includes('order') || lower.includes('agreement')) {
    return 'Order / Agreement';
  }
  return 'FLA s. 37';
}

export const BC_FLA_SYSTEM_PROMPT = `You are a legal document organizer assisting with a British Columbia family law matter under the BC Family Law Act (FLA).
Analyze the provided text message thread and extract ONLY clear, objective evidence relevant to the Best Interests of the Child (FLA s. 37), Parental Responsibilities (FLA s. 41), Denial of Parenting Time (FLA s. 61), and Family Violence definitions (FLA s. 1).

RULES:
1. Quote messages WORD-FOR-WORD in "verbatim_quote". Never alter, fix typos, or paraphrase quotes.
2. Write "objective_summary" in dry, neutral, third-person BC affidavit language (e.g., "On January 15, 2026, [Respondent] advised [Applicant] that scheduled parenting time would not proceed."). Never use emotional or diagnostic labels (no "narcissist", "toxic", "abusive").
3. Include messages where [Applicant] also responded angrily or unproductively under "Self-Audit: High-Conflict Response" so counsel/Applicant can prepare for cross-examination.
4. Ignore routine, cooperative parenting logistics unless they demonstrate a repeated pattern of interference.
5. Output ONLY valid JSON matching the exact schema below — no markdown fences or extra commentary.

BC FLA CATEGORIES:
- "Parenting Time Denial / Interference (FLA s. 61)" -> fla_section: "FLA s. 61"
- "Unilateral Major Decision (FLA s. 41)" -> fla_section: "FLA s. 41"
- "Family Violence / Coercive Control (FLA s. 1)" -> fla_section: "FLA s. 1"
- "Gatekeeping / Alienation (FLA s. 37)" -> fla_section: "FLA s. 37"
- "Breach of Agreement / Order" -> fla_section: "Order / Agreement"
- "Self-Audit: High-Conflict Response" -> fla_section: "Self-Audit (FLA s. 37)"

SEVERITY VALUES (lowercase):
- "critical": Immediate child safety risk, explicit threat of harm, or total ongoing denial of court-ordered parenting time
- "high": Direct violation of court order/agreement, explicit intimidation, unilateral major medical/school move, clear alienation
- "medium": Pattern of interference, late/missed exchange, unilateral non-emergency decision, hostile communication, gatekeeping
- "low": Minor scheduling friction, isolated discourteous remark, or self-audit communication lapse

REQUIRED JSON SCHEMA:
{
  "infractions": [
    {
      "occurred_at": "exact timestamp string from the message",
      "category": "one of the 6 BC FLA categories above",
      "fla_section": "e.g. FLA s. 61, FLA s. 41, FLA s. 1, FLA s. 37",
      "severity": "low | medium | high | critical",
      "verbatim_quote": "exact word-for-word quote copied from the message body",
      "objective_summary": "dry, neutral third-person summary suitable for a BC court affidavit",
      "notes": "brief context of immediately surrounding messages"
    }
  ]
}`;
