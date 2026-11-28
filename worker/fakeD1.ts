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
    this.tables.set('tasks', new Map());
    this.tables.set('work_shifts', new Map());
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

    // 4. UPDATE query
    if (/^UPDATE\s/i.test(q)) {
      return this.handleUpdate<T>(q);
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
    if (tableName === 'user_meta' && query.includes('user_id = ?') && query.includes("key LIKE 'setting:%'")) {
      const userId = this.values[0] as string;
      const found = rows.filter(
        (r) => r.user_id === userId && typeof r.key === 'string' && r.key.startsWith('setting:'),
      );
      return { results: found as T[], success: true };
    }

    // Filter by user_id and optional cutoff HLC / updatedAt
    if (query.includes('user_id = ?')) {
      const userId = this.values[0] as string;
      let filtered = rows.filter((r) => r.user_id === userId);

      // Check for updated_at / hlc delta filter
      if (query.includes('updated_at > ?')) {
        const cutoff = this.values[1];
        const includeSynced = query.includes('synced_at > ?');
        filtered = filtered.filter((r) => {
          if (typeof cutoff === 'number') {
            return Number(r.updated_at ?? 0) > cutoff;
          }
          const cutoffStr = String(cutoff ?? '');
          const up = String(r.updated_at ?? '');
          if (includeSynced) {
            const sync = String(r.synced_at ?? '');
            return up > cutoffStr || sync > cutoffStr;
          }
          return up > cutoffStr;
        });
      } else if (query.includes('hlc > ?')) {
        const cutoff = this.values[1] as string;
        const includeSynced = query.includes('synced_at > ?');
        filtered = filtered.filter((r) => {
          const hlc = (r.hlc as string) ?? '';
          if (includeSynced) {
            const sync = (r.synced_at as string) ?? '';
            return hlc > cutoff || sync > cutoff;
          }
          return hlc > cutoff;
        });
      }

      // Check for source_id = ? or source_id IN (...)
      if (/\bsource_id\s+IN\s*\(/i.test(query)) {
        const sourceIdSet = new Set(this.values.slice(1) as string[]);
        filtered = filtered.filter((r) => typeof r.source_id === 'string' && sourceIdSet.has(r.source_id));
      } else if (/\bsource_id\s*=\s*\?/i.test(query)) {
        const sourceId = this.values[1] as string;
        filtered = filtered.filter((r) => r.source_id === sourceId);
      }

      // Check for specific id or id IN (...)
      if (/\bid\s+IN\s*\(/i.test(query)) {
        const idSet = new Set(this.values.slice(1) as string[]);
        filtered = filtered.filter((r) => idSet.has(r.id as string));
      } else if (/\bid\s*=\s*\?/i.test(query)) {
        const id = this.values[1] as string;
        filtered = filtered.filter((r) => r.id === id);
      }

      // Check for card_id = ? or card_id IN (...)
      if (/\bcard_id\s+IN\s*\(/i.test(query)) {
        const cardIdSet = new Set(this.values.slice(1) as string[]);
        filtered = filtered.filter((r) => cardIdSet.has(r.card_id as string));
      } else if (/\bcard_id\s*=\s*\?/i.test(query)) {
        const cardId = this.values[1] as string;
        filtered = filtered.filter((r) => r.card_id === cardId);
      }

      // Check for deck_id IN (...) or deck_id = ?
      if (/\bdeck_id\s+IN\s*\(/i.test(query)) {
        const deckIdSet = new Set(this.values.slice(1) as string[]);
        filtered = filtered.filter((r) => deckIdSet.has(r.deck_id as string));
      } else if (/\bdeck_id\s*=\s*\?/i.test(query)) {
        const deckId = this.values[1] as string;
        filtered = filtered.filter((r) => r.deck_id === deckId);
      }

      // Apply ORDER BY
      if (/ORDER\s+BY\s+updated_at\s+ASC/i.test(query)) {
        filtered.sort((a, b) => {
          const ua = (a.updated_at as string) ?? '';
          const ub = (b.updated_at as string) ?? '';
          if (ua !== ub) return ua < ub ? -1 : 1;
          return String(a.id ?? '').localeCompare(String(b.id ?? ''));
        });
      } else if (/ORDER\s+BY\s+hlc\s+ASC/i.test(query)) {
        filtered.sort((a, b) => {
          const ha = (a.hlc as string) ?? '';
          const hb = (b.hlc as string) ?? '';
          if (ha !== hb) return ha < hb ? -1 : 1;
          return String(a.id ?? '').localeCompare(String(b.id ?? ''));
        });
      }

      // Apply LIMIT
      const limitMatch = query.match(/LIMIT\s+(\d+|\?)/i);
      if (limitMatch) {
        const limitVal =
          limitMatch[1] === '?'
            ? Number(this.values[this.values.length - 1])
            : Number(limitMatch[1]);
        if (Number.isFinite(limitVal) && limitVal >= 0) {
          filtered = filtered.slice(0, limitVal);
        }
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

    const rowCount = Math.max(1, Math.floor(this.values.length / colNames.length));
    for (let rIdx = 0; rIdx < rowCount; rIdx++) {
      const offset = rIdx * colNames.length;
      const row: TableRow = {};
      for (let i = 0; i < colNames.length; i++) {
        row[colNames[i]] = this.values[offset + i];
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
        continue;
      }

      if (hasConflict && table.has(pk) && tableName === 'stats') {
        const existing = table.get(pk);
        const existingCount = typeof existing?.count === 'number' ? existing.count : 0;
        const incomingCount = typeof row.count === 'number' ? row.count : 0;
        row.count = Math.max(existingCount, incomingCount);
      }

      if (!isIgnore && !isReplace && !hasConflict && table.has(pk)) {
        throw new Error(`D1_ERROR: UNIQUE constraint failed: ${tableName}.user_id, ${tableName}.id`);
      }

      table.set(pk, row);
    }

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
    } else if (tableName === 'user_meta' && query.includes('user_id = ?') && query.includes('key = ?')) {
      const [userId, key] = this.values as [string, string];
      table.delete(`${userId}:${key}`);
    }
    return { results: [], success: true };
  }

  private handleUpdate<T>(query: string): D1Result<T> {
    const match = query.match(/^UPDATE\s+([a-zA-Z_]+)\s+SET\s+([\s\S]+?)\s+WHERE\s+([\s\S]+)$/i);
    if (!match) return { results: [], success: true };
    const tableName = match[1];
    const table = this.db.tables.get(tableName);
    if (!table) return { results: [], success: true };

    const setAssignments = match[2].split(',').map((s) => s.trim());
    const setCols = setAssignments.map((s) => s.split('=')[0].trim());
    const whereClause = match[3];

    if (whereClause.includes('user_id = ?') && whereClause.includes('id = ?')) {
      const userId = this.values[setCols.length] as string;
      const id = this.values[setCols.length + 1] as string;
      const pk = `${userId}:${id}`;
      const existing = table.get(pk);
      if (existing) {
        const updated = { ...existing };
        setCols.forEach((col, i) => {
          updated[col] = this.values[i];
        });
        table.set(pk, updated);
      }
    }
    return { results: [], success: true };
  }
}
