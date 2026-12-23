/** Checks, saves and describes the 5 choices. Server only. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { tidyView, type View } from '@/lib/panZoom'
import { MirrorError } from '../mirror/errors'
import { characterById, clipUrl, pictureUrl, sourceOf } from './catalog'
import { PICKS, type Pick, type PortalSlide } from './types'

/** Exactly what's stored for good: enough to show the Portal without looking anything up. */
export interface FinalPick extends Pick {
  name: string
  source: string
  view: View
  /** Storage path of the chosen animation. */
  video: string | null
}

function shape(value: unknown): (Pick & { view: View })[] {
  if (!Array.isArray(value) || value.length > PICKS) throw new MirrorError(400, `Choose ${PICKS} characters.`)
  return value.map((p) => {
    const { image, clip, view: asked } = (p ?? {}) as Record<string, unknown>
    if (typeof image !== 'string' || !characterById(image)) throw new MirrorError(400, "One of those characters isn't available.")
    if (clip !== null && clip !== undefined && (typeof clip !== 'string' || !/^[0-9a-f-]{36}$/.test(clip))) throw new MirrorError(400, "One of those animations isn't available.")
    const view = tidyView(asked)
    if (!view) throw new MirrorError(400, "That framing isn't right. Please adjust the picture again.")
    return { image, clip: (clip as string | null | undefined) ?? null, view }
  })
}

/** Refuses any animation that isn't this user's, isn't finished, or is of another picture. */
async function complete(db: SupabaseClient, userId: string, picks: (Pick & { view: View })[]): Promise<FinalPick[]> {
  const ids = picks.flatMap((p) => p.clip ?? [])
  const videos = new Map<string, { image: string; video: string }>()
  if (ids.length) {
    const { data, error } = await db.from('portal_clips').select('id, image, video').eq('user_id', userId).eq('status', 'ready').in('id', ids)
    if (error) throw new Error(`portal_clips: ${error.message}`)
    for (const r of data) videos.set(r.id, r)
  }
  return picks.map((p) => {
    const character = characterById(p.image)!
    const chosen = p.clip ? videos.get(p.clip) : null
    if (p.clip && chosen?.image !== p.image) throw new MirrorError(400, "One of those animations isn't available.")
    return { ...p, name: character.name, source: sourceOf(character), video: chosen?.video ?? null }
  })
}

export async function finalPicks(db: SupabaseClient, userId: string, value: unknown): Promise<FinalPick[]> {
  const picks = shape(value)
  if (picks.length !== PICKS || new Set(picks.map((p) => p.image)).size !== PICKS) throw new MirrorError(400, `Choose ${PICKS} different pictures.`)
  return complete(db, userId, picks)
}

export async function saveDraft(db: SupabaseClient, userId: string, tokenId: number, chain: string, value: unknown): Promise<void> {
  const picks = shape(value)
  await complete(db, userId, picks)
  const { error } = await db.from('portal_drafts').upsert({ user_id: userId, token_id: tokenId, dest_chain: chain, picks, updated_at: new Date().toISOString() })
  if (error) throw new Error(`portal_drafts: ${error.message}`)
}

/** Choices that have since become unavailable are left out rather than breaking the page. */
export async function loadDraft(db: SupabaseClient, userId: string, tokenId: number, chain: string): Promise<Pick[]> {
  const { data, error } = await db.from('portal_drafts').select('picks').match({ user_id: userId, token_id: tokenId, dest_chain: chain }).maybeSingle()
  if (error) throw new Error(`portal_drafts: ${error.message}`)
  return ((data?.picks ?? []) as Pick[]).filter((p) => characterById(p.image))
}

export const slides = (design: FinalPick[]): PortalSlide[] =>
  design.map((p) => ({ name: p.name, image: pictureUrl(p.image), video: p.video && clipUrl(p.video), view: p.view }))
