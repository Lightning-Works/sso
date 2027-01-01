/**
 * One person's holdings across their PROVEN wallets, plus DiviGo through a verified link.
 * Shared by the game's server route (/api/app/holdings) and the signed-in move page.
 * Read-only. Cached 30 s and rate-limited per person.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { after } from 'next/server'
import { THUMB_BUCKET, thumbPath } from './thumbPath'
import type { HeldNft, HeldToken } from './holdings'
import { trustedWallets } from './trusted'
import { gameWalletAddress } from './gameWallet'
import { CAPS, SOL_LOGO, solanaHoldings } from './holdings'
import { balance as diviGoBalance, diviGoConfigured, type MsgRoute } from '@/lib/divigo/client'

const DIVI_LOGO = 'https://sso.lightningworks.io/divi_logo.png'
const CACHE_MS = 30_000
const RATE = { windowMs: 60_000, max: 20 }
const KIND: Record<string, string> = { phantom: 'phantom', solflare: 'solflare', gobanq: 'gobanq_keys', lwb: 'lwb', metamask: 'metamask' }

const cache = new Map<string, { at: number; body: Holdings }>()
const hits = new Map<string, number[]>()

const SITE = 'https://sso.lightningworks.io'
const THUMB_DIRS = { nft: 'solana', logo: 'solanalogo' }
let known: { at: number; names: Set<string> } | null = null

/** Names of pictures already in our cache. Listed at most every 5 minutes. */
async function cachedPictures(db: SupabaseClient): Promise<Set<string>> {
  if (known && Date.now() - known.at < 300_000) return known.names
  const names = new Set<string>()
  for (const dir of Object.values(THUMB_DIRS)) {
    for (let offset = 0; offset < 20_000; offset += 1000) {
      const { data } = await db.storage.from(THUMB_BUCKET).list(dir, { limit: 1000, offset })
      for (const f of data ?? []) names.add(`${dir}/${f.name}`)
      if (!data || data.length < 1000) break
    }
  }
  known = { at: Date.now(), names }
  return names
}

