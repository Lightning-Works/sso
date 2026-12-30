/**
 * Portal Mirror: an owner gets the Solana (later: other chains) twin of their Ethereum Portal, once
 * per chain. Server only. Three things stop a second one: the record's unique rule, the vault
 * holding a single twin, and a signed message tied to one Portal, chain and wallet.
 *
 * A claim that got no clear answer stays in progress and is asked again. It is never reset.
 */
import { isSigned, tidyAddress } from '@/lib/wallets/proof'
import { PORTAL_SUPPLY } from '../config'
import type { FinalPick } from '../design/picks'
import type { PortalRow } from '../owners'
import { isFresh, mirrorMessage, type MirrorClaim } from './claim'
import { DESTINATIONS, destinationById, type Destination, type MirrorScreen, type MirrorView } from './destinations'
import { ALREADY, LATER, MirrorError } from './errors'
import type { MirrorRecord, Records } from './records'
import type { Vault, VaultItem } from './vault'

const STUCK_MS = 5 * 60 * 1000

export interface MirrorUser { id: string; account: string }

export interface MirrorDeps {
  secret: string
  records: Records
  vault: (destination: Destination['id']) => Vault | null
  owner: (tokenId: number) => Promise<string>
  /** The user's wallets on a chain that they have proven they control. */
  provenWallets: (userId: string, chain: string) => Promise<string[]>
  /** The 5 choices, checked: real characters, and only this user's own finished animations. */
  design: (userId: string, picks: unknown) => Promise<FinalPick[]>
  /** The permanent link to a Portal's art, or null while it's still being stored. */
  art: (vault: Vault, record: MirrorRecord) => Promise<string | null>
  now?: () => number
}

export interface MirrorRequest { tokenId?: unknown; destination?: unknown; wallet?: unknown; picks?: unknown }

async function checked(d: MirrorDeps, user: MirrorUser, req: MirrorRequest) {
  const destination = destinationById(req.destination)
  const vault = destination && d.vault(destination.id)
  if (!destination || !vault) throw new MirrorError(400, "Portals can't be mirrored to that chain yet.")
  const tokenId = req.tokenId
  if (typeof tokenId !== 'number' || !Number.isInteger(tokenId) || tokenId < 1 || tokenId > PORTAL_SUPPLY) throw new MirrorError(400, "That Portal doesn't exist.")
  const wallets = await d.provenWallets(user.id, destination.walletChain)
  if (typeof req.wallet !== 'string' || !wallets.includes(req.wallet)) throw new MirrorError(400, `Link and verify that ${destination.name} wallet first.`)
  const design = await d.design(user.id, req.picks)
  return { destination, vault, tokenId, wallet: req.wallet, design }
}

function claimFor(user: MirrorUser, c: Awaited<ReturnType<typeof checked>>, owner: string, at: number): MirrorClaim {
  return {
    userId: user.id,
    account: user.account,
    tokenId: c.tokenId,
    owner,
    destination: c.destination.id,
    destinationName: c.destination.name,
    network: c.vault.network,
    destWallet: c.wallet,
    design: c.design,
    at,
  }
}

/** Step 1: the message to sign, and which wallet has to sign it. */
export async function mirrorChallenge(d: MirrorDeps, user: MirrorUser, req: MirrorRequest) {
  const c = await checked(d, user, req)
  const [item] = await c.vault.items(c.tokenId)
  if (!item || item.status === 'minting') throw new MirrorError(409, "This Portal's mirror isn't ready yet.")
  if (item.status !== 'vault') throw new MirrorError(409, ALREADY)
  const owner = await d.owner(c.tokenId)
  const at = (d.now ?? Date.now)()
  return { at, owner, message: mirrorMessage(claimFor(user, c, owner, at), d.secret) }
}

/** Step 2: check everything again, take the one record, and release the twin. */
export async function mirrorPortal(d: MirrorDeps, user: MirrorUser, req: MirrorRequest & { at?: unknown; signature?: unknown }): Promise<MirrorView> {
  const c = await checked(d, user, req)
  if (!isFresh(req.at, (d.now ?? Date.now)())) throw new MirrorError(400, 'That took too long. Please try again.')
  const owner = await d.owner(c.tokenId)
  // Written out again here, so an edited message can't match: only the signature comes from the browser.
  const message = mirrorMessage(claimFor(user, c, owner, req.at), d.secret)
  const signature = req.signature
  if (typeof signature !== 'string' || signature.length > 4000 || !(await isSigned('evm', tidyAddress('evm', owner)!, message, signature))) {
    throw new MirrorError(403, "The signature didn't come from the wallet that owns this Portal.")
  }

  const opened = await d.records.open({
    token_id: c.tokenId,
    dest_chain: c.destination.id,
    dest_network: c.vault.network,
    user_id: user.id,
    source_wallet: owner,
    dest_wallet: c.wallet,
    message,
    signature,
    design: c.design,
  })
  let record = opened
  if (!record) {
    const [existing] = await d.records.find(c.destination.id, c.vault.network, c.tokenId)
    if (!existing || existing.user_id !== user.id || existing.dest_wallet !== c.wallet) throw new MirrorError(409, ALREADY)
    record = existing
  }
  const item = await release(d, c.vault, record, opened !== null)
  return view(c.destination, c.vault, item, true)
}

