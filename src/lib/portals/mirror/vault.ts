/** The GoBanq vaults that hold the mirrors, one per destination chain. Server only. */
import { GoBanqApiError, GoBanqAssetsClient } from '@/lib/gobanq/assetsClient'
import type { PortalTier } from '../config'
import type { DestinationId } from './destinations'

export interface VaultItem {
  number: number
  tier: PortalTier
  asset: string
  status: 'minting' | 'vault' | 'releasing' | 'released'
  releaseSignature: string | null
}

/** `taken`: another claim has it. `refused`: nothing was released and nothing will be. */
export type ReleaseResult = { ok: true; item: VaultItem } | { ok: false; why: 'taken' | 'refused'; detail: string }

export interface Vault {
  network: string
  /** All of them, or just one. */
  items(tokenId?: number): Promise<VaultItem[]>
  /** GoBanq itself, for storing the art. */
  api: GoBanqAssetsClient
  /** Sends it with this art link, locked for good. Safe to repeat with the same claim. Throws when the outcome isn't known. */
  release(tokenId: number, to: string, claimRef: string, uri: string): Promise<ReleaseResult>
  link(item: Pick<VaultItem, 'asset'>): string
}

function solanaVault(): Vault | null {
  const { GOBANQ_ASSETS_URL: baseUrl, GOBANQ_ASSETS_APP_ID: appId, GOBANQ_ASSETS_SECRET: secret, PORTAL_MIRROR_SOLANA_SET: setId, PORTAL_MIRROR_SOLANA_NETWORK: network } = process.env
  if (!baseUrl || !appId || !secret || !setId || !network) return null
  const api = new GoBanqAssetsClient({ baseUrl, appId, secret, timeoutMs: 15_000 })
  const set = `/v1/mirrors/sets/${setId}/items`
  return {
    network,
    api,
    async items(tokenId) {
      const range = tokenId ? `?from=${tokenId}&to=${tokenId}` : ''
      return (await api.get<{ items: VaultItem[] }>(`${set}${range}`)).items
    },
    async release(tokenId, to, claimRef, uri) {
      try {
        // GoBanq replays its first answer for a repeated key, so each call gets its own. The claim
        // itself is what makes repeating safe.
        const { item } = await api.post<{ item: VaultItem }>(`${set}/${tokenId}/release`, { to, claimRef, uri, lock: true }, { idempotencyKey: `portal-${claimRef}-${Date.now()}` })
        return { ok: true, item }
      } catch (e) {
        if (!(e instanceof GoBanqApiError)) throw e
        if (e.code === 'ALREADY_MIRRORED') return { ok: false, why: 'taken', detail: e.message }
        if (['VALIDATION', 'NOT_IN_VAULT', 'NOT_FOUND', 'FORBIDDEN'].includes(e.code)) return { ok: false, why: 'refused', detail: `${e.code}: ${e.message}` }
        throw e
      }
    },
    link: ({ asset }) => `https://explorer.solana.com/address/${asset}${network === 'mainnet' ? '' : `?cluster=${network}`}`,
  }
}

/** Null while a destination isn't connected, which keeps it off the screen. */
export function vaultFor(destination: DestinationId): Vault | null {
  return { solana: solanaVault }[destination]()
}
