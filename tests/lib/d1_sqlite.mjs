// SQLite adaptation of the D1 API surface, shared by the tests and the local
// dev server. node:sqlite is built in from Node 22.5, so nothing to install.

import { DatabaseSync } from "node:sqlite";

export function openDatabase(file = ":memory:") {
  return new DatabaseSync(file);
}

export function makeD1(db) {
  const execute = (statement) => {
    const prepared = db.prepare(statement.sql);
    if (/^\s*(select|pragma)/i.test(statement.sql)) {
      const rows = prepared.all(...statement.args).map((row) => ({ ...row }));
      return { results: rows };
    }
    const info = prepared.run(...statement.args);
    return { results: [], meta: { changes: Number(info.changes || 0) } };
  };

  return {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => {
        statement.args = args;
        return statement;
      };
      statement.first = async () => {
        const rows = db.prepare(sql).all(...statement.args);
        return rows.length ? { ...rows[0] } : null;
      };
      statement.all = async () => ({
        results: db.prepare(sql).all(...statement.args).map((row) => ({ ...row })),
      });
      statement.run = async () => {
        const info = db.prepare(sql).run(...statement.args);
        return { results: [], meta: { changes: Number(info.changes || 0) } };
      };
      statement.execute = async () => execute(statement);
      return statement;
    },
    async batch(statements) {
      return statements.map((statement) => execute(statement));
    },
  };
}

export function seedPacks(db, packsFile, now = new Date().toISOString()) {
  const payload = JSON.parse(packsFile);
  const packs = Array.isArray(payload) ? payload : payload.packs || [];
  const insert = db.prepare(
    "INSERT OR REPLACE INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  for (const pack of packs) {
    if (!pack || !pack.slug) continue;
    insert.run(
      pack.slug,
      pack.name || pack.slug,
      pack.currency || "USD",
      pack.country_code || pack.dial_code || "",
      JSON.stringify(pack),
      now
    );
  }
  return packs.length;
}
