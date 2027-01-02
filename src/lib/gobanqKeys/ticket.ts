/**
 * Login tickets for GoBanq Keys' 2-of-3 wallet recovery (custody plan decision 10,
 * /Users/geoffreymccabe/gobanq-keys/docs/CUSTODY_PLAN.md). Keys releases its share of a wallet only to
 * the same LW-SSO person, right after a fresh sign-in, and checks this ticket with our public key.
 * Server-only: the private key lives only in Vercel (GOBANQ_KEYS_TICKET_PRIVATE_KEY, PKCS8 DER, base64).
 */
import { createPrivateKey, randomBytes, sign, type KeyObject } from 'node:crypto'

export const TICKET_FRESH_MS = 10 * 60_000
export const TICKET_LIFE_S = 300
const RETURN_ORIGINS = new Set(['https://keys.gobanq.com', 'https://gobanq-keys-test-production.up.railway.app'])
const RETURN_PATH = '/recover'

let key: KeyObject | null | undefined
function privateKey(): KeyObject | null {
  if (key !== undefined) return key
  const raw = process.env.GOBANQ_KEYS_TICKET_PRIVATE_KEY || ''
  try {
    key = raw ? createPrivateKey({ key: Buffer.from(raw, 'base64'), format: 'der', type: 'pkcs8' }) : null
    if (key && key.asymmetricKeyType !== 'ed25519') key = null
  } catch {
    key = null
  }
  return key
}

export const ticketsConfigured = () => !!privateKey()

/** The exact Keys recovery page to send the ticket back to, or null if it isn't one of ours. */
export function allowedReturn(raw: string | null): URL | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    if (!RETURN_ORIGINS.has(u.origin) || u.pathname !== RETURN_PATH || u.username || u.password) return null
    u.hash = ''
    return u
  } catch {
    return null
  }
}

const b64url = (b: Buffer) => b.toString('base64url')

export function makeTicket(sub: string, authAt: number): string {
  const k = privateKey()
  if (!k) throw new Error('not_configured')
  const iat = Math.floor(Date.now() / 1000)
  const payload = b64url(Buffer.from(JSON.stringify({
    v: 1, aud: 'gobanq-keys', sub, authAt, iat, exp: iat + TICKET_LIFE_S, nonce: b64url(randomBytes(16)),
  })))
  return `${payload}.${b64url(sign(null, Buffer.from(payload, 'ascii'), k))}`
}
