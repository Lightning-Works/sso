/**
 * POST /api/wallet/deposit — send a coin from one of your proven wallets into an app's pool,
 * e.g. $LWT into Sphere Hunter for Mana.
 *   { action: 'prepare', app, coin, amount, from, player? } -> { id, reference, tx }  unsigned, for your wallet to sign
 *   { action: 'send', id, signed }                 -> { txid }               broadcast after checks
 *   { action: 'sent', id, txid }                   -> { ok }                 a wallet that broadcast by itself (GoBanq) reports it; only a claim, checked on chain
 *   { action: 'status', id }                       -> { status }             your own deposit's progress (started, sent, confirmed, expired, failed)
 * The pool and coin come from the server's own list (DEPOSIT_APPS), never from the browser.
 */
import { createClient } from '@/lib/supabase/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { trustedWallets } from '@/lib/wallets/trusted'
import { claimSent, DepositError, depositStatus, sendDeposit, startDeposit } from '@/lib/wallets/deposits'
import { forget, rateLimited } from '@/lib/wallets/appHoldings'

export const maxDuration = 60

const PLAYER = /^[A-Za-z0-9-]{1,64}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MESSAGES: Record<string, string> = {
  bad_amount: 'Enter an amount above 0.',
  too_many_decimals: 'That coin has fewer decimal places.',
  too_much: "That's more than one deposit allows.",
  too_many: 'Too many deposits this hour. Try again later.',
  not_enough: "That wallet doesn't have enough of this coin.",
  bad_target: "That game doesn't take this coin.",
  not_open: 'This deposit was already sent. Start a new one.',
  not_found: "That deposit isn't yours or doesn't exist.",
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  if (rateLimited(user.id)) return NextResponse.json({ error: 'Too many tries. Wait a minute.' }, { status: 429 })

  const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

  try {
    if (body.action === 'prepare') {
      const { app, coin, amount, from } = body
      const player = body.player == null || body.player === '' ? null : body.player
      if (typeof app !== 'string' || typeof coin !== 'string' || typeof amount !== 'string' || typeof from !== 'string'
        || (player !== null && (typeof player !== 'string' || !PLAYER.test(player)))) {
        return NextResponse.json({ error: 'bad_request' }, { status: 400 })
      }
      const proven = await trustedWallets(db, user.id, 'solana')
      if (!proven.some((w) => w.wallet_address === from)) {
        return NextResponse.json({ error: 'Pick one of your verified wallets to send from.' }, { status: 400 })
      }
      return NextResponse.json(await startDeposit(db, { userId: user.id, app, coin, amount, from, player: player as string | null }))
    }
    if (body.action === 'send') {
      if (typeof body.id !== 'string' || !UUID.test(body.id) || typeof body.signed !== 'string' || body.signed.length > 4000) {
        return NextResponse.json({ error: 'bad_request' }, { status: 400 })
      }
      const txid = await sendDeposit(db, { userId: user.id, id: body.id, signed: body.signed })
      forget(user.id)
      return NextResponse.json({ txid })
    }
    if (body.action === 'sent') {
      if (typeof body.id !== 'string' || !UUID.test(body.id) || typeof body.txid !== 'string') return NextResponse.json({ error: 'bad_request' }, { status: 400 })
      await claimSent(db, { userId: user.id, id: body.id, signature: body.txid })
      return NextResponse.json({ ok: true })
    }
    if (body.action === 'status') {
      if (typeof body.id !== 'string' || !UUID.test(body.id)) return NextResponse.json({ error: 'bad_request' }, { status: 400 })
      return NextResponse.json({ status: await depositStatus(db, { userId: user.id, id: body.id }) })
    }
    return NextResponse.json({ error: 'bad_action' }, { status: 400 })
  } catch (e) {
    const code = e instanceof Error ? e.message : ''
    if (!(e instanceof DepositError) && !MESSAGES[code]) console.error('deposit failed:', code)
    return NextResponse.json({ error: MESSAGES[code] ?? "The deposit didn't go through. Nothing was sent." }, { status: 400 })
  }
}
