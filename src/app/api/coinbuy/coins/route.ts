/** GET /api/coinbuy/coins — coins that can be bought by card right now. */
import { NextResponse } from 'next/server'
import { listCoins } from '@/lib/coinbuy/client'
import { failure } from '../_shared'

export async function GET() {
  try {
    return NextResponse.json(await listCoins())
  } catch (e) {
    return failure(e)
  }
}
