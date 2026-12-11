/**
 * Applies SQL files (schema + seed) to the database in DIRECT_URL (or DATABASE_URL).
 * Same files you can paste into the Supabase SQL editor. Usage:
 *   npm run db:setup            (from backend/)
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const files = process.argv.slice(2);
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error('Set DIRECT_URL or DATABASE_URL in backend/.env');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  for (const f of files) {
    const sql = await readFile(path.resolve(f), 'utf8');
    process.stdout.write(`Applying ${f} ... `);
    await client.query(sql);
    console.log('done');
  }
} finally {
  await client.end();
}
