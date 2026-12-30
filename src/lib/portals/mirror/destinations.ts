/**
 * The chains a Portal can be mirrored to. Adding one means adding it here and in vault.ts.
 * The screen and the once-only rule already work for any number of them.
 */
export type DestinationId = 'solana'

export interface Destination {
  id: DestinationId
  name: string
  /** The kind of linked wallet that receives the mirror. */
  walletChain: 'solana'
}

export const DESTINATIONS: Destination[] = [{ id: 'solana', name: 'Solana', walletChain: 'solana' }]

/** While false, only superadmins can see or use Portal Mirror. The server enforces this too. */
export const PORTAL_MIRROR_OPEN = false

export const destinationById = (id: unknown): Destination | undefined => DESTINATIONS.find((d) => d.id === id)

/** `unavailable`: its twin hasn't been made yet. */
export type MirrorState = 'available' | 'progress' | 'mirrored' | 'unavailable'

export interface MirrorView {
  destination: DestinationId
  state: MirrorState
  /** Where to see the mirror, once there is one. */
  link: string | null
}

export interface PortalCard {
  tokenId: number
  tier: string
  imageUrl: string
  owner: string
  mirrors: MirrorView[]
}

/** One gift per Portal, ever: a mirror on a second chain doesn't come with another. */
export const comesWithGift = (portal: PortalCard, destination: DestinationId): boolean =>
  portal.mirrors.every((m) => m.destination === destination || m.state === 'available' || m.state === 'unavailable')

export interface MirrorScreen {
  destinations: { id: DestinationId; name: string; wallets: string[] }[]
  portals: PortalCard[]
}
