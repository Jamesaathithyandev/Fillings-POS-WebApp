import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export function openDatabase() {
  const directory = new URL('../var/', import.meta.url);
  mkdirSync(directory, { recursive: true });
  const database = new DatabaseSync(fileURLToPath(new URL('fillings.sqlite', directory)));
  database.exec('PRAGMA foreign_keys = ON');
  return database;
}
