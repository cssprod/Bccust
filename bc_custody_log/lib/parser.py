"""
Text message parser for various export formats (iMessage, WhatsApp, SMS, generic).
Extracts: timestamp, sender, message body.
"""
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Dict, List, Optional


@dataclass
class Message:
    timestamp: datetime
    sender: str
    body: str
    raw_line: str


# Invisible directional / BOM marks commonly present in WhatsApp exports
_INVISIBLE_MARKS = re.compile(r'[\ufeff\u200e\u200f\u202a-\u202e]')

# Common timestamp patterns
PATTERNS = [
    # iMessage / WhatsApp 12-hour dash: "1/15/24, 2:30 PM - John: Hello"
    re.compile(r'^(\d{1,2}/\d{1,2}/\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M)\s*-\s*([^:]+):\s*(.+)$', re.IGNORECASE),
    # WhatsApp 24-hour dash: "01/15/24, 14:30 - John: Hello"
    re.compile(r'^(\d{1,2}/\d{1,2}/\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*-\s*([^:]+):\s*(.+)$'),
    # WhatsApp bracketed 12-hour: "[1/15/24, 2:30:45 PM] John: Hello"
    re.compile(r'^\[(\d{1,2}/\d{1,2}/\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M)\]\s*([^:]+):\s*(.+)$', re.IGNORECASE),
    # WhatsApp bracketed 24-hour: "[15/01/2024, 14:30:45] John: Hello"
    re.compile(r'^\[(\d{1,2}/\d{1,2}/\d{2,4}),\s*(\d{1,2}:\d{2}(?::\d{2})?)\]\s*([^:]+):\s*(.+)$'),
    # Generic ISO: "2024-01-15 14:30:00 - John: Hello" or "2024-01-15 14:30 - John: Hello"
    re.compile(r'^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*-\s*([^:]+):\s*(.+)$'),
    # SMS: "Jan 15, 2024 2:30 PM - John: Hello"
    re.compile(r'^([A-Za-z]{3}\s+\d{1,2},\s+\d{4}),?\s+(\d{1,2}:\d{2}\s*[AP]M)\s*-\s*([^:]+):\s*(.+)$', re.IGNORECASE),
    # Simple: "John (2:30 PM): Hello"
    re.compile(r'^([^(]+)\s*\((\d{1,2}:\d{2}\s*[AP]M)\):\s*(.+)$', re.IGNORECASE),
]


def anonymize_text(text: str, aliases: Optional[Dict[str, str]] = None) -> str:
    """Redact real names case-insensitively on word boundaries (longest match first)."""
    if not text or not aliases:
        return text

    result = text
    # Sort longest names first so full names replace before first-name substrings
    items = sorted(
        ((k.strip(), v) for k, v in aliases.items() if k and k.strip()),
        key=lambda kv: len(kv[0]),
        reverse=True,
    )
    for real_name, replacement in items:
        pattern = re.compile(r'(?<!\w)' + re.escape(real_name) + r'(?!\w)', re.IGNORECASE)
        result = pattern.sub(replacement, result)
    return result


def parse_timestamp(date_str: str, time_str: str) -> Optional[datetime]:
    """Try multiple timestamp formats (12h/24h, MM/DD and DD/MM, ISO, month name)."""
    formats = [
        "%m/%d/%y %I:%M %p",
        "%m/%d/%Y %I:%M %p",
        "%m/%d/%y %I:%M:%S %p",
        "%m/%d/%Y %I:%M:%S %p",
        "%m/%d/%y %H:%M",
        "%m/%d/%Y %H:%M",
        "%m/%d/%y %H:%M:%S",
        "%m/%d/%Y %H:%M:%S",
        "%d/%m/%Y %H:%M:%S",
        "%d/%m/%y %H:%M:%S",
        "%d/%m/%Y %H:%M",
        "%d/%m/%y %H:%M",
        "%d/%m/%Y %I:%M:%S %p",
        "%d/%m/%y %I:%M:%S %p",
        "%d/%m/%Y %I:%M %p",
        "%d/%m/%y %I:%M %p",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%b %d, %Y %I:%M %p",
    ]
    normalized_time = re.sub(r'\s+', ' ', time_str.strip()).upper()
    combined = f"{date_str.strip()} {normalized_time}"
    for fmt in formats:
        try:
            return datetime.strptime(combined, fmt)
        except ValueError:
            continue
    return None


def parse_messages(text: str, sender_aliases: Optional[Dict[str, str]] = None) -> List[Message]:
    """
    Parse raw text into Message objects.
    sender_aliases: optional dict to redact names in both sender and message bodies
    (e.g., {"Sarah": "[Respondent]", "Maya": "[Child]"}).
    """
    messages: List[Message] = []
    lines = text.strip().split('\n')
    current_msg = None

    for line in lines:
        line = _INVISIBLE_MARKS.sub('', line).rstrip()
        if not line:
            continue

        parsed = False
        for pattern in PATTERNS:
            match = pattern.match(line)
            if match:
                groups = match.groups()
                if len(groups) == 4:
                    date_str, time_str, sender, body = groups
                    timestamp = parse_timestamp(date_str, time_str)
                elif len(groups) == 3:
                    sender, time_str, body = groups
                    # Assume today's date for time-only formats
                    timestamp = parse_timestamp(datetime.now().strftime("%m/%d/%y"), time_str)
                else:
                    continue

                if timestamp and sender and body:
                    sender = sender.strip()
                    body_text = body.strip()
                    if sender_aliases:
                        sender = anonymize_text(sender, sender_aliases)
                        body_text = anonymize_text(body_text, sender_aliases)
                    current_msg = Message(
                        timestamp=timestamp,
                        sender=sender,
                        body=body_text,
                        raw_line=line
                    )
                    messages.append(current_msg)
                    parsed = True
                    break

        # Continuation line (multi-line message)
        if not parsed and current_msg:
            cont = anonymize_text(line, sender_aliases) if sender_aliases else line
            current_msg.body += "\n" + cont
            current_msg.raw_line += "\n" + line

    # Sort by timestamp
    messages.sort(key=lambda m: m.timestamp)
    return messages


def chunk_messages(messages: List[Message], chunk_size: int = 50, overlap: int = 5) -> List[List[Message]]:
    """Split messages into overlapping chunks for LLM processing."""
    if not messages:
        return []
    if len(messages) <= chunk_size:
        return [messages]

    step = max(1, chunk_size - overlap)
    chunks = []
    for i in range(0, len(messages), step):
        chunk = messages[i:i + chunk_size]
        chunks.append(chunk)
        if i + chunk_size >= len(messages):
            break
    return chunks


def format_chunk_for_llm(messages: List[Message]) -> str:
    """Format a chunk of messages for LLM analysis."""
    lines = []
    for msg in messages:
        ts = msg.timestamp.strftime("%Y-%m-%d %I:%M %p")
        lines.append(f"[{ts}] {msg.sender}: {msg.body}")
    return "\n".join(lines)
