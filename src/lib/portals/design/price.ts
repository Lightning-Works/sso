/**
 * The price of one animation in DIVI, from GoBanq's shared price feed. Server only.
 * No fresh price means no sale; it never guesses.
 */
import { randomInt } from 'crypto'

export const CLIP_USD = 1
const FEED = 'https://www.gobanq.com/p/prices.json'
const STALE_MS = 60 * 60 * 1000
const UNITS = 100_000_000

export async function diviForClip(): Promise<number | null> {
  try {
    const res = await fetch(FEED, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const feed = await res.json() as { last?: string; prices?: Record<string, unknown> }
    const usd = feed.prices?.DIVI
    const age = Date.now() - Date.parse(feed.last ?? '')
    if (typeof usd !== 'number' || !(usd > 0) || !(age < STALE_MS)) return null
    return Math.ceil(CLIP_USD / usd)
  } catch {
    return null
  }
}

/** The whole DIVI price plus a random fraction of one DIVI, so each order's amount is its own. In smallest units. */
export const orderAmount = (divi: number): number => divi * UNITS + randomInt(1, 10_000) * (UNITS / 10_000)

export const showDivi = (amount: number): string => (amount / UNITS).toFixed(4)
