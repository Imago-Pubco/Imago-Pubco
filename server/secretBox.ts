/**
 * Encrypts the few secrets an administrator types in Imago (today: the HubSpot key) before they go to the database.
 *
 * AES-256-GCM with a key derived (scrypt, random salt) from SETTINGS_KEY, or from the database password when it is not
 * set. That secret lives only in the server's .env, so a database backup alone never gives the saved keys. If it
 * changes, the saved keys can no longer be read and must be typed again.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

export interface SealedSecret {
  v: 1;
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

const master = () => (process.env.SETTINGS_KEY || process.env.PGPASSWORD || '').trim();
export const canSeal = () => !!master();

const derive = (salt: Buffer) => {
  if (!canSeal()) throw new Error('SETTINGS_KEY or PGPASSWORD is required to store a secret');
  return scryptSync(master(), salt, 32);
};

/** `name` ties the encrypted value to its setting: it cannot be moved to another one. */
export function seal(name: string, plain: string): SealedSecret {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(salt), iv);
  cipher.setAAD(Buffer.from(name));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const b64 = (b: Buffer) => b.toString('base64');
  return { v: 1, salt: b64(salt), iv: b64(iv), tag: b64(cipher.getAuthTag()), data: b64(data) };
}

/** Throws when the value was altered or the server's secret changed. */
export function unseal(name: string, box: SealedSecret): string {
  const raw = (s: string) => Buffer.from(s, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', derive(raw(box.salt)), raw(box.iv), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(name));
  decipher.setAuthTag(raw(box.tag));
  return Buffer.concat([decipher.update(raw(box.data)), decipher.final()]).toString('utf8');
}
