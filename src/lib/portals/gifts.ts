/**
 * The $LWT each Portal comes with. This keeps the list of who is owed one; GoBanq's payout service
 * (/Users/geoffreymccabe/gobanq-payouts, set up there as PORTALS) works out the amount at the going rate, sends it from
 * its pool to the wallet the Portal went to, and reports back. Real network only. One gift per Ethereum Portal, ever.
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { GIFT_USD } from './config'

const WINDOW_S = 5 * 60
const MAX_ITEMS = 200

/** A batch's items are named "portal-54", so they can't be mistaken for anything else. */
const NAME = /^portal-(\d{1,3})$/
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)

/** Same signature every GoBanq payout source uses: METHOD, path, time and a hash of the body. */
export function giftCallSigned(secret: string | undefined, method: string, path: string, headers: Headers, body: string, now = Date.now()): boolean {
  const ts = headers.get('x-gb-ts') ?? ''
  if (!secret || !/^\d{9,11}$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > WINDOW_S) return false
  const hash = createHash('sha256').update(body).digest('hex')
  const want = Buffer.from(createHmac('sha256', secret).update([method, path, ts, hash].join('\n')).digest('hex'))
  const got = Buffer.from(headers.get('x-gb-sig') ?? '')
  return want.length === got.length && timingSafeEqual(want, got)
}

function check<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(`portal_gifts: ${error.message}`)
  return data as NonNullable<T>
}

/** Everyone still owed one, adding any Portal released since last time. */
export async function giftsOwed(db: SupabaseClient) {
  const [mirrors, gifts] = await Promise.all([
    db.from('portal_mirrors').select('id, token_id, user_id, dest_wallet').eq('status', 'released').eq('dest_network', 'mainnet').order('created_at').limit(1000),
    db.from('portal_gifts').select('token_id').limit(1000),
  ])
  const known = new Set(check(gifts).map((g) => g.token_id))
  const fresh = new Map<number, object>()
  for (const m of check(mirrors)) {
    if (!known.has(m.token_id) && !fresh.has(m.token_id)) fresh.set(m.token_id, { token_id: m.token_id, mirror_id: m.id, user_id: m.user_id, wallet: m.dest_wallet, usd: GIFT_USD })
  }
  if (fresh.size) check(await db.from('portal_gifts').upsert([...fresh.values()], { onConflict: 'token_id', ignoreDuplicates: true }).select('token_id'))
  const owed = check(await db.from('portal_gifts').select('token_id, wallet, usd').eq('status', 'owed').order('created_at').limit(MAX_ITEMS))
  return owed.map((g) => ({ playerId: `portal-${g.token_id}`, wallet: g.wallet, usd: Number(g.usd), version: 1 }))
}

interface Item { playerId?: unknown; amount?: unknown; status?: unknown; txSig?: unknown }

function batchOf(body: { batchId?: unknown; items?: unknown }): { batchId: string; items: (Item & { tokenId: number })[] } | null {
  const batchId = text(body.batchId, 100)
  if (!batchId || !Array.isArray(body.items) || body.items.length > MAX_ITEMS) return null
  const items = (body.items as Item[]).map((i) => ({ ...i, tokenId: Number(NAME.exec(String(i?.playerId))?.[1]) }))
  return items.every((i) => Number.isInteger(i.tokenId)) ? { batchId, items } : null
}

/** Takes gifts for one payment batch. Asking again with the same batch gives the same answer; any other batch gets none. */
export async function claimGifts(db: SupabaseClient, body: object): Promise<{ accepted: string[] } | null> {
  const batch = batchOf(body)
  if (!batch) return null
  const accepted: string[] = []
  for (const { tokenId, amount } of batch.items) {
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) continue
    const at = new Date().toISOString()
    const mine = check(await db.from('portal_gifts').update({ status: 'claimed', batch_id: batch.batchId, amount, updated_at: at }).eq('token_id', tokenId).eq('status', 'owed').select('token_id'))
    const already = mine.length ? mine : check(await db.from('portal_gifts').select('token_id').match({ token_id: tokenId, status: 'claimed', batch_id: batch.batchId, amount }))
    if (already.length) accepted.push(`portal-${tokenId}`)
  }
  return { accepted }
}

/** Paid is final. A failed one, where nothing was sent, is owed again. */
export async function settleGifts(db: SupabaseClient, body: object): Promise<{ ok: true } | null> {
  const batch = batchOf(body)
  if (!batch || !batch.items.every((i) => i.status === 'failed' || (i.status === 'paid' && text(i.txSig, 100)))) return null
  for (const { tokenId, status, txSig } of batch.items) {
    const to = status === 'paid' ? { status: 'paid', tx: txSig } : { status: 'owed', batch_id: null, amount: null }
    check(await db.from('portal_gifts').update({ ...to, updated_at: new Date().toISOString() }).match({ token_id: tokenId, status: 'claimed', batch_id: batch.batchId }).select('token_id'))
  }
  return { ok: true }
}
