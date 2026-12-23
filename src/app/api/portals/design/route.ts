/**
 * GET ?tokenId=N&destination=solana -> what this user has chosen so far, their animations, and the price.
 * PUT { tokenId, destination, picks } -> saves the choices.
 */
import { mirrorRoute } from '@/lib/portals/mirror/request'
import { userClips } from '@/lib/portals/design/clips'
import { loadDraft, saveDraft } from '@/lib/portals/design/picks'
import { clipDeps, clipPrice, hasDivigo, portalAndChain } from '@/lib/portals/design/request'
import type { DesignScreen } from '@/lib/portals/design/types'

// Starting or collecting an animation can take a while.
export const maxDuration = 60

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  return mirrorRoute(async ({ user, db }): Promise<DesignScreen> => {
    const p = portalAndChain(Number(query.get('tokenId')), query.get('destination'))
    const price = await clipPrice()
    const [picks, clips, divigo] = await Promise.all([
      loadDraft(db, user.id, p.tokenId, p.chain),
      price ? userClips(clipDeps(db), user.id) : [],
      hasDivigo(db, user.id),
    ])
    // A finished animation may have been chosen, then lost its place only if it isn't ready any more.
    const ready = new Set(clips.filter((c) => c.status === 'ready').map((c) => c.id))
    return { picks: picks.map((x) => ({ ...x, clip: x.clip && ready.has(x.clip) ? x.clip : null })), clips, price, divigo }
  })
}

export async function PUT(request: Request) {
  const body = await request.json().catch(() => null)
  return mirrorRoute(async ({ user, db }) => {
    const p = portalAndChain(body?.tokenId, body?.destination)
    await saveDraft(db, user.id, p.tokenId, p.chain, body?.picks)
    return { saved: true }
  })
}
