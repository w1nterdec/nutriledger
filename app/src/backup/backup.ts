/**
 * 备份：只做「加密导出 + 整库替换恢复」（v1 口径）。
 * 格式：{ v, kdf:{name,iterations,salt}, iv, ciphertext } —— 头部字段进 AAD，防篡改。
 * 口令不落盘、不进备份；导出不含 API Key（Key 不在库里）。
 */
import type { Db } from '../db/port';

export interface BackupHeader {
  v: 1;
  kdf: { name: 'PBKDF2-SHA256'; iterations: number; salt: string };
  iv: string;
}

export interface BackupEnvelope extends BackupHeader {
  ciphertext: string;
}

export const KDF_MIN_ITERATIONS = 210_000;

const TABLES = [
  'foods',
  'food_portions',
  'food_aliases',
  'meal_entries',
  'meal_templates',
  'template_items',
  'recipe_ingredients',
  'goals',
  'rule_events',
  'settings',
] as const;

export async function dumpTables(db: Db): Promise<Record<string, Record<string, unknown>[]>> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of TABLES) {
    out[table] = await db.all<Record<string, unknown>>(`SELECT * FROM ${table}`);
  }
  return out;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const headerBytes = (header: BackupHeader): Uint8Array => enc.encode(JSON.stringify(header));

export async function encryptBackup(
  payload: unknown,
  passphrase: string,
  iterations = KDF_MIN_ITERATIONS,
): Promise<BackupEnvelope> {
  if (passphrase.length < 8) throw new Error('备份口令至少 8 位');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, iterations);
  const header: BackupHeader = {
    v: 1,
    kdf: { name: 'PBKDF2-SHA256', iterations, salt: toB64(salt) },
    iv: toB64(iv),
  };
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource, additionalData: headerBytes(header) as unknown as BufferSource },
    key,
    enc.encode(JSON.stringify(payload)),
  );
  return { ...header, ciphertext: toB64(ciphertext) };
}

export async function decryptBackup(envelope: BackupEnvelope, passphrase: string): Promise<unknown> {
  if (envelope.v !== 1) throw new Error('备份版本不支持');
  if (envelope.kdf.iterations < KDF_MIN_ITERATIONS) {
    // 拒绝降级：迭代次数被调低的一律当不可信
    throw new Error(`KDF 迭代次数低于下限（${envelope.kdf.iterations}）`);
  }
  const salt = fromB64(envelope.kdf.salt);
  const iv = fromB64(envelope.iv);
  const key = await deriveKey(passphrase, salt, envelope.kdf.iterations);
  const header: BackupHeader = {
    v: envelope.v,
    kdf: envelope.kdf,
    iv: envelope.iv,
  };
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as unknown as BufferSource,
        additionalData: headerBytes(header) as unknown as BufferSource,
      },
      key,
      fromB64(envelope.ciphertext) as unknown as BufferSource,
    );
  } catch {
    throw new Error('口令不对或备份已损坏');
  }
  return JSON.parse(dec.decode(plain));
}

/** 整库替换：先删后插，整个过程在一个事务里，失败则回滚不留半截数据 */
export async function restoreTables(
  db: Db,
  data: Record<string, Record<string, unknown>[]>,
): Promise<number> {
  let count = 0;
  await db.exec('BEGIN');
  try {
    for (const table of [...TABLES].reverse()) {
      await db.run(`DELETE FROM ${table}`);
    }
    for (const table of TABLES) {
      const rows = data[table] ?? [];
      for (const row of rows) {
        const cols = Object.keys(row);
        const placeholders = cols.map(() => '?').join(', ');
        await db.run(
          `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
          cols.map((c) => row[c] as string | number | null),
        );
        count += 1;
      }
    }
    await db.exec('COMMIT');
  } catch (error) {
    await db.exec('ROLLBACK');
    throw error;
  }
  return count;
}
