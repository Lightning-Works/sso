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
import { buildHoldings, rateLimited } from '@/lib/wallets/appHoldings'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

// Room for the background picture fill that runs after the reply.
export const maxDuration = 300

export async function POST(request: Request) {
  if (!secretOk(request.headers.get('x-lw-app-holdings-secret') || '')) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const body = (await request.json().catch(() => ({}))) as { action?: string; user?: string }
  if (body.action !== 'summary') return NextResponse.json({ error: 'bad_action' }, { status: 400 })
  const userId = String(body.user || '')
  if (!UUID.test(userId)) return NextResponse.json({ error: 'bad_user' }, { status: 400 })
  if (rateLimited(userId)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })

  const db = svc()
  const { data: found } = await db.auth.admin.getUserById(userId)
  if (!found?.user) return NextResponse.json({ error: 'no_user' }, { status: 404 })
  return NextResponse.json(await buildHoldings(db, userId))
}
