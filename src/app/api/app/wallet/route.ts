/**
 * POST /api/app/wallet   — server-to-server. The game and the LightningWorks Telegram bot read, and
 * create, the person's ONE LightningWorks wallet (a self-custody GoBanq Keys Solana wallet).
 *
 * Auth: header X-LW-App-Wallet-Secret, one secret per app so each can be revoked on its own:
 *   LW_APP_WALLET_SECRET_GAME, LW_APP_WALLET_SECRET_LWB (all actions),
 *   LW_APP_WALLET_SECRET_PAYOUTS (the HAROLD payout service: 'get' only).
 * Who: { user: '<SSO uuid>' } or { telegram_id: '<digits>' } (through a verified DiviGo link only).
 *
 *   { action: 'get', who }                          -> { user, address | null }
 *   { action: 'challenge', who, address }           -> { message, at }   (Keys signs `message`)
 *   { action: 'link', who, address, message, at, signature (base64) } -> { linked: true, address, isNew }
 *
 * The secret alone can never attach a wallet: link needs the wallet's own signature over a message
 * this server made for that account in the last few minutes. An app can't replace an existing
 * LightningWorks wallet; that is only possible on the website after a fresh sign-in.
 */
import { createHash, timingSafeEqual } from 'crypto'
import { createClient as createServiceClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { claimIsOurs, claimMessage, isSigned, tidyAddress } from '@/lib/wallets/proof'
import { proofSecret } from '@/lib/wallets/claimRequest'
import { lwWalletAddress, saveLwWallet, userByTelegram } from '@/lib/wallets/lwWallet'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALL = ['get', 'challenge', 'link']
/** Each caller's secret, and what it may do. */
const SECRETS: Record<string, string[]> = {
  LW_APP_WALLET_SECRET_GAME: ALL,
  LW_APP_WALLET_SECRET_LWB: ALL,
  LW_APP_WALLET_SECRET_PAYOUTS: ['get'],
}

function svc() {
  return createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

/** The actions this secret allows; empty if it matches no caller. */
function allowedFor(got: string): string[] {
  if (!got) return []
  const a = createHash('sha256').update(got).digest()
  let allowed: string[] = []
  for (const [name, actions] of Object.entries(SECRETS)) {
    const expected = process.env[name] || ''
    if (expected && timingSafeEqual(a, createHash('sha256').update(expected).digest())) allowed = actions
  }
  return allowed
}

// Per user, per server copy: enough for real use, too few to hammer the database.
const hits = new Map<string, number[]>()
function rateLimited(key: string): boolean {
  const now = Date.now()
  const recent = (hits.get(key) || []).filter((t) => now - t < 60_000)
  recent.push(now)
  hits.set(key, recent)
  if (hits.size > 5000) hits.clear()
  return recent.length > 30
}

interface Body {
  action?: string; user?: string; telegram_id?: string | number
  address?: string; message?: string; at?: number; signature?: string
}

async function who(db: SupabaseClient, body: Body): Promise<{ id: string; account: string } | null> {
  let id: string | null = null
  if (typeof body.user === 'string' && UUID.test(body.user)) id = body.user
  else if (body.telegram_id !== undefined) id = await userByTelegram(db, String(body.telegram_id))
  if (!id) return null
  const { data } = await db.auth.admin.getUserById(id)
  const u = data?.user
  // Same account label the website's own proof message uses.
  return u ? { id: u.id, account: u.email || u.phone || u.id } : null
}

export async function POST(request: Request) {
  const allowed = allowedFor(request.headers.get('x-lw-app-wallet-secret') || '')
  if (!allowed.length) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const body = (await request.json().catch(() => ({}))) as Body
  if (!ALL.includes(String(body.action))) return NextResponse.json({ error: 'bad_action' }, { status: 400 })
  if (!allowed.includes(String(body.action))) return NextResponse.json({ error: 'forbidden' }, { status: 403 })

  const db = svc()
  const user = await who(db, body)
  if (!user) return NextResponse.json({ error: 'no_user' }, { status: 404 })
  if (rateLimited(user.id)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })

  if (body.action === 'get') {
    return NextResponse.json({ user: user.id, address: await lwWalletAddress(db, user.id) })
  }

  const address = tidyAddress('solana', body.address)
  if (!address) return NextResponse.json({ error: 'bad_address' }, { status: 400 })

  if (body.action === 'challenge') {
    const at = Date.now()
    return NextResponse.json({ at, message: claimMessage({ userId: user.id, account: user.account, chain: 'solana', address, at }, proofSecret()) })
  }

  const { message, signature } = body
  const at = Number(body.at)
  if (typeof message !== 'string' || typeof signature !== 'string' || signature.length > 4000) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 })
  }
  if (!claimIsOurs({ userId: user.id, account: user.account, chain: 'solana', address, at }, message, proofSecret())) {
    return NextResponse.json({ error: 'expired' }, { status: 400 })
  }
  if (!(await isSigned('solana', address, message, signature))) {
    return NextResponse.json({ error: 'bad_signature' }, { status: 400 })
  }
  const saved = await saveLwWallet(db, user.id, address, false)
  if (saved.ok) return NextResponse.json({ linked: true, address, isNew: saved.isNew })
  if (saved.reason === 'has_other_wallet') return NextResponse.json({ error: 'has_other_wallet', address: saved.existing }, { status: 409 })
  if (saved.reason === 'taken') return NextResponse.json({ error: 'taken' }, { status: 409 })
  return NextResponse.json({ error: 'failed' }, { status: 500 })
}
