/** Connects the animation service to the live chain, price feed and animator. Server only. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { validateDiviAddress } from '@/lib/wallets/divi'
import { diviGoConfigured } from '@/lib/divigo/client'
import { PORTAL_MIRROR_OPEN, destinationById } from '../mirror/destinations'
import { MirrorError } from '../mirror/errors'
import { PORTAL_SUPPLY } from '../config'
import { animator, animatorReady } from './animator'
import type { ClipDeps } from './clips'
import { diviHeight, paymentsTo } from './payments'
import { CLIP_USD, diviForClip } from './price'
import type { ClipPrice } from './types'

/**
 * Where the DIVI goes. While it's not set, animations are free, but only while Portal Mirror is superadmin-only.
 * Undefined means they can't be sold: a mistyped address must never give them away or take money.
 */
function payTo(): string | null | undefined {
  const address = process.env.PORTAL_CLIPS_DIVI_ADDRESS?.trim()
  if (!address) return PORTAL_MIRROR_OPEN ? undefined : null
  if (validateDiviAddress(address)) return address
  console.error('PORTAL_CLIPS_DIVI_ADDRESS is not a Divi address')
}

export function clipDeps(db: SupabaseClient): ClipDeps {
  const address = payTo()
  if (!animatorReady() || address === undefined) throw new MirrorError(503, "Animations aren't available right now.")
  return { db, animator, payTo: address, price: diviForClip, height: diviHeight, payments: paymentsTo }
}

export async function clipPrice(): Promise<ClipPrice | null> {
  const address = payTo()
  if (!animatorReady() || address === undefined) return null
  if (!address) return { usd: CLIP_USD, divi: null }
  const divi = await diviForClip()
  return divi ? { usd: CLIP_USD, divi: String(divi) } : null
}

export async function hasDivigo(db: SupabaseClient, userId: string): Promise<boolean> {
  if (!diviGoConfigured()) return false
  const { data } = await db.from('divigo_links').select('verified_at').eq('user_id', userId).maybeSingle()
  return !!data?.verified_at
}

export function portalAndChain(tokenId: unknown, chain: unknown): { tokenId: number; chain: string } {
  const destination = destinationById(chain)
  if (typeof tokenId !== 'number' || !Number.isInteger(tokenId) || tokenId < 1 || tokenId > PORTAL_SUPPLY || !destination) throw new MirrorError(400, "That Portal doesn't exist.")
  return { tokenId, chain: destination.id }
}
