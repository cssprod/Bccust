import type { MessageRecord, ParsedMessage } from '../types';

const INVISIBLE_MARKS = /[\ufeff\u200e\u200f\u202a-\u202e]/g;

interface LineMatcher {
  format: string;
  regex: RegExp;
  extract: (m: RegExpMatchArray, fallbackDate: Date) => {
    timestamp: Date | null;
    sender: string;
    body: string;
  };
}

const MONTH_MAP: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

function expandYear(rawYear: number): number {
  if (rawYear >= 100) return rawYear;
  return rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear;
}

function parseTimeParts(
  hourStr: string,
  minuteStr: string,
  secondStr?: string,
  meridiem?: string,
): { hours: number; minutes: number; seconds: number } | null {
  let hours = Number(hourStr);
  const minutes = Number(minuteStr);
  const seconds = secondStr ? Number(secondStr) : 0;

  if (Number.isNaN(hours) || Number.isNaN(minutes) || Number.isNaN(seconds)) return null;
  if (minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;

  if (meridiem) {
    const m = meridiem.trim().toUpperCase();
    if (hours < 1 || hours > 12) return null;
    if (m === 'AM') {
      hours = hours === 12 ? 0 : hours;
    } else if (m === 'PM') {
      hours = hours === 12 ? 12 : hours + 12;
    } else {
      return null;
    }
  } else if (hours < 0 || hours > 23) {
    return null;
  }

  return { hours, minutes, seconds };
}

/**
 * Parse slash dates supporting both MM/DD/YY(YY) and DD/MM/YYYY.
 * When `preferDayFirst` is true (e.g. bracketed WhatsApp 24h `[DD/MM/YYYY, HH:MM:SS]`),
 * ambiguous values like 05/04/2026 are interpreted as DD/MM/YYYY; otherwise MM/DD/YYYY
 * unless the first component exceeds 12.
 */
function parseSlashDateTime(
  dateStr: string,
  timeStr: string,
  preferDayFirst = false,
): Date | null {
  const dm = dateStr.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (!dm) return null;

  const p1 = Number(dm[1]);
  const p2 = Number(dm[2]);
  const year = expandYear(Number(dm[3]));

  let month: number;
  let day: number;
  if (p1 > 12 && p2 <= 12) {
    day = p1;
    month = p2;
  } else if (p2 > 12 && p1 <= 12) {
    month = p1;
    day = p2;
  } else if (preferDayFirst) {
    day = p1;
    month = p2;
  } else {
    month = p1;
    day = p2;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const tm = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!tm) return null;

  const parts = parseTimeParts(tm[1], tm[2], tm[3], tm[4]);
  if (!parts) return null;

  const dt = new Date(year, month - 1, day, parts.hours, parts.minutes, parts.seconds);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function parseIsoDateTime(dateStr: string, timeStr: string): Date | null {
  const dm = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!dm || !tm) return null;

  const parts = parseTimeParts(tm[1], tm[2], tm[3], tm[4]);
  if (!parts) return null;

  const dt = new Date(
    Number(dm[1]),
    Number(dm[2]) - 1,
    Number(dm[3]),
    parts.hours,
    parts.minutes,
    parts.seconds,
  );
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function parseMonthNameDateTime(dateStr: string, timeStr: string): Date | null {
  const dm = dateStr.trim().match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  const tm = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!dm || !tm) return null;

  const monthIdx = MONTH_MAP[dm[1].toLowerCase()];
  if (monthIdx === undefined) return null;

  const parts = parseTimeParts(tm[1], tm[2], tm[3], tm[4]);
  if (!parts) return null;

  const dt = new Date(
    Number(dm[3]),
    monthIdx,
    Number(dm[2]),
    parts.hours,
    parts.minutes,
    parts.seconds,
  );
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function formatTimestamp(dt: Date): string {
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  const rawH = dt.getHours();
  const meridiem = rawH >= 12 ? 'PM' : 'AM';
  const hh = String(rawH % 12 || 12).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} ${meridiem}`;
}

const MATCHERS: LineMatcher[] = [
  // WhatsApp bracketed ISO: "[2026-01-15, 14:30:45] Sender: text"
  {
    format: 'whatsapp',
    regex: /^\[(\d{4}-\d{2}-\d{2}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\]\s+([^:]+):\s*(.+)$/i,
    extract: (m) => ({
      timestamp: parseIsoDateTime(m[1], m[2]),
      sender: m[3].trim(),
      body: m[4].trim(),
    }),
  },
  // WhatsApp bracketed 24h DD/MM/YYYY: "[15/01/2026, 14:30:45] Sender: text"
  {
    format: 'whatsapp',
    regex: /^\[(\d{1,2}\/\d{1,2}\/\d{4}),\s*(\d{1,2}:\d{2}:\d{2})\]\s+([^:]+):\s*(.+)$/,
    extract: (m) => ({
      timestamp: parseSlashDateTime(m[1], m[2], true),
      sender: m[3].trim(),
      body: m[4].trim(),
    }),
  },
  // WhatsApp bracketed 12h/24h general: "[1/15/24, 2:30:45 PM] Sender: text"
  {
    format: 'whatsapp',
    regex: /^\[(\d{1,2}\/\d{1,2}\/\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\]\s+([^:]+):\s*(.+)$/i,
    extract: (m) => ({
      timestamp: parseSlashDateTime(m[1], m[2], false),
      sender: m[3].trim(),
      body: m[4].trim(),
    }),
  },
  // WhatsApp / iMessage 12h dash: "1/15/24, 2:30 PM - Sender: text"
  {
    format: 'imessage',
    regex: /^(\d{1,2}\/\d{1,2}\/\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M)\s*[-–]\s*([^:]+):\s*(.+)$/i,
    extract: (m) => ({
      timestamp: parseSlashDateTime(m[1], m[2], false),
      sender: m[3].trim(),
      body: m[4].trim(),
    }),
  },
  // WhatsApp 24h dash: "01/15/24, 14:30 - Sender: text"
  {
    format: 'whatsapp',
    regex: /^(\d{1,2}\/\d{1,2}\/\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–]\s*([^:]+):\s*(.+)$/,
    extract: (m) => ({
      timestamp: parseSlashDateTime(m[1], m[2], false),
      sender: m[3].trim(),
      body: m[4].trim(),
    }),
  },
  // Generic ISO: "2026-01-15 14:30:00 - Sender: text" or "2026-01-15 14:30 - Sender: text"
  {
    format: 'iso',
    regex: /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\s*[-–]\s*([^:]+):\s*(.+)$/i,
    extract: (m) => ({
      timestamp: parseIsoDateTime(m[1], m[2]),
      sender: m[3].trim(),
      body: m[4].trim(),
    }),
  },
  // SMS month name: "Jan 15, 2026 2:30 PM - Sender: text"
  {
    format: 'sms',
    regex: /^([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M)\s*[-–]\s*([^:]+):\s*(.+)$/i,
    extract: (m) => ({
      timestamp: parseMonthNameDateTime(m[1], m[2]),
      sender: m[3].trim(),
      body: m[4].trim(),
    }),
  },
  // Simple time-only: "Sender (2:30 PM): text"
  {
    format: 'generic',
    regex: /^([^(]+?)\s*\((\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M)\):\s*(.+)$/i,
    extract: (m, fallbackDate) => {
      const tm = m[2].trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
      const parts = tm ? parseTimeParts(tm[1], tm[2], tm[3], tm[4]) : null;
      const timestamp = parts
        ? new Date(
            fallbackDate.getFullYear(),
            fallbackDate.getMonth(),
            fallbackDate.getDate(),
            parts.hours,
            parts.minutes,
            parts.seconds,
          )
        : null;
      return { timestamp, sender: m[1].trim(), body: m[3].trim() };
    },
  },
];

/** RFC 4180 CSV parser handling quoted fields, embedded commas, and newlines. */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const text = csvText.replace(/^\ufeff/, '');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function tryParseFlexibleDate(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return null;

  const iso = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)$/i);
  if (iso) return parseIsoDateTime(iso[1], iso[2]);

  const slash = s.match(/^(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)$/i);
  if (slash) return parseSlashDateTime(slash[1], slash[2], false);

  const month = s.match(/^([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M)$/i);
  if (month) return parseMonthNameDateTime(month[1], month[2]);

  const native = new Date(s);
  return Number.isNaN(native.getTime()) ? null : native;
}

/**
 * Parse CSV message exports (e.g. iMazing, SMS Backup & Restore, generic date/sender/message CSVs).
 */
export function parseCsvMessages(csvText: string): ParsedMessage[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const findCol = (candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const tsCol = findCol(['timestamp', 'date', 'time', 'sent']);
  const senderCol = findCol(['sender', 'from', 'author', 'contact', 'name']);
  const bodyCol = findCol(['body', 'message', 'text', 'content']);

  if (bodyCol === -1 || (senderCol === -1 && tsCol === -1)) {
    return [];
  }

  const parsed: ParsedMessage[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const body = (r[bodyCol] ?? '').trim();
    if (!body) continue;
    const sender = senderCol >= 0 ? (r[senderCol] ?? 'Unknown').trim() || 'Unknown' : 'Unknown';
    const rawTs = tsCol >= 0 ? (r[tsCol] ?? '').trim() : '';
    const dt = tryParseFlexibleDate(rawTs) ?? new Date(2000, 0, 1, 0, i);
    parsed.push({
      timestamp: dt,
      timestamp_str: rawTs ? (tryParseFlexibleDate(rawTs) ? formatTimestamp(dt) : rawTs) : formatTimestamp(dt),
      sender,
      body,
      source_format: 'csv',
      raw_line: r.join(','),
    });
  }

  parsed.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  return parsed;
}

/**
 * Parse raw conversation text (iMessage, WhatsApp 12h/24h, SMS, ISO, generic, or CSV)
 * into chronologically sorted ParsedMessage records.
 */
export function parseMessages(
  rawText: string,
  options?: { filename?: string; fallbackDate?: Date },
): ParsedMessage[] {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const isCsvFile = options?.filename?.toLowerCase().endsWith('.csv');
  if (isCsvFile) {
    const csvParsed = parseCsvMessages(cleaned);
    if (csvParsed.length > 0) return csvParsed;
  }

  const fallbackDate = options?.fallbackDate ?? new Date();
  const lines = cleaned.split('\n');
  const messages: ParsedMessage[] = [];
  let current: ParsedMessage | null = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(INVISIBLE_MARKS, '').trimEnd();
    if (!line.trim()) continue;

    let matched = false;
    for (const matcher of MATCHERS) {
      const m = line.match(matcher.regex);
      if (m) {
        const extracted = matcher.extract(m, fallbackDate);
        if (extracted.timestamp && extracted.sender && extracted.body) {
          current = {
            timestamp: extracted.timestamp,
            timestamp_str: formatTimestamp(extracted.timestamp),
            sender: extracted.sender,
            body: extracted.body,
            source_format: matcher.format,
            raw_line: line,
          };
          messages.push(current);
          matched = true;
          break;
        }
      }
    }

    if (!matched && current) {
      current.body += `\n${line}`;
      current.raw_line += `\n${line}`;
    }
  }

  // If line patterns found nothing, try CSV auto-detection for pasted CSV text
  if (messages.length === 0) {
    const csvParsed = parseCsvMessages(cleaned);
    if (csvParsed.length > 0) return csvParsed;
  }

  messages.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  return messages;
}

/** Split messages into overlapping chunks for bounded LLM context windows. */
export function chunkMessages<T>(messages: T[], chunkSize = 40, overlap = 5): T[][] {
  if (messages.length === 0) return [];
  if (messages.length <= chunkSize) return [messages];

  const step = Math.max(1, chunkSize - overlap);
  const chunks: T[][] = [];
  for (let i = 0; i < messages.length; i += step) {
    chunks.push(messages.slice(i, i + chunkSize));
    if (i + chunkSize >= messages.length) break;
  }
  return chunks;
}

export function formatChunkForLlm(
  messages: Array<Pick<MessageRecord, 'timestamp_str' | 'sender' | 'body'>>,
): string {
  return messages.map((m) => `[${m.timestamp_str}] ${m.sender}: ${m.body}`).join('\n');
}
