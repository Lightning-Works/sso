/**
 * POST /api/app/holdings   — server-to-server, read-only. The game's Crypto tab (via Pizote's sg-holdings).
 * Auth: header X-LW-App-Holdings-Secret === LW_APP_HOLDINGS_SECRET (dedicated, read-only).
 * Body: { action: 'summary', user: '<SSO user uuid>' }
 * Answer: { wallets: [{ chain, kind, address, game, sol?, sol_logo?, tokens?, nfts?, divi?, divi_logo? }], updated }
 *
 * Only wallets the person has PROVEN they own (trustedWallets), plus DiviGo through a verified link.
 * Nothing here moves, signs or changes anything.
 */
import { createHash, timingSafeEqual } from 'crypto'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { trustedWallets } from '@/lib/wallets/trusted'
import { gameWalletAddress } from '@/lib/wallets/gameWallet'
import { CAPS, SOL_LOGO, solanaHoldings } from '@/lib/wallets/holdings'
import { balance as diviGoBalance, diviGoConfigured, type MsgRoute } from '@/lib/divigo/client'

const DIVI_LOGO = 'https://sso.lightningworks.io/divi_logo.png'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CACHE_MS = 30_000
const RATE = { windowMs: 60_000, max: 20 }

const cache = new Map<string, { at: number; body: unknown }>()
const hits = new Map<string, number[]>()

function svc() {
  return createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

function secretOk(got: string): boolean {
  const expected = process.env.LW_APP_HOLDINGS_SECRET || ''
  if (!expected || !got) return false
  const a = createHash('sha256').update(got).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

function rateLimited(userId: string): boolean {
  const now = Date.now()
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < RATE.windowMs)
  recent.push(now)
  hits.set(userId, recent)
  return recent.length > RATE.max
}

const KIND: Record<string, string> = { phantom: 'phantom', solflare: 'solflare', gobanq: 'gobanq_keys', lwb: 'lwb', metamask: 'metamask' }

export async function POST(request: Request) {
  if (!secretOk(request.headers.get('x-lw-app-holdings-secret') || '')) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const body = (await request.json().catch(() => ({}))) as { action?: string; user?: string }
  if (body.action !== 'summary') return NextResponse.json({ error: 'bad_action' }, { status: 400 })
  const userId = String(body.user || '')
  if (!UUID.test(userId)) return NextResponse.json({ error: 'bad_user' }, { status: 400 })

  const cached = cache.get(userId)
  if (cached && Date.now() - cached.at < CACHE_MS) return NextResponse.json(cached.body)
  if (rateLimited(userId)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })

  const db = svc()
  const { data: found } = await db.auth.admin.getUserById(userId)
  if (!found?.user) return NextResponse.json({ error: 'no_user' }, { status: 404 })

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
        return { ...base, sol: h.sol, sol_logo: SOL_LOGO, tokens: h.tokens, nfts: h.nfts }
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
      const n = Number(r)
      wallets.push({ chain: 'divi', kind: 'divigo', address: 'DiviGo', game: false, divi: Number.isFinite(n) ? n : 0, divi_logo: DIVI_LOGO })
    } catch {
      wallets.push({ chain: 'divi', kind: 'divigo', address: 'DiviGo', game: false, error: 'unavailable' })
    }
  }

  const out = { wallets, updated: new Date().toISOString() }
  cache.set(userId, { at: Date.now(), body: out })
  if (cache.size > 5000) cache.clear()
  if (hits.size > 5000) hits.clear()
  return NextResponse.json(out)
}
