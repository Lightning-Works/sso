/** POST { kind, id, text } -> sends the text to Kinet.ink with that character's saved admin key. Superadmins only. */
import { NextResponse } from 'next/server'
import { ownerFrom, superadmin } from '@/lib/apps/adminKeysServer'

export const maxDuration = 300

const INGEST_URL = 'https://kabdqrzcewkzbjmeqmxx.supabase.co/functions/v1/public-ingest-knowledge'

export async function POST(request: Request) {
  const ctx = await superadmin(request)
  if (ctx instanceof NextResponse) return ctx
  const body = await request.json().catch(() => null)
  const owner = ownerFrom(body)
  if (!owner || typeof body.text !== 'string' || !body.text.trim()) return NextResponse.json({ error: 'Nothing to train on' }, { status: 400 })
  const { data } = await ctx.db.from(owner.table).select('slug, admin_api_key').eq('id', owner.id).maybeSingle()
  if (!data?.admin_api_key) return NextResponse.json({ error: 'No Admin API key configured. Add one below.' }, { status: 400 })
  try {
    const res = await fetch(INGEST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: data.admin_api_key, text: body.text, source_label: `${data.slug}-game-info` }),
    })
    const answer = await res.json().catch(() => ({}))
    if (!res.ok) return NextResponse.json({ error: answer.error || `Kinet.ink answered ${res.status}` }, { status: 502 })
    return NextResponse.json({ chunksProcessed: answer.chunksProcessed })
  } catch {
    return NextResponse.json({ error: "Couldn't reach Kinet.ink" }, { status: 502 })
  }
}
