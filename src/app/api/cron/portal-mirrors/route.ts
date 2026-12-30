/** Every 5 minutes: finishes Portal mirrors whose owner closed the page, and stores the extra Portals' art. */
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { DESTINATIONS } from '@/lib/portals/mirror/destinations'
import { storeExtrasArt } from '@/lib/portals/mirror/extrasArt'
import { mirrorDeps } from '@/lib/portals/mirror/request'
import { finishMirrors } from '@/lib/portals/mirror/service'

export const maxDuration = 60
/** Leaves room for one last slow round before the minute is up. */
const KEEP_GOING_MS = 35_000
const PAUSE_MS = 3_000

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const started = Date.now()
  const done = await Promise.all(DESTINATIONS.map(async (d) => {
    // Storing art takes several steps, each waiting on the one before, so keep going while there's time.
    for (;;) {
      const [mirrors, extras] = await Promise.allSettled([finishMirrors(mirrorDeps(db), d), storeExtrasArt(db, d)])
      for (const r of [mirrors, extras]) if (r.status === 'rejected') console.error(`portal cron ${d.id}:`, (r.reason as Error).message)
      const waiting = [mirrors, extras].some((r) => r.status === 'fulfilled' && r.value.waiting > 0)
      if (!waiting || Date.now() - started > KEEP_GOING_MS) {
        return { chain: d.id, mirrors: mirrors.status === 'fulfilled' ? mirrors.value : 'failed', extras: extras.status === 'fulfilled' ? extras.value : 'failed' }
      }
      await new Promise((r) => setTimeout(r, PAUSE_MS))
    }
  }))
  return NextResponse.json({ done })
}
