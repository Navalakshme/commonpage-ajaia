import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migration = readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8');

export function openDatabase(filename) {
  const sqlite = new DatabaseSync(filename);
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
  if (sqlite.prepare('PRAGMA user_version').get().user_version < 1) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      if (sqlite.prepare('PRAGMA user_version').get().user_version < 1) {
        sqlite.exec(migration);
        sqlite.exec('PRAGMA user_version = 1');
      }
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      sqlite.close();
      throw error;
    }
  }
  return {
    close: () => sqlite.close(),
    prepare(sql) {
      const query = sqlite.prepare(sql);
      function statement(parameters) {
        return {
          async first() { return query.get(...parameters) ?? null; },
          async all() { return { results: query.all(...parameters) }; },
          async run() { return query.run(...parameters); }
        };
      }
      return { ...statement([]), bind: (...parameters) => statement(parameters) };
    }
  };
}
