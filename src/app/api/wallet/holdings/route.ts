/** GET /api/wallet/holdings[?fresh=1] — the signed-in person's own holdings (same shape as /api/app/holdings). */
import { createClient } from '@/lib/supabase/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { buildHoldings, rateLimited } from '@/lib/wallets/appHoldings'

// Room for the background picture fill that runs after the reply.
export const maxDuration = 300

export async function GET(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  if (rateLimited(user.id)) return NextResponse.json({ error: 'Too many refreshes. Wait a minute.' }, { status: 429 })
  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const fresh = new URL(request.url).searchParams.get('fresh') === '1'
  return NextResponse.json(await buildHoldings(db, user.id, fresh))
}
