/** GET /api/coinbuy/coins — coins that can be bought by card right now, each with its picture. */
import { NextResponse } from 'next/server'
import { listCoins } from '@/lib/coinbuy/client'
import { SOL_LOGO, tokenLogos } from '@/lib/wallets/holdings'
import { ownTokenLogos } from '@/lib/wallets/appHoldings'
import { failure, serviceDb } from '../_shared'

const WRAPPED_SOL = 'So11111111111111111111111111111111111111112'

export async function GET() {
  try {
    const data = await listCoins()
    const missing = data.coins.filter((c) => !c.logo && c.mint !== WRAPPED_SOL).map((c) => c.mint)
    const logos: Record<string, string | null> = missing.length ? await ownTokenLogos(serviceDb(), await tokenLogos(missing)) : {}
    const coins = data.coins.map((c) => ({ ...c, logo: c.logo ?? (c.mint === WRAPPED_SOL ? SOL_LOGO : logos[c.mint] ?? null) }))
    return NextResponse.json({ ...data, coins })
  } catch (e) {
    return failure(e)
  }
}
