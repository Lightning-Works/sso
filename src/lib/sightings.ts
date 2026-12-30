/**
 * Sightings (docs/sightings-migration.sql): records where a signed-in user comes from (IP + rough place from Vercel's
 * own location headers, rounded to about 1 km) to spot bots, shared accounts and fraud. Same shape as LWB2's sightings.
 * Never blocks anyone: every failure is swallowed. The database keeps at most one row per user per IP per 10 minutes,
 * and the middleware's SEEN_COOKIE skips the call entirely when nothing changed.
 */
import { rpc } from '@/lib/ambassador/attach'

export const SEEN_COOKIE = 'lw_seen'
export const SEEN_SECONDS = 600

type Headers_ = { get(name: string): string | null }

/** The caller's real IP: Vercel's own header first (clients can't set it), never the first x-forwarded-for entry. */
export function clientIp(h: Headers_): string | null {
  const ip = (h.get('x-vercel-forwarded-for') || h.get('x-real-ip') || '').split(',')[0].trim()
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : null
}

function num(v: string | null): number | null {
  const n = v == null ? NaN : Number(v)
  return Number.isFinite(n) ? n : null
}

function text(v: string | null, max: number): string | null {
  if (!v) return null
  let s = v
  try { s = decodeURIComponent(v) } catch {}
  return s.slice(0, max) || null
}

function platform(ua: string): string | null {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  if (/Windows|Macintosh|Linux|CrOS/i.test(ua)) return 'web'
  return null
}

/** Short fingerprint of user + IP for the SEEN_COOKIE, so a repeat visit from the same place does no database work. */
export async function seenKey(userId: string, ip: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${userId}|${ip}`) as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(d).slice(0, 8), b => b.toString(16).padStart(2, '0')).join('')
}

export async function recordSighting(source: string, userId: string, h: Headers_): Promise<void> {
  try {
    const ip = clientIp(h)
    if (!ip) return
    const ua = h.get('user-agent') || ''
    await rpc('sighting_record', {
      p_source: source,
      p_user: userId,
      p_ip: ip,
      p_country: text(h.get('x-vercel-ip-country'), 8),
      p_region: text(h.get('x-vercel-ip-country-region'), 16),
      p_city: text(h.get('x-vercel-ip-city'), 80),
      p_lat: num(h.get('x-vercel-ip-latitude')),
      p_lon: num(h.get('x-vercel-ip-longitude')),
      p_user_agent: ua.slice(0, 400) || null,
      p_accept_language: text(h.get('accept-language'), 100),
      p_platform: platform(ua),
    })
  } catch {
    // never block a sign-in or a page over this
  }
}
