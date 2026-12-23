/**
 * Locks a secret with a password, in the browser. Only the locked form ever leaves the page, so the server can't open
 * it and nobody can reset it. Reusable.
 */
import { scryptAsync } from '@noble/hashes/scrypt'
import { base64 } from '@scure/base'

export const PASSWORD_MIN = 10

/** Slow on purpose: about a second here, and a second for every guess a thief makes. */
const COST = { N: 2 ** 16, r: 8, p: 2 }

export interface SecretBox {
  v: 1
  salt: string
  iv: string
  data: string
}

async function keyFrom(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const raw = await scryptAsync(password.normalize('NFKC'), salt, { ...COST, dkLen: 32 })
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** `label` is checked when opening, so one box can't be passed off as another. */
const settings = (iv: Uint8Array, label: string) => ({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: new TextEncoder().encode(label) })

export async function lock(secret: string, password: string, label: string): Promise<SecretBox> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(settings(iv, label), await keyFrom(password, salt), new TextEncoder().encode(secret) as BufferSource)
  return { v: 1, salt: base64.encode(salt), iv: base64.encode(iv), data: base64.encode(new Uint8Array(data)) }
}

/** Null when the password is wrong. */
export async function unlock(box: SecretBox, password: string, label: string): Promise<string | null> {
  if (box.v !== 1) throw new Error('Unknown box version')
  const key = await keyFrom(password, base64.decode(box.salt))
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt(settings(base64.decode(box.iv), label), key, base64.decode(box.data) as BufferSource))
  } catch {
    return null
  }
}
