/**
 * For GoBanq's payout service only, signed with PORTAL_GIFT_SECRET. See src/lib/portals/gifts.ts.
 * GET unpaid -> { players }. POST claim { batchId, items } -> { accepted }. POST settle { batchId, items } -> { ok }.
 */
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { claimGifts, giftCallSigned, giftsOwed, settleGifts } from '@/lib/portals/gifts'

export const maxDuration = 60

async function answer(request: Request, step: string): Promise<NextResponse> {
  const body = await request.text()
  if (body.length > 100_000 || !giftCallSigned(process.env.PORTAL_GIFT_SECRET, request.method, new URL(request.url).pathname, request.headers, body)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  try {
    if (request.method === 'GET') return step === 'unpaid' ? NextResponse.json({ players: await giftsOwed(db) }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
    const run = { claim: claimGifts, settle: settleGifts }[step]
    if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    let data: unknown
    try { data = JSON.parse(body) } catch { data = null }
    const result = data && typeof data === 'object' ? await run(db, data) : null
    return result ? NextResponse.json(result) : NextResponse.json({ error: 'Bad request' }, { status: 400 })
  } catch (e) {
    console.error(`portal gifts ${step}:`, (e as Error).message)
    return NextResponse.json({ error: 'Unavailable' }, { status: 503 })
  }
}

type Context = { params: Promise<{ step: string }> }
export const GET = async (request: Request, { params }: Context) => answer(request, (await params).step)
export const POST = GET
