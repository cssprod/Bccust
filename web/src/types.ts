export type CourtType = 'BC Provincial Court' | 'BC Supreme Court';

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export type AnalysisEngine = 'hanzo-ai' | 'ollama' | 'heuristic';

export type WorkflowStep = 'setup' | 'import' | 'analyze' | 'review' | 'export';

/** Matches Hanzo Base collection `bccust_cases` */
export interface CaseRecord {
  id: string;
  case_name: string;
  court: CourtType | string;
  file_number: string;
  applicant_name: string;
  respondent_name: string;
  child_name: string;
  anonymize: boolean;
  notes: string;
  created?: string;
  updated?: string;
  /** Client-only flag indicating record has not yet synced to Hanzo Base */
  _localOnly?: boolean;
}

export type CaseInput = Omit<CaseRecord, 'id' | 'created' | 'updated' | '_localOnly'>;

/** Matches Hanzo Base collection `bccust_messages` */
export interface MessageRecord {
  id: string;
  case_id: string;
  timestamp_str: string;
  sender: string;
  body: string;
  source_format: string;
  source_file: string;
  created?: string;
  updated?: string;
  _localOnly?: boolean;
}

export type MessageInput = Omit<MessageRecord, 'id' | 'created' | 'updated' | '_localOnly'>;

/** Matches Hanzo Base collection `bccust_infractions` */
export interface InfractionRecord {
  id: string;
  case_id: string;
  occurred_at: string;
  category: string;
  fla_section: string;
  severity: Severity;
  verbatim_quote: string;
  objective_summary: string;
  exhibit_label: string;
  verified: boolean;
  notes: string;
  created?: string;
  updated?: string;
  _localOnly?: boolean;
}

export type InfractionInput = Omit<InfractionRecord, 'id' | 'created' | 'updated' | '_localOnly'>;

export interface ParsedMessage {
  timestamp: Date;
  timestamp_str: string;
  sender: string;
  body: string;
  source_format: string;
  raw_line: string;
}

export interface AuthUser {
  sub: string;
  name?: string;
  email?: string;
  picture?: string;
}

export interface AuthSession {
  access_token: string;
  id_token?: string;
  refresh_token?: string;
  token_type: string;
  expires_at: number; // epoch ms
  user: AuthUser;
}

export interface AnalysisProgress {
  chunkIndex: number;
  totalChunks: number;
  status: string;
}

export interface AnalysisOutcome {
  engine: AnalysisEngine;
  model: string;
  infractions: InfractionInput[];
  totalRawCandidates: number;
  verifiedQuotesCount: number;
  droppedUnverifiedCount: number;
  anonymizedInput: boolean;
}
