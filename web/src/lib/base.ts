import type {
  CaseInput,
  CaseRecord,
  InfractionInput,
  InfractionRecord,
  MessageInput,
  MessageRecord,
} from '../types';

export const COLLECTIONS = {
  CASES: 'bccust_cases',
  MESSAGES: 'bccust_messages',
  INFRACTIONS: 'bccust_infractions',
} as const;

export type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];

export interface ListOptions {
  filter?: string;
  sort?: string;
  page?: number;
  perPage?: number;
}

export interface ListResponse<T> {
  items: T[];
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
}

export function escapeBaseFilterValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function buildCaseIdFilter(caseId: string): string {
  return `case_id="${escapeBaseFilterValue(caseId)}"`;
}

/** Strict payload mappers matching the exact provisioned Hanzo Base schemas. */
export function toCasePayload(input: Partial<CaseInput>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (input.case_name !== undefined) out.case_name = input.case_name;
  if (input.court !== undefined) out.court = input.court;
  if (input.file_number !== undefined) out.file_number = input.file_number;
  if (input.applicant_name !== undefined) out.applicant_name = input.applicant_name;
  if (input.respondent_name !== undefined) out.respondent_name = input.respondent_name;
  if (input.child_name !== undefined) out.child_name = input.child_name;
  if (input.anonymize !== undefined) out.anonymize = Boolean(input.anonymize);
  if (input.notes !== undefined) out.notes = input.notes;
  return out;
}

export function toMessagePayload(input: Partial<MessageInput>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (input.case_id !== undefined) out.case_id = input.case_id;
  if (input.timestamp_str !== undefined) out.timestamp_str = input.timestamp_str;
  if (input.sender !== undefined) out.sender = input.sender;
  if (input.body !== undefined) out.body = input.body;
  if (input.source_format !== undefined) out.source_format = input.source_format;
  if (input.source_file !== undefined) out.source_file = input.source_file;
  return out;
}

export function toInfractionPayload(input: Partial<InfractionInput>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (input.case_id !== undefined) out.case_id = input.case_id;
  if (input.occurred_at !== undefined) out.occurred_at = input.occurred_at;
  if (input.category !== undefined) out.category = input.category;
  if (input.fla_section !== undefined) out.fla_section = input.fla_section;
  if (input.severity !== undefined) out.severity = input.severity;
  if (input.verbatim_quote !== undefined) out.verbatim_quote = input.verbatim_quote;
  if (input.objective_summary !== undefined) out.objective_summary = input.objective_summary;
  if (input.exhibit_label !== undefined) out.exhibit_label = input.exhibit_label;
  if (input.verified !== undefined) out.verified = Boolean(input.verified);
  if (input.notes !== undefined) out.notes = input.notes;
  return out;
}

export class HanzoBaseError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(message: string, status: number, body = '') {
    super(message);
    this.name = 'HanzoBaseError';
    this.status = status;
    this.body = body;
  }
}

export interface HanzoBaseClientOptions {
  /** Base origin (defaults to same-origin "" on *.hanzo.app) */
  baseUrl?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
}

export class HanzoBaseClient {
  private readonly baseUrl: string;
  private readonly accessToken?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HanzoBaseClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
    this.accessToken = options.accessToken;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private headers(hasBody = false): Record<string, string> {
    const h: Record<string, string> = { Accept: 'application/json' };
    if (hasBody) h['Content-Type'] = 'application/json';
    if (this.accessToken) h.Authorization = `Bearer ${this.accessToken}`;
    return h;
  }

  private collectionUrl(collection: CollectionName, recordId?: string): string {
    const base = `${this.baseUrl}/v1/base/collections/${collection}/records`;
    return recordId ? `${base}/${encodeURIComponent(recordId)}` : base;
  }

