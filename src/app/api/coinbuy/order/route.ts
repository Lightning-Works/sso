/**
 * POST /api/coinbuy/order { coin, usdAmount, destination } — start a card purchase.
 * The destination must be one of the person's PROVEN Solana wallets; GoBanq trusts what we send.
 * Returns the provider panel settings for the buy page to embed.
 */
import { NextResponse } from 'next/server'
import { createOrder, WALLET_KIND } from '@/lib/coinbuy/client'
import { trustedWallets } from '@/lib/wallets/trusted'
import { failure, serviceDb, signedInUser } from '../_shared'

export async function POST(request: Request) {
  const user = await signedInUser()
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  const b = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
  const coin = typeof b.coin === 'string' ? b.coin.slice(0, 32) : ''
  const usdAmount = Number(b.usdAmount)
  const destination = typeof b.destination === 'string' ? b.destination : ''
  if (!coin || !Number.isFinite(usdAmount) || usdAmount <= 0) return NextResponse.json({ error: 'Choose a coin and an amount.' }, { status: 400 })

  const db = serviceDb()
  const [proven, linked] = await Promise.all([
    trustedWallets(db, user.id, 'solana'),
    db.from('connected_wallets').select('wallet_address, wallet_provider').eq('user_id', user.id).eq('chain_type', 'solana'),
  ])
  if (!proven.some((w) => w.wallet_address === destination)) {
    return NextResponse.json({ error: 'Pick one of your verified Solana wallets.' }, { status: 400 })
  }
  const provider = linked.data?.find((w) => w.wallet_address === destination)?.wallet_provider ?? ''
  try {
    return NextResponse.json(await createOrder({
      lwUserId: user.id, coin, usdAmount: Math.round(usdAmount * 100) / 100, destination, walletKind: WALLET_KIND[provider] ?? 'other',
    }))
  } catch (e) {
    return failure(e)
  }
}
