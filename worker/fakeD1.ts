import type { D1Database, D1ExecResult, D1PreparedStatement, D1Result } from './types';

interface TableRow {
  [col: string]: unknown;
}

export class FakeD1Database implements D1Database {
  public tables: Map<string, Map<string, TableRow>> = new Map();

  constructor() {
    this.tables.set('user_sessions', new Map());
    this.tables.set('user_meta', new Map());
    this.tables.set('folders', new Map());
    this.tables.set('decks', new Map());
    this.tables.set('cards', new Map());
    this.tables.set('review_logs', new Map());
    this.tables.set('stats', new Map());
  }

  prepare(query: string): D1PreparedStatement {
    return new FakePreparedStatement(this, query);
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const results: D1Result<T>[] = [];
    for (const stmt of statements) {
      results.push(await stmt.run<T>());
    }
    return results;
  }

  async exec(_query: string): Promise<D1ExecResult> {
    return { count: 0, duration: 1 };
  }
}

class FakePreparedStatement implements D1PreparedStatement {
  private values: unknown[] = [];

  constructor(
    private db: FakeD1Database,
    private query: string,
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    const next = new FakePreparedStatement(this.db, this.query);
    next.values = values;
    return next;
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const res = await this.run<T>();
    if (res.results.length === 0) return null;
    const firstRow = res.results[0];
    if (colName && typeof firstRow === 'object' && firstRow !== null) {
      return (firstRow as Record<string, unknown>)[colName] as T;
    }
    return firstRow;
  }

  async all<T = unknown>(): Promise<D1Result<T>> {
    return this.run<T>();
  }

  async run<T = unknown>(): Promise<D1Result<T>> {
    const q = this.query.trim();

    // 1. SELECT query
    if (/^SELECT\s/i.test(q)) {
      return this.handleSelect<T>(q);
    }

    // 2. INSERT query
    if (/^INSERT\s/i.test(q)) {
      return this.handleInsert<T>(q);
    }

    // 3. DELETE query
    if (/^DELETE\s/i.test(q)) {
      return this.handleDelete<T>(q);
    }

    return { results: [], success: true };
  }

  private handleSelect<T>(query: string): D1Result<T> {
    // Extract table name
    const match = query.match(/FROM\s+([a-zA-Z_]+)/i);
    if (!match) return { results: [], success: true };
    const tableName = match[1];
    const table = this.db.tables.get(tableName);
    if (!table) return { results: [], success: true };

    const rows = Array.from(table.values());

    // Filter by user_sessions token
    if (tableName === 'user_sessions' && query.includes('token = ?')) {
      const token = this.values[0] as string;
      const found = rows.filter((r) => r.token === token);
      return { results: found as T[], success: true };
    }

    // Filter by user_meta
    if (tableName === 'user_meta' && query.includes('user_id = ?') && query.includes('key = ?')) {
      const [userId, key] = this.values as [string, string];
      const found = rows.filter((r) => r.user_id === userId && r.key === key);
      return { results: found as T[], success: true };
    }

    // Filter by user_id and optional cutoff HLC / updatedAt
    if (query.includes('user_id = ?')) {
      const userId = this.values[0] as string;
      let filtered = rows.filter((r) => r.user_id === userId);

      // Check for updated_at / synced_at delta filter: (updated_at > ? OR synced_at > ?)
      if (query.includes('updated_at > ?')) {
        const cutoff = this.values[1] as string;
        filtered = filtered.filter((r) => {
          const up = (r.updated_at as string) ?? '';
          const sync = (r.synced_at as string) ?? '';
          return up > cutoff || sync > cutoff;
        });
      } else if (query.includes('hlc > ?')) {
        const cutoff = this.values[1] as string;
        filtered = filtered.filter((r) => {
          const hlc = (r.hlc as string) ?? '';
          const sync = (r.synced_at as string) ?? '';
          return hlc > cutoff || sync > cutoff;
        });
      }

      // Check for specific id (ensure we don't match user_id = ?)
      if (/\bid = \?/i.test(query)) {
        const id = this.values[1] as string;
        filtered = filtered.filter((r) => r.id === id);
      }

      return { results: filtered as T[], success: true };
    }

    return { results: rows as T[], success: true };
  }

  private handleInsert<T>(query: string): D1Result<T> {
    const isIgnore = /INSERT\s+OR\s+IGNORE/i.test(query);
    const isReplace = /INSERT\s+OR\s+REPLACE/i.test(query) || /^REPLACE\s/i.test(query);
    const hasConflict = /ON\s+CONFLICT/i.test(query);
    const match = query.match(/INTO\s+([a-zA-Z_]+)\s*\(([^)]+)\)/i);
    if (!match) return { results: [], success: true };
    const tableName = match[1];
    const colNames = match[2].split(',').map((c) => c.trim());
    const table = this.db.tables.get(tableName);
    if (!table) return { results: [], success: true };

    const row: TableRow = {};
    for (let i = 0; i < colNames.length; i++) {
      row[colNames[i]] = this.values[i];
    }

    // Determine primary key
    let pk = '';
    if (tableName === 'user_sessions') {
      pk = row.token as string;
    } else if (tableName === 'user_meta') {
      pk = `${row.user_id}:${row.key}`;
    } else if (tableName === 'stats') {
      pk = `${row.user_id}:${row.day}`;
    } else {
      // folders, decks, cards, review_logs keyed by user_id:id
      pk = `${row.user_id}:${row.id}`;
    }

    if (isIgnore && table.has(pk)) {
      // Ignored
      return { results: [], success: true };
    }

    if (!isIgnore && !isReplace && !hasConflict && table.has(pk)) {
      throw new Error(`D1_ERROR: UNIQUE constraint failed: ${tableName}.user_id, ${tableName}.id`);
    }

    table.set(pk, row);
    return { results: [], success: true };
  }

  private handleDelete<T>(query: string): D1Result<T> {
    const match = query.match(/FROM\s+([a-zA-Z_]+)/i);
    if (!match) return { results: [], success: true };
    const tableName = match[1];
    const table = this.db.tables.get(tableName);
    if (!table) return { results: [], success: true };

    if (tableName === 'user_sessions' && query.includes('token = ?')) {
      const token = this.values[0] as string;
      table.delete(token);
    }
    return { results: [], success: true };
  }
}
