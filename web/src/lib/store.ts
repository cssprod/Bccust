import type {
  AuthSession,
  CaseInput,
  CaseRecord,
  InfractionInput,
  InfractionRecord,
  MessageInput,
  MessageRecord,
} from '../types';
import { HanzoBaseClient } from './base';

const LOCAL_STORE_KEY = 'bccust_local_store_v1';

interface LocalDatabase {
  cases: CaseRecord[];
  messages: MessageRecord[];
  infractions: InfractionRecord[];
}

function makeLocalId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `local_${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function isLocalId(id: string): boolean {
  return id.startsWith('local_');
}

function readLocalDb(): LocalDatabase {
  try {
    const raw = localStorage.getItem(LOCAL_STORE_KEY);
    if (!raw) return { cases: [], messages: [], infractions: [] };
    const parsed = JSON.parse(raw) as Partial<LocalDatabase>;
    return {
      cases: Array.isArray(parsed.cases) ? parsed.cases : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      infractions: Array.isArray(parsed.infractions) ? parsed.infractions : [],
    };
  } catch {
    return { cases: [], messages: [], infractions: [] };
  }
}

function writeLocalDb(db: LocalDatabase): void {
  localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(db));
}

function makeClient(session: AuthSession | null, fetchImpl?: typeof fetch): HanzoBaseClient | null {
  if (!session?.access_token) return null;
  const envBase = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_HANZO_BASE_URL;
  return new HanzoBaseClient({
    baseUrl: envBase ?? '',
    accessToken: session.access_token,
    fetchImpl,
  });
}

export interface LocalSyncSummary {
  casesCount: number;
  messagesCount: number;
  infractionsCount: number;
  total: number;
}

export function getPendingLocalSyncSummary(): LocalSyncSummary {
  const db = readLocalDb();
  const casesCount = db.cases.filter((c) => isLocalId(c.id) || c._localOnly).length;
  const messagesCount = db.messages.filter((m) => isLocalId(m.id) || m._localOnly).length;
  const infractionsCount = db.infractions.filter((i) => isLocalId(i.id) || i._localOnly).length;
  return {
    casesCount,
    messagesCount,
    infractionsCount,
    total: casesCount + messagesCount + infractionsCount,
  };
}

export interface LoadResult<T> {
  items: T[];
  source: 'base' | 'local';
  warning?: string;
}

export async function loadCases(session: AuthSession | null): Promise<LoadResult<CaseRecord>> {
  const local = readLocalDb();
  const client = makeClient(session);
  if (!client) {
    return { items: local.cases, source: 'local' };
  }

  try {
    const remoteCases = await client.listCases();
    const localOnlyCases = local.cases.filter((c) => isLocalId(c.id));
    return { items: [...remoteCases, ...localOnlyCases], source: 'base' };
  } catch {
    return {
      items: local.cases,
      source: 'local',
      warning: 'Hanzo Base unreachable from this origin — working in offline browser storage.',
    };
  }
}

export async function saveCase(
  session: AuthSession | null,
  input: CaseInput,
  existingId?: string,
): Promise<{ record: CaseRecord; source: 'base' | 'local' }> {
  const client = makeClient(session);
  const now = new Date().toISOString();

  if (client && (!existingId || !isLocalId(existingId))) {
    try {
      const record = existingId
        ? await client.updateCase(existingId, input)
        : await client.createCase(input);
      return { record, source: 'base' };
    } catch {
      // Fall back to local storage gracefully
    }
  }

  const db = readLocalDb();
  if (existingId) {
    const idx = db.cases.findIndex((c) => c.id === existingId);
    const updated: CaseRecord = {
      ...input,
      id: existingId,
      created: idx >= 0 ? db.cases[idx].created : now,
      updated: now,
      _localOnly: true,
    };
    if (idx >= 0) db.cases[idx] = updated;
    else db.cases.unshift(updated);
    writeLocalDb(db);
    return { record: updated, source: 'local' };
  }

  const created: CaseRecord = {
    ...input,
    id: makeLocalId('case'),
    created: now,
    updated: now,
    _localOnly: true,
  };
  db.cases.unshift(created);
  writeLocalDb(db);
  return { record: created, source: 'local' };
}

export async function deleteCase(session: AuthSession | null, caseId: string): Promise<void> {
  const client = makeClient(session);
  if (client && !isLocalId(caseId)) {
    try {
      // Clean up child records first
      const [msgs, infs] = await Promise.all([
        client.listMessages(caseId).catch(() => [] as MessageRecord[]),
        client.listInfractions(caseId).catch(() => [] as InfractionRecord[]),
      ]);
      await Promise.all([
        ...msgs.map((m) => client.deleteMessage(m.id).catch(() => undefined)),
        ...infs.map((i) => client.deleteInfraction(i.id).catch(() => undefined)),
      ]);
      await client.deleteCase(caseId);
    } catch {
      // Proceed to local cleanup as well
    }
  }

  const db = readLocalDb();
  db.cases = db.cases.filter((c) => c.id !== caseId);
  db.messages = db.messages.filter((m) => m.case_id !== caseId);
  db.infractions = db.infractions.filter((i) => i.case_id !== caseId);
  writeLocalDb(db);
}

export async function loadCaseMessages(
  session: AuthSession | null,
  caseId: string,
): Promise<LoadResult<MessageRecord>> {
  const db = readLocalDb();
  const localMsgs = db.messages.filter((m) => m.case_id === caseId);
  const client = makeClient(session);

  if (!client || isLocalId(caseId)) {
    return { items: localMsgs, source: 'local' };
  }

  try {
    const remote = await client.listMessages(caseId);
    return { items: remote, source: 'base' };
  } catch {
    return { items: localMsgs, source: 'local' };
  }
}

export async function saveMessagesBatch(
  session: AuthSession | null,
  caseId: string,
  inputs: MessageInput[],
  replaceExisting: boolean,
): Promise<{ items: MessageRecord[]; source: 'base' | 'local' }> {
  const client = makeClient(session);

  if (client && !isLocalId(caseId)) {
    try {
      if (replaceExisting) {
        const existing = await client.listMessages(caseId);
        for (const m of existing) {
          await client.deleteMessage(m.id);
        }
      }
      const created: MessageRecord[] = [];
      for (const item of inputs) {
        created.push(await client.createMessage({ ...item, case_id: caseId }));
      }
      const all = replaceExisting ? created : await client.listMessages(caseId);
      return { items: all, source: 'base' };
    } catch {
      // Fallback to local storage
    }
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  if (replaceExisting) {
    db.messages = db.messages.filter((m) => m.case_id !== caseId);
  }
  const created: MessageRecord[] = inputs.map((item) => ({
    ...item,
    case_id: caseId,
    id: makeLocalId('msg'),
    created: now,
    updated: now,
    _localOnly: true,
  }));
  db.messages.push(...created);
  writeLocalDb(db);
  return {
    items: db.messages.filter((m) => m.case_id === caseId),
    source: 'local',
  };
}

export async function clearCaseMessages(session: AuthSession | null, caseId: string): Promise<void> {
  const client = makeClient(session);
  if (client && !isLocalId(caseId)) {
    try {
      const existing = await client.listMessages(caseId);
      await Promise.all(existing.map((m) => client.deleteMessage(m.id)));
    } catch {
      // ignore
    }
  }
  const db = readLocalDb();
  db.messages = db.messages.filter((m) => m.case_id !== caseId);
  writeLocalDb(db);
}

export async function loadCaseInfractions(
  session: AuthSession | null,
  caseId: string,
): Promise<LoadResult<InfractionRecord>> {
  const db = readLocalDb();
  const localInfs = db.infractions.filter((i) => i.case_id === caseId);
  const client = makeClient(session);

  if (!client || isLocalId(caseId)) {
    return { items: localInfs, source: 'local' };
  }

  try {
    const remote = await client.listInfractions(caseId);
    return { items: remote, source: 'base' };
  } catch {
    return { items: localInfs, source: 'local' };
  }
}

export async function saveInfractionsBatch(
  session: AuthSession | null,
  caseId: string,
  inputs: InfractionInput[],
  replaceExisting: boolean,
): Promise<{ items: InfractionRecord[]; source: 'base' | 'local' }> {
  const client = makeClient(session);

  if (client && !isLocalId(caseId)) {
    try {
      if (replaceExisting) {
        const existing = await client.listInfractions(caseId);
        for (const inf of existing) {
          await client.deleteInfraction(inf.id);
        }
      }
      const created: InfractionRecord[] = [];
      for (const item of inputs) {
        created.push(await client.createInfraction({ ...item, case_id: caseId }));
      }
      const all = replaceExisting ? created : await client.listInfractions(caseId);
      return { items: all, source: 'base' };
    } catch {
      // Fallback to local
    }
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  if (replaceExisting) {
    db.infractions = db.infractions.filter((i) => i.case_id !== caseId);
  }
  const created: InfractionRecord[] = inputs.map((item) => ({
    ...item,
    case_id: caseId,
    id: makeLocalId('inf'),
    created: now,
    updated: now,
    _localOnly: true,
  }));
  db.infractions.push(...created);
  writeLocalDb(db);
  return {
    items: db.infractions.filter((i) => i.case_id === caseId),
    source: 'local',
  };
}

export async function createInfraction(
  session: AuthSession | null,
  input: InfractionInput,
): Promise<InfractionRecord> {
  const client = makeClient(session);
  if (client && !isLocalId(input.case_id)) {
    try {
      return await client.createInfraction(input);
    } catch {
      // fallback
    }
  }
  const db = readLocalDb();
  const now = new Date().toISOString();
  const rec: InfractionRecord = {
    ...input,
    id: makeLocalId('inf'),
    created: now,
    updated: now,
    _localOnly: true,
  };
  db.infractions.push(rec);
  writeLocalDb(db);
  return rec;
}

export async function updateInfraction(
  session: AuthSession | null,
  id: string,
  patch: Partial<InfractionInput>,
): Promise<InfractionRecord> {
  const client = makeClient(session);
  if (client && !isLocalId(id)) {
    try {
      return await client.updateInfraction(id, patch);
    } catch {
      // fallback
    }
  }
  const db = readLocalDb();
  const idx = db.infractions.findIndex((i) => i.id === id);
  if (idx === -1) {
    throw new Error('Exhibit record not found in local store.');
  }
  const updated: InfractionRecord = {
    ...db.infractions[idx],
    ...patch,
    updated: new Date().toISOString(),
  };
  db.infractions[idx] = updated;
  writeLocalDb(db);
  return updated;
}

export async function deleteInfraction(session: AuthSession | null, id: string): Promise<void> {
  const client = makeClient(session);
  if (client && !isLocalId(id)) {
    try {
      await client.deleteInfraction(id);
    } catch {
      // ignore
    }
  }
  const db = readLocalDb();
  db.infractions = db.infractions.filter((i) => i.id !== id);
  writeLocalDb(db);
}

/**
 * 1-click sync of all local-only cases, messages, and infractions into Hanzo Base
 * once the user signs in with Hanzo IAM.
 */
export async function syncLocalToBase(
  session: AuthSession,
  fetchImpl?: typeof fetch,
): Promise<{ syncedCases: number; syncedMessages: number; syncedInfractions: number; idMap: Record<string, string> }> {
  const client = makeClient(session, fetchImpl);
  if (!client) {
    throw new Error('Sign in with Hanzo IAM before syncing to Hanzo Base.');
  }

  const db = readLocalDb();
  const idMap: Record<string, string> = {};
  const syncedMsgIds = new Set<string>();
  const syncedInfIds = new Set<string>();
  let syncedCases = 0;
  let syncedMessages = 0;
  let syncedInfractions = 0;

  try {
    const localCases = db.cases.filter((c) => isLocalId(c.id) || c._localOnly);
    for (const c of localCases) {
      const remoteCase = await client.createCase({
        case_name: c.case_name,
        court: c.court,
        file_number: c.file_number,
        applicant_name: c.applicant_name,
        respondent_name: c.respondent_name,
        child_name: c.child_name,
        anonymize: c.anonymize,
        notes: c.notes,
      });
      idMap[c.id] = remoteCase.id;
      syncedCases++;
    }

    const localMsgs = db.messages.filter((m) => isLocalId(m.id) || m._localOnly);
    for (const m of localMsgs) {
      const targetCaseId = idMap[m.case_id] ?? m.case_id;
      if (isLocalId(targetCaseId)) continue;
      await client.createMessage({
        case_id: targetCaseId,
        timestamp_str: m.timestamp_str,
        sender: m.sender,
        body: m.body,
        source_format: m.source_format,
        source_file: m.source_file,
      });
      syncedMsgIds.add(m.id);
      syncedMessages++;
    }

    const localInfs = db.infractions.filter((i) => isLocalId(i.id) || i._localOnly);
    for (const inf of localInfs) {
      const targetCaseId = idMap[inf.case_id] ?? inf.case_id;
      if (isLocalId(targetCaseId)) continue;
      await client.createInfraction({
        case_id: targetCaseId,
        occurred_at: inf.occurred_at,
        category: inf.category,
        fla_section: inf.fla_section,
        severity: inf.severity,
        verbatim_quote: inf.verbatim_quote,
        objective_summary: inf.objective_summary,
        exhibit_label: inf.exhibit_label,
        verified: inf.verified,
        notes: inf.notes,
      });
      syncedInfIds.add(inf.id);
      syncedInfractions++;
    }
  } finally {
    // Persist progress cleanly even if a later record failed mid-sync
    db.cases = db.cases.filter((c) => !idMap[c.id]);
    db.messages = db.messages
      .filter((m) => !syncedMsgIds.has(m.id))
      .map((m) => (idMap[m.case_id] ? { ...m, case_id: idMap[m.case_id] } : m));
    db.infractions = db.infractions
      .filter((i) => !syncedInfIds.has(i.id))
      .map((i) => (idMap[i.case_id] ? { ...i, case_id: idMap[i.case_id] } : i));
    writeLocalDb(db);
  }

  return { syncedCases, syncedMessages, syncedInfractions, idMap };
}
