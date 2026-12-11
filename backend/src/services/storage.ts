import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { env } from '../config/env.js';

/**
 * Private document storage adapter (local disk, outside any public folder).
 * Replaceable with Supabase Storage / S3 by implementing the same interface.
 * Storage keys are random and never returned to clients.
 */
export interface StorageAdapter {
  put(data: Buffer, ext: string): Promise<string>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

const root = path.resolve(env.STORAGE_DIR);

function resolveKey(key: string): string {
  if (!/^[0-9a-f-]{36}\.(pdf|jpg|png)$/.test(key)) throw new Error('Invalid storage key');
  return path.join(root, key);
}

export const localStorage: StorageAdapter = {
  async put(data, ext) {
    await mkdir(root, { recursive: true });
    const key = `${randomUUID()}.${ext}`;
    await writeFile(resolveKey(key), data, { flag: 'wx' });
    return key;
  },
  async get(key) {
    return readFile(resolveKey(key));
  },
  async remove(key) {
    await unlink(resolveKey(key)).catch(() => undefined);
  },
};

export const storage: StorageAdapter = localStorage;