/** null = the cache call itself failed or timed out, so nothing can be said about these pictures. */
async function makePictures(nfts: { id: string; imageUrl: string; chain: string }[]): Promise<Record<string, string> | null> {
  const res = await fetch(`${SITE}/api/nft-thumbs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nfts }),
    signal: AbortSignal.timeout(58_000),
  }).catch(() => null)
  if (!res?.ok) return null
  return ((await res.json().catch(() => ({}))) as { thumbs?: Record<string, string> }).thumbs ?? null
}

type Missing = { id: string; imageUrl: string; alt: string | null; chain: string; path: string }

/** One small batch: the art's own address first, then the Helius copy. Returns the ones that truly failed. */
async function fillBatch(batch: Missing[]): Promise<Missing[]> {
  const made = await makePictures(batch.map(({ id, imageUrl, chain }) => ({ id, imageUrl, chain })))
  if (!made) return []
  const second = batch.filter((m) => !made[m.id] && m.alt)
  if (second.length) {
    const more = await makePictures(second.map(({ id, alt, chain }) => ({ id, imageUrl: alt!, chain })))
    if (!more) return []
    Object.assign(made, more)
  }
  return batch.filter((m) => !made[m.id])
}

const GIVE_UP_TRIES = 3
const RETRY_AFTER_MS = 7 * 24 * 3600_000
// Small batches so each cache call finishes well inside its 60 s limit, several at once.
const FILL_BATCH = 2
const FILL_PARALLEL = 4
const FILL_BUDGET_MS = 240_000

/**
 * Swap outside picture links for our own cached copies (Supabase storage, always up).
 * A picture not cached yet comes back empty (the game shows its placeholder) rather than as a link
 * that may be dead; all of them are then fetched in the background after the reply is sent.
 * Pictures whose origin failed 3 times are left alone for a week.
 */
async function useOwnPictures(db: SupabaseClient, nfts: HeldNft[], tokens: HeldToken[], sources: Map<string, string | null>) {
  const have = await cachedPictures(db).catch(() => new Set<string>())
  const missing: Missing[] = []
  const swap = (chain: string, id: string, cdn: string | null, set: (url: string | null) => void) => {
    const path = thumbPath(chain, id)
    if (have.has(path)) return set(db.storage.from(THUMB_BUCKET).getPublicUrl(path).data.publicUrl)
    set(null)
    const src = sources.get(id) ?? cdn
    if (src) missing.push({ id, imageUrl: src, alt: cdn && cdn !== src ? cdn : null, chain, path })
  }
  for (const n of nfts) swap(THUMB_DIRS.nft, n.mint, n.image, (u) => (n.image = u))
  for (const t of tokens) swap(THUMB_DIRS.logo, t.mint, t.logo, (u) => (t.logo = u))
  if (!missing.length) return

  after(async () => {
    const started = Date.now()
    const tries = new Map<string, { tries: number; last: number }>()
    for (let i = 0; i < missing.length; i += 200) {
      const { data } = await db.from('nft_thumb_misses').select('path, tries, last_try').in('path', missing.slice(i, i + 200).map((m) => m.path))
      for (const r of data ?? []) tries.set(r.path, { tries: r.tries, last: Date.parse(r.last_try) })
    }
    const todo = missing.filter((m) => {
      const t = tries.get(m.path)
      return !t || t.tries < GIVE_UP_TRIES || started - t.last > RETRY_AFTER_MS
    })
    const queue = [...todo]
    await Promise.all(Array.from({ length: FILL_PARALLEL }, async () => {
      while (queue.length && Date.now() - started < FILL_BUDGET_MS) {
        const failed = await fillBatch(queue.splice(0, FILL_BATCH))
        if (failed.length) {
          await db.from('nft_thumb_misses').upsert(failed.map((m) => ({
            path: m.path, tries: (tries.get(m.path)?.tries ?? 0) + 1, last_try: new Date().toISOString(),
          })))
        }
      }
    }))
    known = null
  })
}

/**
 * Token pictures from our own cache where we have them; otherwise the art's own address for now,
 * and our cache fetches a copy in the background. Used by the card-buy coin list.
 */
export async function ownTokenLogos(db: SupabaseClient, pics: Record<string, { logo: string | null; source: string | null }>) {
  const tokens = Object.entries(pics).map(([mint, p]) => ({ mint, symbol: '', name: '', amount: 0, logo: p.logo }))
  const sources = new Map(Object.entries(pics).map(([mint, p]) => [mint, p.source ?? p.logo]))
  await useOwnPictures(db, [], tokens, sources)
  return Object.fromEntries(tokens.map((t) => [t.mint, t.logo ?? pics[t.mint].source ?? pics[t.mint].logo]))
}

export interface Holdings { wallets: Record<string, unknown>[]; updated: string }

export function rateLimited(userId: string): boolean {
  const now = Date.now()
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < RATE.windowMs)
  recent.push(now)
  hits.set(userId, recent)
  if (hits.size > 5000) hits.clear()
  return recent.length > RATE.max
}

export function forget(userId: string) {
  cache.delete(userId)
}

export async function buildHoldings(db: SupabaseClient, userId: string, fresh = false): Promise<Holdings> {
  const cached = cache.get(userId)
  if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.body

  const [proven, gameAddr, providers, link] = await Promise.all([
    trustedWallets(db, userId, 'solana'),
    gameWalletAddress(db, userId),
    db.from('connected_wallets').select('wallet_address, wallet_provider').eq('user_id', userId).eq('chain_type', 'solana'),
    db.from('divigo_links').select('divigo_number, divigo_route, verified_at').eq('user_id', userId).maybeSingle(),
  ])
  const providerOf = new Map((providers.data ?? []).map((w) => [w.wallet_address, w.wallet_provider as string]))

  const solana = await Promise.all(
    proven.slice(0, CAPS.wallets).map(async (w) => {
      const base = {
        chain: 'solana',
        kind: KIND[providerOf.get(w.wallet_address) ?? ''] ?? 'phantom',
        address: w.wallet_address,
        game: w.wallet_address === gameAddr,
      }
      try {
        const h = await solanaHoldings(w.wallet_address)
        const sources = new Map<string, string | null>()
        for (const n of h.nfts) sources.set(n.mint, n.source ?? n.image)
        for (const t of h.tokens) sources.set(t.mint, t.source ?? t.logo)
        await useOwnPictures(db, h.nfts, h.tokens, sources)
        const nfts = h.nfts.map((n) => ({ mint: n.mint, name: n.name, image: n.image, collection: n.collection }))
        const tokens = h.tokens.map((t) => ({ mint: t.mint, symbol: t.symbol, name: t.name, amount: t.amount, logo: t.logo }))
        return { ...base, sol: h.sol, sol_logo: SOL_LOGO, tokens, nfts }
      } catch {
        return { ...base, error: 'unavailable' }
      }
    })
  )

  const wallets: Record<string, unknown>[] = [...solana]
  const l = link.data
  if (l?.verified_at && l.divigo_number && l.divigo_route && diviGoConfigured()) {
    try {
      const r = await diviGoBalance({ number: l.divigo_number, route: l.divigo_route as MsgRoute, coin: 'divi' })
      // DiviGo answers null or false when it can't read the balance; only a real number is a balance.
      const n = typeof r === 'number' ? r : typeof r === 'string' && r.trim() !== '' ? Number(r) : NaN
      if (!Number.isFinite(n)) throw new Error('unreadable')
      wallets.push({ chain: 'divi', kind: 'divigo', address: 'DiviGo', game: false, divi: n, divi_logo: DIVI_LOGO })
    } catch {
      wallets.push({ chain: 'divi', kind: 'divigo', address: 'DiviGo', game: false, error: 'unavailable' })
    }
  }

  const body = { wallets, updated: new Date().toISOString() }
  cache.set(userId, { at: Date.now(), body })
  if (cache.size > 5000) cache.clear()
  return body
}
