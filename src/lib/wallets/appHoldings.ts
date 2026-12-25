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
const MAKE_PER_CALL = 24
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

/**
 * Swap outside picture links for our own cached copies (Supabase storage, always up).
 * Pictures not cached yet keep their outside link this time and are made after the reply is sent.
 */
async function useOwnPictures(db: SupabaseClient, nfts: HeldNft[], tokens: HeldToken[], sources: Map<string, string | null>) {
  const have = await cachedPictures(db).catch(() => new Set<string>())
  const missing: { id: string; imageUrl: string; chain: string }[] = []
  const swap = (chain: string, id: string, set: (url: string) => void) => {
    const path = thumbPath(chain, id)
    if (have.has(path)) set(db.storage.from(THUMB_BUCKET).getPublicUrl(path).data.publicUrl)
    else {
      const src = sources.get(id)
      if (src) missing.push({ id, imageUrl: src, chain })
    }
  }
  for (const n of nfts) swap(THUMB_DIRS.nft, n.mint, (u) => (n.image = u))
  for (const t of tokens) swap(THUMB_DIRS.logo, t.mint, (u) => (t.logo = u))
  if (!missing.length) return
  after(async () => {
    await fetch(`${SITE}/api/nft-thumbs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nfts: missing.slice(0, MAKE_PER_CALL) }),
      signal: AbortSignal.timeout(55_000),
    }).catch(() => {})
    known = null
  })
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
        for (const t of h.tokens) sources.set(t.mint, t.logo)
        await useOwnPictures(db, h.nfts, h.tokens, sources)
        const nfts = h.nfts.map(({ source: _source, ...n }) => n)
        return { ...base, sol: h.sol, sol_logo: SOL_LOGO, tokens: h.tokens, nfts }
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
