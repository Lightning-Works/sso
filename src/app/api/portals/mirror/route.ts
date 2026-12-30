/**
 * GET [?tokenId=N] -> the signed-in user's Portals and where each can still be mirrored.
 * POST { tokenId, destination, wallet, picks, at, signature } -> mirrors one.
 */
import { portalsOwnedBy } from '@/lib/portals/owners'
import { mirrorRoute } from '@/lib/portals/mirror/request'
import { mirrorPortal, mirrorScreen } from '@/lib/portals/mirror/service'

export const maxDuration = 60

export async function GET(request: Request) {
  const asked = Number(new URL(request.url).searchParams.get('tokenId'))
  return mirrorRoute(async ({ user, db, deps }) => {
    // Linked wallets are enough to show Portals. Mirroring needs the owner's signature.
    const { data, error } = await db.from('connected_wallets').select('wallet_address').eq('user_id', user.id).eq('chain_type', 'evm')
    if (error) throw new Error(error.message)
    const owned = await portalsOwnedBy(data.map((w) => w.wallet_address), 0)
    return mirrorScreen(deps, user, owned, Number.isInteger(asked) && asked > 0 ? asked : undefined)
  })
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  return mirrorRoute(({ user, deps }) => mirrorPortal(deps, user, body ?? {}))
}
