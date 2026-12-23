/**
 * Character admin keys. Superadmins only, and a key is never sent back.
 * GET -> which apps and characters have one (and which apps have a DiviGo secret).
 * POST { kind: 'app' | 'character', id, key } -> saves it. An empty key removes it.
 */
import { NextResponse } from 'next/server'
import { ownerFrom, superadmin } from '@/lib/apps/adminKeysServer'
import { logAdmin } from '@/lib/audit'

export async function GET(request: Request) {
  const ctx = await superadmin(request)
  if (ctx instanceof NextResponse) return ctx
  const ids = async (table: 'apps' | 'characters', column: string) => {
    const { data, error } = await ctx.db.from(table).select('id').not(column, 'is', null)
    if (error) throw new Error(error.message)
    return data.map((r) => r.id as number)
  }
  try {
    const [apps, characters, secrets] = await Promise.all([ids('apps', 'admin_api_key'), ids('characters', 'admin_api_key'), ids('apps', 'api_secret_hash')])
    return NextResponse.json({ apps, characters, secrets })
  } catch (e) {
    console.error('admin keys:', (e as Error).message)
    return NextResponse.json({ error: "Couldn't load the key status" }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const ctx = await superadmin(request)
  if (ctx instanceof NextResponse) return ctx
  const body = await request.json().catch(() => null)
  const owner = ownerFrom(body)
  // Refuses a half-edited row of dots as well as anything pasted with spaces in it.
  if (!owner || typeof body.key !== 'string' || !/^[\x21-\x7e]{0,200}$/.test(body.key)) {
    return NextResponse.json({ error: "That doesn't look like a key. Clear the box and paste it again." }, { status: 400 })
  }
  const { data, error } = await ctx.db.from(owner.table).update({ admin_api_key: body.key || null }).eq('id', owner.id).select('name')
  if (error || !data?.length) return NextResponse.json({ error: error ? "The key couldn't be saved" : 'Not found' }, { status: error ? 500 : 404 })
  await logAdmin(ctx.db, 'admin.character.key', {
    user_id: ctx.admin.userId,
    email: ctx.admin.email ?? undefined,
    description: `${body.key ? 'Set' : 'Removed'} the admin API key for "${data[0].name}"`,
    metadata: { table: owner.table, id: owner.id },
  })
  return NextResponse.json({ ok: true })
}
