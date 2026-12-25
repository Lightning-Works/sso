/**
 * POST /api/wallet/move — move SOL or a token from one of your proven wallets to your game wallet.
 *   { action: 'prepare', from, mint|null, amount } -> { tx }   unsigned, for your wallet to sign
 *   { action: 'send', from, signed }               -> { txid } broadcast after checks
 * The destination is always your game wallet, looked up here, never taken from the browser.
 */
import { createClient } from '@/lib/supabase/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { trustedWallets } from '@/lib/wallets/trusted'
import { gameWalletAddress } from '@/lib/wallets/gameWallet'
import { buildMove, sendSigned } from '@/lib/wallets/solanaMove'
import { forget, rateLimited } from '@/lib/wallets/appHoldings'

const MESSAGES: Record<string, string> = {
  bad_amount: 'Enter an amount above 0.',
  too_many_decimals: 'That coin has fewer decimal places.',
  not_enough: "That wallet doesn't have enough of this coin.",
  not_a_token: "That isn't a Solana token.",
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  if (rateLimited(user.id)) return NextResponse.json({ error: 'Too many tries. Wait a minute.' }, { status: 429 })

  const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
  const from = typeof body.from === 'string' ? body.from : ''
  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const [proven, to] = await Promise.all([trustedWallets(db, user.id, 'solana'), gameWalletAddress(db, user.id)])
  if (!to) return NextResponse.json({ error: 'Choose a game wallet first.' }, { status: 400 })
  if (from === to || !proven.some((w) => w.wallet_address === from)) {
    return NextResponse.json({ error: 'Pick one of your verified wallets to move from.' }, { status: 400 })
  }

  try {
    if (body.action === 'prepare') {
      const mint = body.mint === null ? null : typeof body.mint === 'string' ? body.mint : undefined
      if (mint === undefined || typeof body.amount !== 'string') return NextResponse.json({ error: 'bad_request' }, { status: 400 })
      return NextResponse.json({ tx: await buildMove({ from, to, mint, amount: body.amount }) })
    }
    if (body.action === 'send') {
      if (typeof body.signed !== 'string' || body.signed.length > 4000) return NextResponse.json({ error: 'bad_request' }, { status: 400 })
      const txid = await sendSigned({ signed: body.signed, from, to })
      forget(user.id)
      return NextResponse.json({ txid })
    }
    return NextResponse.json({ error: 'bad_action' }, { status: 400 })
  } catch (e) {
    const code = e instanceof Error ? e.message : ''
    return NextResponse.json({ error: MESSAGES[code] ?? "The move didn't go through. Nothing was sent." }, { status: 400 })
  }
}
