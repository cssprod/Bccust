import { describe, expect, it } from 'vitest';
import {
  chunkMessages,
  formatChunkForLlm,
  parseCsvMessages,
  parseMessages,
} from '../lib/parser';
import { SAMPLE_CUSTODY_THREAD } from '../data/sampleThread';

describe('message parser', () => {
  it('parses WhatsApp bracketed 24h [DD/MM/YYYY, HH:MM:SS] with BOM/LTR marks', () => {
    const raw =
      '\ufeff[15/01/2026, 14:30:45] Jordan: \u200eMaya is staying with me.\n' +
      '[15/01/2026, 14:35:00] Alex: That is my scheduled weekend.';
    const msgs = parseMessages(raw);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].source_format).toBe('whatsapp');
    expect(msgs[0].timestamp_str).toBe('2026-01-15 02:30 PM');
    expect(msgs[0].sender).toBe('Jordan');
    expect(msgs[0].body).toBe('Maya is staying with me.');
    expect(msgs[1].timestamp_str).toBe('2026-01-15 02:35 PM');
  });

  it('parses WhatsApp Android 24h MM/DD/YY, HH:MM - Sender: text', () => {
    const raw =
      '01/15/26, 14:30 - Jordan: Not happening.\n' +
      '01/15/26, 14:45 - Alex: Please confirm pickup.';
    const msgs = parseMessages(raw);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].source_format).toBe('whatsapp');
    expect(msgs[0].timestamp_str).toBe('2026-01-15 02:30 PM');
    expect(msgs[1].timestamp_str).toBe('2026-01-15 02:45 PM');
  });

  it('parses iMessage 12h, SMS month-name, ISO generic, and multi-line continuations', () => {
    const raw = [
      'Jan 16, 2026 9:15 AM - Jordan: Third message',
      '1/15/26, 2:30 PM - Alex: First message',
      'Continued on line two.',
      '2026-01-15 16:00:00 - Jordan: Second message',
    ].join('\n');

    const msgs = parseMessages(raw);
    expect(msgs).toHaveLength(3);
    expect(msgs[0].body).toBe('First message\nContinued on line two.');
    expect(msgs[1].source_format).toBe('iso');
    expect(msgs[2].source_format).toBe('sms');
  });

  it('parses RFC 4180 CSV exports with quoted commas and embedded newlines', () => {
    const csv = [
      'Timestamp,Sender,Message',
      '"2026-01-15 14:30:00","Jordan","No, you cannot pick her up.\nWe have plans."',
      '"2026-01-15 14:35:00","Alex","Per order, Friday 5 PM is my time."',
    ].join('\r\n');

    const msgs = parseCsvMessages(csv);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].source_format).toBe('csv');
    expect(msgs[0].body).toBe('No, you cannot pick her up.\nWe have plans.');
    expect(msgs[1].sender).toBe('Alex');
  });

  it('parses the built-in 12-message sample custody thread chronologically', () => {
    const msgs = parseMessages(SAMPLE_CUSTODY_THREAD);
    expect(msgs).toHaveLength(12);
    expect(msgs[0].sender).toBe('Alex Chen');
    expect(msgs[11].sender).toBe('Jordan Taylor');
  });

  it('chunks messages with overlap and formats chunks for LLM prompts', () => {
    const msgs = Array.from({ length: 12 }, (_, i) => ({
      timestamp_str: `2026-01-15 10:${String(i).padStart(2, '0')} AM`,
      sender: i % 2 === 0 ? '[Applicant]' : '[Respondent]',
      body: `Message ${i}`,
    }));
    const chunks = chunkMessages(msgs, 5, 2);
    expect(chunks).toHaveLength(4);
    expect(chunks[1][0].body).toBe('Message 3');
    const formatted = formatChunkForLlm(chunks[0]);
    expect(formatted).toContain('[2026-01-15 10:00 AM] [Applicant]: Message 0');
  });
});
