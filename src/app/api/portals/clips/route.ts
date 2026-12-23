/**
 * GET -> { clips }, each moved on as far as it can go.
 * POST { image, prompt } -> { clip }, a new order. { retry: id } -> { clip }, a free second go.
 * POST { divigo: id } -> asks DiviGo to request this payment from the user in Telegram.
 */
import { requestTransfer, diviGoProjectName, type MsgRoute } from '@/lib/divigo/client'
import { mirrorRoute } from '@/lib/portals/mirror/request'
import { MirrorError } from '@/lib/portals/mirror/errors'
import { clipView, oneClip, orderClip, retryClip, userClips } from '@/lib/portals/design/clips'
import { clipDeps } from '@/lib/portals/design/request'

export const maxDuration = 60

export async function GET() {
  return mirrorRoute(async ({ user, db }) => ({ clips: await userClips(clipDeps(db), user.id) }))
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  return mirrorRoute(async ({ user, db }) => {
    const deps = clipDeps(db)
    if (body?.retry) return { clip: await retryClip(deps, user.id, body.retry) }
    if (!body?.divigo) return { clip: await orderClip(deps, user.id, body ?? {}) }

    const { pay } = clipView(await oneClip(deps, user.id, body.divigo))
    if (!pay) throw new MirrorError(409, "That one doesn't need paying.")
    const { data: link } = await db.from('divigo_links').select('divigo_number, divigo_route, verified_at').eq('user_id', user.id).maybeSingle()
    if (!link?.verified_at) throw new MirrorError(400, 'Link DiviGo to your account first.')
    // The address and amount are ours, never the browser's. The chain still decides whether it was paid.
    const answer = await requestTransfer({
      number: link.divigo_number, route: link.divigo_route as MsgRoute, coin: 'divi', amount: pay.divi, destination: pay.address,
      subject: 'a LightningWorks Portal animation', company: diviGoProjectName(),
    }) as { code?: string; error?: string } | false | null
    if (!answer || !answer.code) throw new MirrorError(400, answer && answer.error === 'no balance' ? "There isn't enough DIVI in your DiviGo wallet." : "DiviGo couldn't take that request.")
    return { asked: true }
  })
}
