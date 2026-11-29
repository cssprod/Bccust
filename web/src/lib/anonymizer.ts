import type { CaseRecord, MessageRecord } from '../types';

export interface RedactionRule {
  source: string;
  replacement: string;
}

export interface AnonymizerConfig {
  applicantName?: string;
  respondentName?: string;
  childName?: string; // Supports comma-separated names, e.g. "Maya, Liam"
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build deterministic client-side PII redaction rules sorted longest-first
 * so full names ("Alex Chen") are replaced before first-name tokens ("Alex").
 */
export function buildRedactionRules(config: AnonymizerConfig): RedactionRule[] {
  const seen = new Map<string, string>();

  const addNameVariants = (rawName: string | undefined, token: string) => {
    if (!rawName) return;
    const trimmed = rawName.trim();
    if (!trimmed) return;
    seen.set(trimmed.toLowerCase(), `${trimmed}\0${token}`);

    // Also redact individual name parts >= 2 characters (e.g. first & last name)
    const parts = trimmed.split(/\s+/).filter((p) => p.length >= 2);
    if (parts.length > 1) {
      for (const part of parts) {
        const key = part.toLowerCase();
        if (!seen.has(key)) {
          seen.set(key, `${part}\0${token}`);
        }
      }
    }
  };

  addNameVariants(config.applicantName, '[Applicant]');
  addNameVariants(config.respondentName, '[Respondent]');

  if (config.childName) {
    const childNames = config.childName
      .split(/[,;&]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (childNames.length === 1) {
      addNameVariants(childNames[0], '[Child]');
    } else {
      childNames.forEach((child, idx) => {
        addNameVariants(child, `[Child ${idx + 1}]`);
      });
    }
  }

  return Array.from(seen.values())
    .map((packed) => {
      const [source, replacement] = packed.split('\0');
      return { source, replacement };
    })
    .sort((a, b) => b.source.length - a.source.length);
}

export function rulesFromCase(caseRecord: Pick<CaseRecord, 'applicant_name' | 'respondent_name' | 'child_name'>): RedactionRule[] {
  return buildRedactionRules({
    applicantName: caseRecord.applicant_name,
    respondentName: caseRecord.respondent_name,
    childName: caseRecord.child_name,
  });
}

/**
 * Redact PII names on Unicode word boundaries, preserving possessives
 * (e.g., "Maya's backpack" -> "[Child]'s backpack") and leaving unrelated substrings untouched.
 */
export function anonymizeText(text: string, rules: RedactionRule[]): string {
  if (!text || rules.length === 0) return text;
  let result = text;
  for (const rule of rules) {
    if (!rule.source) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(rule.source)}(?![\\p{L}\\p{N}_])`, 'giu');
    result = result.replace(re, rule.replacement);
  }
  return result;
}

export function countRedactions(text: string, rules: RedactionRule[]): number {
  if (!text || rules.length === 0) return 0;
  let count = 0;
  let working = text;
  for (const rule of rules) {
    if (!rule.source) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(rule.source)}(?![\\p{L}\\p{N}_])`, 'giu');
    const matches = working.match(re);
    if (matches) {
      count += matches.length;
      working = working.replace(re, rule.replacement);
    }
  }
  return count;
}

export function anonymizeMessages<T extends Pick<MessageRecord, 'sender' | 'body'>>(
  messages: T[],
  rules: RedactionRule[],
): T[] {
  if (rules.length === 0) return messages;
  return messages.map((msg) => ({
    ...msg,
    sender: anonymizeText(msg.sender, rules),
    body: anonymizeText(msg.body, rules),
  }));
}
