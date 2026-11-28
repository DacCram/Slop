export interface D1Result<T = unknown> {
  results: T[];
  success: boolean;
  meta?: Record<string, unknown>;
  error?: string;
}

export interface D1ExecResult {
  count: number;
  duration: number;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  all<T = unknown>(): Promise<D1Result<T>>;
  run<T = unknown>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<D1ExecResult>;
}

export interface NotesWorkerEnv {
  DB?: D1Database;
  AUTH_WORKER?: {
    fetch: (request: Request | string, init?: RequestInit) => Promise<Response>;
  };
  ASSETS?: {
    fetch: (request: Request | string) => Promise<Response>;
  };
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  STUDENT_EMAIL?: string;
  APP_MASTER_KEY?: string;
  CONVERTER_URL?: string;
  CF_VERSION_METADATA?: {
    id: string;
    tag?: string;
  };
}

export interface NotesUserSession {
  token: string;
  userId: string;
  email: string;
  createdAt: number;
  expiresAt: number;
}

export interface NotesSyncEntity {
  id: string;
  updatedAt: string;
  deleted?: boolean;
  deletedAt?: string;
  dataJson: string;
  notebookId?: string;
  sectionId?: string;
  title?: string;
  ocrText?: string;
}

export interface NotesSyncChangeset {
  notebooks: NotesSyncEntity[];
  sections: NotesSyncEntity[];
  pages: NotesSyncEntity[];
  templates: NotesSyncEntity[];
  stats: Record<string, { count: number; updatedAt: string }>;
}

export interface NotesSyncRequest {
  clientCursor: { hlc: string; wallTime: number };
  changeset: NotesSyncChangeset;
}
