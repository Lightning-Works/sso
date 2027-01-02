/** Gus Gum inside GoBanq. Server only. This app is the only one GoBanq trusts about who a person is and which wallets are theirs. */
import { GoBanqAssetsClient } from '@/lib/gobanq/assetsClient'

export interface Gum { number: number; name: string; tier: number; tierName: string; traits: Record<string, number>; ultraRare: number | null; look: string; generation: number; status: 'undecided' | 'minting' | 'live' | 'burned'; decideBy: string | null; animated: boolean; assetId: string | null }
export interface Pack { grantId: string; size: number; kind: string; reason: string; status: 'held' | 'opening' | 'opened' | 'expired'; expiresAt: string | null; numbers: number[] }
export interface Forge { forgeId: string; status: 'signing' | 'burning' | 'drawing' | 'done' | 'expired'; tier: number; keep: number; burn: number; boostPpm: number; burnSignature: string | null; result: { tier: number; jump: number; extra: boolean } | null }
export interface Holdings { lwt: number; portal: boolean }

/** Null until it's connected. */
export function gumSeries() {
  const { GOBANQ_ASSETS_URL: baseUrl, GOBANQ_ASSETS_APP_ID: appId, GOBANQ_ASSETS_SECRET: secret, GUM_SERIES: slug } = process.env
  if (!baseUrl || !appId || !secret || !slug) return null
  const api = new GoBanqAssetsClient({ baseUrl, appId, secret, timeoutMs: 20_000 })
  const S = `/v1/series/${encodeURIComponent(slug)}`
  // Every step is safe to repeat by itself, so each call gets its own key; a gift is made safe by its `ref`.
  const post = <T>(path: string, body: object) => api.post<T>(`${S}${path}`, body, { idempotencyKey: `gum-${crypto.randomUUID()}` })
  return {
    api,
    series: () => api.get<{ network: string; rules: object; remaining: number[] } & Record<string, unknown>>(S),
    person: (personId: string) => api.get<{ packs: Pack[]; items: Gum[] }>(`${S}/people/${personId}`),
    wallet: (address: string, page: number) => api.get<{ more: boolean; items: Gum[] }>(`${S}/wallets/${address}?page=${page}`),
    /** The person's starter wallet, made on first use. GoBanq keeps its key and pays its fees. */
    starterWallet: async (personId: string) => (await api.post<{ address: string }>('/v1/wallets', { personId }, { idempotencyKey: `gum-${crypto.randomUUID()}` })).address,
    send: (b: { personId: string; wallet: string; number: number; to: string }) => post<{ number: number; to: string; signature: string }>('/send', b),
    give: (b: { personId: string; packs: number; ref: string; reason: string }) => post<Pack>('/give', b),
    /** Single gums instead of a whole pack. */
    giveGum: (b: { personId: string; count: number; ref: string; reason: string }) => post<Pack>('/give', b),
    open: (personId: string, grantId: string, wallet: string) => post<Pack>(`/packs/${grantId}/open`, { personId, wallet }),
    keep: (personId: string, numbers: number[]) => post<{ items: Gum[] }>('/keep', { personId, numbers }),
    startForge: (b: { personId: string; wallet: string; numbers: [number, number]; holdings: Holdings }) => post<{ forge: Forge; odds: object[]; losesAnimation: boolean; losesUltraRare: boolean; transaction: string | null }>('/forges', b),
    submitForge: (personId: string, forgeId: string, transaction: string) => post<Forge>(`/forges/${forgeId}/submit`, { personId, transaction }),
    forge: (personId: string, forgeId: string) => api.get<Forge>(`${S}/people/${personId}/forges/${forgeId}`),
    wanted: () => api.get<{ layerOrder: string[]; looks: string[] }>(`${S}/looks/wanted`),
    async setPicture(look: string, picture: Buffer) {
      const { upload } = await api.postBytes<{ upload: { uploadId: string } }>('/v1/storage/uploads', picture, 'image/webp', { idempotencyKey: `gum-${crypto.randomUUID()}` })
      await post('/looks', { look, imageUploadId: upload.uploadId })
    },
  }
}
export type GumSeries = NonNullable<ReturnType<typeof gumSeries>>
