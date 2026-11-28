import type { SyncChangeset, SyncCursor } from '../src/lib/sync-core/types';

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

export interface WorkerEnv {
  DB: D1Database;
  NOTES_DB?: D1Database;
  ASSETS?: {
    fetch: (request: Request | string) => Promise<Response>;
  };
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  STUDENT_EMAIL: string;
  APP_MASTER_KEY: string;
  SESSION_SECRET?: string;
  TASKS_IMPORT_TOKEN?: string;
  ALLOWED_ORIGINS?: string;
  CF_VERSION_METADATA?: {
    id: string;
    tag?: string;
  };
}

export interface UserSession {
  token: string;
  userId: string;
  email: string;
  createdAt: number;
  expiresAt: number;
}

export interface SyncApiRequest {
  clientCursor: SyncCursor;
  changeset: SyncChangeset;
}

export interface SyncApiResponse {
  serverCursor: SyncCursor;
  changeset: SyncChangeset;
}
