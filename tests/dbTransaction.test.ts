import { beforeAll, describe, expect, it } from "vitest";
import { db, statementCacheSize, transaction } from "../src/server/db";

const TABLE = "tx_probe";

function values(): string[] {
  return (db.prepare(`SELECT value FROM ${TABLE} ORDER BY rowid`).all() as { value: string }[]).map(
    (row) => row.value
  );
}

describe("server database helpers", () => {
  beforeAll(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS ${TABLE} (value TEXT NOT NULL)`);
  });

  it("commits nested transactions together", () => {
    db.exec(`DELETE FROM ${TABLE}`);
    transaction(() => {
      db.prepare(`INSERT INTO ${TABLE} (value) VALUES (?)`).run("outer");
      transaction(() => {
        db.prepare(`INSERT INTO ${TABLE} (value) VALUES (?)`).run("inner");
      });
    });
    expect(values()).toEqual(["outer", "inner"]);
  });

  it("rolls back only the inner work when a nested call fails and is caught", () => {
    db.exec(`DELETE FROM ${TABLE}`);
    transaction(() => {
      db.prepare(`INSERT INTO ${TABLE} (value) VALUES (?)`).run("kept");
      expect(() =>
        transaction(() => {
          db.prepare(`INSERT INTO ${TABLE} (value) VALUES (?)`).run("discarded");
          throw new Error("inner failure");
        })
      ).toThrow("inner failure");
    });
    expect(values()).toEqual(["kept"]);
  });

  it("rolls back everything when the outer call fails", () => {
    db.exec(`DELETE FROM ${TABLE}`);
    expect(() =>
      transaction(() => {
        db.prepare(`INSERT INTO ${TABLE} (value) VALUES (?)`).run("a");
        transaction(() => {
          db.prepare(`INSERT INTO ${TABLE} (value) VALUES (?)`).run("b");
        });
        throw new Error("outer failure");
      })
    ).toThrow("outer failure");
    expect(values()).toEqual([]);
    // The connection is usable again afterwards (no transaction left open).
    transaction(() => {
      db.prepare(`INSERT INTO ${TABLE} (value) VALUES (?)`).run("after");
    });
    expect(values()).toEqual(["after"]);
  });

  it("reuses compiled statements for repeated SQL", () => {
    const sql = `SELECT COUNT(*) AS total FROM ${TABLE} WHERE value = ?`;
    db.prepare(sql).get("x");
    const size = statementCacheSize();
    for (let index = 0; index < 5; index += 1) db.prepare(sql).get(`v${index}`);
    expect(statementCacheSize()).toBe(size);
    db.prepare(`${sql} -- variant`).get("x");
    expect(statementCacheSize()).toBe(size + 1);
  });
});