/**
 * Null while its art is still being stored, or when the vault gave no clear answer: the record stays, and the claim
 * is asked again later.
 * A refusal clears the record only on the first try. Later, an earlier try may already have got through.
 */
async function release(d: MirrorDeps, vault: Vault, record: MirrorRecord, first: boolean): Promise<VaultItem | null> {
  let result
  try {
    const uri = await d.art(vault, record)
    if (!uri) return null
    result = await vault.release(record.token_id, record.dest_wallet, record.id, uri)
  } catch (e) {
    console.error(`portal mirror #${record.token_id} not answered:`, (e as Error).message)
    return null
  }
  if (!result.ok) {
    console.error(`portal mirror #${record.token_id} ${result.why}:`, result.detail)
    if (first || result.why === 'taken') await d.records.drop(record.id)
    throw result.why === 'taken' ? new MirrorError(409, ALREADY) : new MirrorError(503, LATER)
  }
  await settle(d, record, result.item)
  return result.item
}

async function settle(d: MirrorDeps, record: MirrorRecord, item: VaultItem): Promise<void> {
  if (item.status === 'released' && record.status !== 'released') await d.records.released(record.id, item.asset, item.releaseSignature)
}

function view(destination: Destination, vault: Vault, item: VaultItem | null | undefined, claimed: boolean): MirrorView {
  const state = item?.status === 'released' ? 'mirrored'
    : claimed || item?.status === 'releasing' ? 'progress'
    : item?.status === 'vault' ? 'available'
    : 'unavailable'
  return { destination: destination.id, state, link: item && state === 'mirrored' ? vault.link(item) : null }
}

/** The user's Portals and what each can still do. `tokenId` limits it to one, for watching a mirror finish. */
export async function mirrorScreen(d: MirrorDeps, user: MirrorUser, owned: PortalRow[], tokenId?: number): Promise<MirrorScreen> {
  const portals = owned.filter((p) => tokenId === undefined || Number(p.token_id) === tokenId)
  const open = DESTINATIONS.flatMap((destination) => {
    const vault = d.vault(destination.id)
    return vault ? [{ destination, vault }] : []
  })
  const columns = await Promise.all(open.map(async ({ destination, vault }) => {
    const [items, claims, wallets] = await Promise.all([
      vault.items(tokenId),
      d.records.find(destination.id, vault.network, tokenId),
      d.provenWallets(user.id, destination.walletChain),
    ])
    const byNumber = new Map(items.map((i) => [i.number, i]))
    // Catch up this user's claims, and ask again for any that never arrived or got stuck.
    await Promise.all(claims.map(async (claim) => {
      if (claim.user_id !== user.id || claim.status === 'released') return
      const known = byNumber.get(claim.token_id)
      if (known?.status === 'released') return settle(d, claim, known)
      const stuck = (d.now ?? Date.now)() - Date.parse(claim.created_at) > STUCK_MS
      if (known?.status !== 'vault' && !stuck) return
      const item = await release(d, vault, claim, false).catch(() => null)
      if (item) byNumber.set(claim.token_id, item)
    }))
    const claimed = new Set(claims.map((r) => r.token_id))
    const name = vault.network === 'mainnet' ? destination.name : `${destination.name} test network`
    return { destination, name, wallets, view: (n: number) => view(destination, vault, byNumber.get(n), claimed.has(n)) }
  }))
  return {
    destinations: columns.map((c) => ({ id: c.destination.id, name: c.name, wallets: c.wallets })),
    portals: portals.map((p) => ({
      tokenId: Number(p.token_id),
      tier: p.attributes[0].value,
      imageUrl: p.image_url,
      owner: p.owner,
      mirrors: columns.map((c) => c.view(Number(p.token_id))),
    })),
  }
}

/** Moves every unfinished claim on one chain along, for owners who closed the page. */
export async function finishMirrors(d: MirrorDeps, destination: Destination): Promise<{ waiting: number; finished: number }> {
  const vault = d.vault(destination.id)
  if (!vault) return { waiting: 0, finished: 0 }
  const claims = await d.records.find(destination.id, vault.network)
  let finished = 0
  for (const claim of claims) {
    const item = await release(d, vault, claim, false).catch(() => null)
    if (item?.status === 'released') finished++
  }
  return { waiting: claims.length - finished, finished }
}
