import { describe, expect, it } from 'vitest';
import {
  anonymizeMessages,
  anonymizeText,
  buildRedactionRules,
  countRedactions,
} from '../lib/anonymizer';

describe('client-side PII anonymizer', () => {
  it('redacts full names, first/last tokens, possessives, and preserves unrelated words', () => {
    const rules = buildRedactionRules({
      applicantName: 'Alex Chen',
      respondentName: 'Jordan Taylor',
      childName: 'Maya',
    });

    const input =
      "Alex Chen asked Jordan if Maya's school at Mayfield notified alex about Taylor's clinic change.";
    const output = anonymizeText(input, rules);

    expect(output).toBe(
      "[Applicant] asked [Respondent] if [Child]'s school at Mayfield notified [Applicant] about [Respondent]'s clinic change.",
    );
    expect(output).not.toContain('Alex');
    expect(output).not.toContain('Jordan');
    expect(output).not.toContain('Maya');
    expect(output).toContain('Mayfield');
  });

  it('supports multiple comma-separated child names with distinct tokens', () => {
    const rules = buildRedactionRules({
      applicantName: 'Sam',
      respondentName: 'Pat',
      childName: 'Maya, Liam',
    });

    const output = anonymizeText('Sam dropped Maya and Liam with Pat.', rules);
    expect(output).toBe('[Applicant] dropped [Child 1] and [Child 2] with [Respondent].');
  });

  it('anonymizes message sender and body arrays and counts redactions accurately', () => {
    const rules = buildRedactionRules({
      applicantName: 'Alex Chen',
      respondentName: 'Jordan Taylor',
      childName: 'Maya',
    });

    const msgs = [
      { sender: 'Jordan Taylor', body: 'Maya is not going with Alex Chen today.' },
    ];
    const anonymized = anonymizeMessages(msgs, rules);

    expect(anonymized[0].sender).toBe('[Respondent]');
    expect(anonymized[0].body).toBe('[Child] is not going with [Applicant] today.');
    expect(countRedactions(`${msgs[0].sender} ${msgs[0].body}`, rules)).toBe(3);
  });
});
