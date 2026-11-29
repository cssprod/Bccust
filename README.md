# BC Parenting Log

Privacy-first evidence log for British Columbia family law custody matters under the **BC Family Law Act** (ss. 1, 37, 41, 61). Redact real names client-side, parse iMessage/WhatsApp/SMS/CSV threads, analyze conversations against BC statutory categories, verify quotes against original screenshots, and export court-ready exhibit packages (PDF, Print Brief, CSV, Excel TSV, JSON).

Available in two modes:
1. **Hosted Hanzo-Native Web App** — `https://cssprod-bccust.hanzo.app` (backed by **Hanzo IAM**, **Hanzo Base**, and **Hanzo AI**, plus optional air-gapped **Local Ollama** and offline **Rule-Based Pre-Scan**).
2. **100% Offline Desktop App (Python / Streamlit + Ollama)** — runs entirely on your own machine under `bc_custody_log/`.

---

## Option 1: Hosted Web App (`web/` → `https://cssprod-bccust.hanzo.app`)

### Key Features
- **Client-Side PII Anonymizer**: Redacts Applicant, Respondent, and Child names to `[Applicant]`, `[Respondent]`, and `[Child]` in the browser *before* any AI analysis or export.
- **Hanzo IAM OIDC PKCE Sign-In**: Secure browser OAuth2 PKCE (`S256`) login (`client_id: mvee85560-apps`, callback `/auth/callback`).
- **Hanzo Base Cloud Persistence + Offline Fallback**:
  - Persists cases, parsed messages, and verified exhibits to Hanzo Base collections (`bccust_cases`, `bccust_messages`, `bccust_infractions`) via same-origin `/v1/base/collections/{name}/records`.
  - Works offline in `localStorage` when signed out, with **1-click sync to Hanzo Base** upon sign-in.
- **5-Step Court Evidence Workflow**:
  1. **Case Setup**: Manage multiple BC Provincial or BC Supreme Court matters, file numbers, and PII redaction rules.
  2. **Message Import & Parser**: Paste or upload `.txt`/`.csv` exports (WhatsApp 12h/24h, iMessage, SMS, ISO logs, RFC 4180 CSV), or click **Load Sample Custody Thread** for an instant demo.
  3. **BC FLA Analysis**: Choose **Hanzo AI (`enso-auto`)**, **Local Ollama (`http://127.0.0.1:11434/api/chat`)**, or instant **Rule-Based Pre-Scan (Offline)**. All quotes are verified verbatim against source messages.
  4. **Review & Verify Evidence Table**: Inline edit exhibit labels (`Exhibit A`, `Exhibit B`, …), FLA sections, severity (`low`, `medium`, `high`, `critical`), verbatim quotes, neutral affidavit summaries, notes, and screenshot verification status.
  5. **Court-Ready Exhibit Export**: Client-side downloadable **Court Exhibit PDF**, print-ready Court Brief (`@media print`), **RFC 4180 CSV**, **Excel-compatible TSV**, and structured **JSON**.

### Web Local Development & Build
```bash
cd web
npm install

# Run dev server
npm run dev

# Type-check & unit tests (parser, anonymizer, analyzer, exporter, Base/IAM, sync)
npm run typecheck
npm test

# Production static bundle (emits dist/index.html, dist/auth/callback/index.html, dist/404.html)
npm run build
```

---

## Option 2: 100% Offline Python / Streamlit + Ollama App (`bc_custody_log/`)

```bash
# 1. Install Python dependencies
pip install -r requirements.txt

# 2. Install Ollama (https://ollama.com) and pull a model
ollama pull llama3.1:8b

# 3. Start Ollama
ollama serve

# 4. Run the Streamlit app
cd bc_custody_log
streamlit run app.py
```

Open `http://localhost:8501`.

### Run Python Unit Tests
```bash
# Using uv (no global install needed)
uv run --with pytest --with reportlab --with openpyxl --with pandas pytest -v tests/test_parser_and_exporter.py

# Or with unittest in an environment with requirements.txt installed
python3 -m unittest -v tests/test_parser_and_exporter.py
```

---

## Privacy & Security
- **Client-Side Redaction First**: Real party and child names are redacted locally before chunks leave the browser for AI analysis.
- **Air-Gapped Options**: Use Local Ollama (`OLLAMA_ORIGINS="*" ollama serve` when connecting from the web UI) or the built-in browser Rule-Based Pre-Scan / Python Streamlit app so no message content ever leaves your machine.
- **Verbatim Quote Verification**: Candidate AI findings whose quotes do not exist in the source text are automatically filtered out.

## Legal Disclaimer

This tool organizes communication records for informational and clerical preparation only. It does not provide legal advice, and users must retain original unedited device screenshots to authenticate evidence for BC Provincial or Supreme Court.