  private async requestJson<T>(url: string, init: RequestInit): Promise<T> {
    const res = await this.fetchImpl(url, init);
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new HanzoBaseError(
        `Hanzo Base ${init.method ?? 'GET'} ${url} failed (${res.status})`,
        res.status,
        text,
      );
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async listRecords<T>(collection: CollectionName, options: ListOptions = {}): Promise<ListResponse<T>> {
    const params = new URLSearchParams();
    params.set('page', String(options.page ?? 1));
    params.set('perPage', String(options.perPage ?? 200));
    if (options.filter) params.set('filter', options.filter);
    if (options.sort) params.set('sort', options.sort);

    const url = `${this.collectionUrl(collection)}?${params.toString()}`;
    const data = await this.requestJson<ListResponse<T> | T[]>(url, {
      method: 'GET',
      headers: this.headers(false),
    });

    if (Array.isArray(data)) {
      return {
        items: data,
        page: 1,
        perPage: data.length,
        totalItems: data.length,
        totalPages: 1,
      };
    }
    return {
      items: Array.isArray(data.items) ? data.items : [],
      page: data.page ?? 1,
      perPage: data.perPage ?? 200,
      totalItems: data.totalItems ?? (data.items?.length ?? 0),
      totalPages: data.totalPages ?? 1,
    };
  }

  async listAllRecords<T>(collection: CollectionName, options: Omit<ListOptions, 'page'> = {}): Promise<T[]> {
    const first = await this.listRecords<T>(collection, { ...options, page: 1 });
    const items = [...first.items];
    const maxPages = Math.min(first.totalPages, 25);
    for (let page = 2; page <= maxPages; page++) {
      const next = await this.listRecords<T>(collection, { ...options, page });
      items.push(...next.items);
    }
    return items;
  }

  async createRecord<T>(collection: CollectionName, payload: Record<string, unknown>): Promise<T> {
    return this.requestJson<T>(this.collectionUrl(collection), {
      method: 'POST',
      headers: this.headers(true),
      body: JSON.stringify(payload),
    });
  }

  async updateRecord<T>(
    collection: CollectionName,
    id: string,
    payload: Record<string, unknown>,
  ): Promise<T> {
    return this.requestJson<T>(this.collectionUrl(collection, id), {
      method: 'PATCH',
      headers: this.headers(true),
      body: JSON.stringify(payload),
    });
  }

  async deleteRecord(collection: CollectionName, id: string): Promise<void> {
    await this.requestJson<void>(this.collectionUrl(collection, id), {
      method: 'DELETE',
      headers: this.headers(false),
    });
  }

  // Typed convenience methods
  listCases(): Promise<CaseRecord[]> {
    return this.listAllRecords<CaseRecord>(COLLECTIONS.CASES, { sort: '-updated' });
  }

  createCase(input: CaseInput): Promise<CaseRecord> {
    return this.createRecord<CaseRecord>(COLLECTIONS.CASES, toCasePayload(input));
  }

  updateCase(id: string, input: Partial<CaseInput>): Promise<CaseRecord> {
    return this.updateRecord<CaseRecord>(COLLECTIONS.CASES, id, toCasePayload(input));
  }

  deleteCase(id: string): Promise<void> {
    return this.deleteRecord(COLLECTIONS.CASES, id);
  }

  listMessages(caseId: string): Promise<MessageRecord[]> {
    return this.listAllRecords<MessageRecord>(COLLECTIONS.MESSAGES, {
      filter: buildCaseIdFilter(caseId),
      sort: 'timestamp_str',
    });
  }

  createMessage(input: MessageInput): Promise<MessageRecord> {
    return this.createRecord<MessageRecord>(COLLECTIONS.MESSAGES, toMessagePayload(input));
  }

  deleteMessage(id: string): Promise<void> {
    return this.deleteRecord(COLLECTIONS.MESSAGES, id);
  }

  listInfractions(caseId: string): Promise<InfractionRecord[]> {
    return this.listAllRecords<InfractionRecord>(COLLECTIONS.INFRACTIONS, {
      filter: buildCaseIdFilter(caseId),
      sort: 'occurred_at',
    });
  }

  createInfraction(input: InfractionInput): Promise<InfractionRecord> {
    return this.createRecord<InfractionRecord>(COLLECTIONS.INFRACTIONS, toInfractionPayload(input));
  }

  updateInfraction(id: string, input: Partial<InfractionInput>): Promise<InfractionRecord> {
    return this.updateRecord<InfractionRecord>(COLLECTIONS.INFRACTIONS, id, toInfractionPayload(input));
  }

  deleteInfraction(id: string): Promise<void> {
    return this.deleteRecord(COLLECTIONS.INFRACTIONS, id);
  }
}
