/** POST { tokenId, destination, wallet } -> { message, at, owner }. The message the Portal's owner must sign. */
import { mirrorRoute } from '@/lib/portals/mirror/request'
import { mirrorChallenge } from '@/lib/portals/mirror/service'

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  return mirrorRoute(({ user, deps }) => mirrorChallenge(deps, user, body ?? {}))
}
