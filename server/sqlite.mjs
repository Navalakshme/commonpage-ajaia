import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const migrations = ['0001_initial.sql', '0002_email_workspaces.sql'].map(
  name => readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8')
);

export function openDatabase(filename) {
  const sqlite = new DatabaseSync(filename);
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
  if (sqlite.prepare('PRAGMA user_version').get().user_version < migrations.length) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const version = sqlite.prepare('PRAGMA user_version').get().user_version;
      for (let i = version; i < migrations.length; i++) {
        sqlite.exec(migrations[i]);
        sqlite.exec(`PRAGMA user_version = ${i + 1}`);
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
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => statement.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    prepare(sql) {
      const query = sqlite.prepare(sql);
      function statement(parameters) {
        return {
          async first() { return query.get(...parameters) ?? null; },
          async all() { return { results: query.all(...parameters) }; },
          async run() { return query.run(...parameters); },
          execute() { return { results: query.all(...parameters) }; }
        };
      }
      return { ...statement([]), bind: (...parameters) => statement(parameters) };
    }
  };
}
