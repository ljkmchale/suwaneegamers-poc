// Tests run against a throwaway copy of content/ so that a write-path test (or an
// interrupted run) can never change the live site's JSON files or database.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

export default async function setup() {
  const source = process.env.SUWANEE_CONTENT_DIR ?? path.resolve(__dirname, "../../content");
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "sg-test-content-"));
  fs.cpSync(source, copy, {
    recursive: true,
    filter: (file) => !/\.db(-wal|-shm|-journal)?$/.test(file),
  });

  // The online backup API gives a consistent snapshot while the site is writing.
  const dbFile = path.join(source, "suwaneegamers.db");
  if (fs.existsSync(dbFile)) {
    const db = new Database(dbFile, { readonly: true });
    try {
      await db.backup(path.join(copy, "suwaneegamers.db"));
    } finally {
      db.close();
    }
  }

  process.env.SUWANEE_CONTENT_DIR = copy;
  return () => fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
