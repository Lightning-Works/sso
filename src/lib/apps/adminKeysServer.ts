/** Server side of the character admin keys. Superadmins only. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { getAdminContext, type AdminContext } from '@/lib/auth/adminContext'

export const KEY_TABLES = { app: 'apps', character: 'characters' } as const

export interface Owned { table: 'apps' | 'characters'; id: number }

export async function superadmin(request: Request): Promise<{ admin: AdminContext; db: SupabaseClient } | NextResponse> {
  const admin = await getAdminContext(request)
  if (admin?.role !== 'superadmin') return NextResponse.json({ error: 'Superadmin access required' }, { status: 403 })
  return { admin, db: createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) }
}

export function ownerFrom(body: { kind?: unknown; id?: unknown } | null): Owned | null {
  const table = body?.kind === 'app' ? KEY_TABLES.app : body?.kind === 'character' ? KEY_TABLES.character : null
  return table && Number.isSafeInteger(body?.id) ? { table, id: body!.id as number } : null
}
