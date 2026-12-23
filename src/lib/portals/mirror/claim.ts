/**
 * The message a Portal owner signs to mirror it. Server only.
 * It names one Portal, one chain, one receiving wallet and one account, and lasts 10 minutes.
 * The code in it can only be made by this server, so nothing is stored until it's used.
 */
import { createHmac } from 'crypto'
import { PORTAL_CONTRACT } from '../config'
import type { FinalPick } from '../design/picks'

const FRESH_MS = 10 * 60 * 1000

export interface MirrorClaim {
  userId: string
  account: string
  tokenId: number
  /** Portal owner's address, lower case. */
  owner: string
  destination: string
  destinationName: string
  network: string
  destWallet: string
  /** What goes inside, for good. */
  design: FinalPick[]
  at: number
}

export function mirrorMessage(c: MirrorClaim, secret: string): string {
  const code = createHmac('sha256', secret)
    .update(JSON.stringify(['portal-mirror-v3', PORTAL_CONTRACT, c.userId, c.account, c.tokenId, c.owner, c.destination, c.network, c.destWallet, c.design.map((p) => [p.image, p.clip, p.view.x, p.view.y, p.view.zoom]), c.at]))
    .digest('hex')
    .slice(0, 32)
  return [
    `Mirror LightningWorks Portal #${c.tokenId} to ${c.destinationName}.`,
    '',
    `Inside: ${c.design.map((p, i) => `${i + 1}. ${p.name}${p.clip ? ' (animated)' : ''}`).join(', ')}`,
    '',
    `Each Portal can be mirrored to ${c.destinationName} once. This can't be undone.`,
    "Signing is free and can't move your coins or your Portal.",
    '',
    `Account: ${c.account}`,
    `Portal owner: ${c.owner}`,
    `Send to: ${c.destWallet}`,
    `Code: ${c.at}-${code}`,
  ].join('\n')
}

export const isFresh = (at: unknown, now: number): at is number =>
  typeof at === 'number' && Number.isSafeInteger(at) && at <= now + 60_000 && now - at <= FRESH_MS
