/**
 * Copies a finished Portal's art to Arweave through GoBanq, so nothing it shows depends on us staying online.
 * Each call goes as far as it can: files first, then the page that shows them, then the NFT's own data. Server only.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { GoBanqAssetsClient } from '@/lib/gobanq/assetsClient'
import type { PortalTier } from '../config'
import { clipUrl, pictureUrl } from './catalog'
import { drawCover, loadFile } from './cover'
import { frameUrl } from './frame'
import { SITE, portalViewPath } from './links'
import { nftJson } from './nftJson'
import { slides, type FinalPick } from './picks'
import { viewerPage } from './viewer'

/** `done`: GoBanq has read the exact file back from Arweave. */
interface Stored { upload: string; url: string | null; done: boolean }
type Files = Record<string, Stored>
interface Upload { uploadId: string; status: string; url: string | null }

export interface ArtRequest { chain: string; network: string; tokenId: number; tier: PortalTier; design: FinalPick[] }

/** The NFT's permanent link, or null while the copy is still being made. */
export async function permanentArt(db: SupabaseClient, api: GoBanqAssetsClient, p: ArtRequest): Promise<string | null> {
  const key = { dest_chain: p.chain, dest_network: p.network, token_id: p.tokenId }
  const { data, error } = await db.from('portal_art').select('files, uri').match(key).maybeSingle()
  if (error) throw new Error(`portal_art: ${error.message}`)
  if (data?.uri) return data.uri

  const files: Files = data?.files ?? {}
  const before = JSON.stringify(files)
  const state = ({ uploadId, status, url }: Upload): Stored => ({ upload: uploadId, url, done: status === 'available' && !!url })

  /** Adds what's missing and checks on the rest. True once every one is stored. */
  async function store(wanted: Record<string, { type: string; bytes: () => Promise<Buffer> }>): Promise<boolean> {
    const results = await Promise.allSettled(Object.entries(wanted).map(async ([name, { type, bytes }]) => {
      if (files[name]?.done) return
      if (files[name]) {
        const { upload } = await api.get<{ upload: Upload }>(`/v1/storage/uploads/${files[name].upload}`)
        if (upload.status === 'failed') delete files[name] // sent again next time
        else files[name] = state(upload)
        return
      }
      // GoBanq keeps one copy of identical files, so sending one twice costs nothing extra.
      const { upload } = await api.postBytes<{ upload: Upload }>('/v1/storage/uploads', await bytes(), type, { idempotencyKey: `portal-art-${crypto.randomUUID()}` })
      files[name] = state(upload)
    }))
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) console.error(`portal art #${p.tokenId}:`, (failed.reason as Error).message)
    return Object.keys(wanted).every((name) => files[name]?.done)
  }

  const shown = slides(p.design)
  const frame = `${SITE}${frameUrl(p.tier)}`
  const picture = (id: string) => ({ type: 'image/webp', bytes: () => loadFile(pictureUrl(id)) })
  const clip = (path: string) => ({ type: 'video/mp4', bytes: () => loadFile(clipUrl(path)) })
  let uri: string | null = null

  if (await store({
    frame: { type: 'image/webp', bytes: () => loadFile(frame) },
    cover: { type: 'image/webp', bytes: () => drawCover(shown[0], frame) },
    ...Object.fromEntries(p.design.map((d) => [`picture:${d.image}`, picture(d.image)])),
    ...Object.fromEntries(p.design.flatMap((d) => (d.video ? [[`clip:${d.video}`, clip(d.video)]] : []))),
  })) {
    const permanent = p.design.map((d, i) => ({ ...shown[i], image: files[`picture:${d.image}`].url!, video: d.video && files[`clip:${d.video}`].url! }))
    if (await store({ view: { type: 'text/html', bytes: async () => Buffer.from(viewerPage(`LW Portal #${p.tokenId}`, files.frame.url!, permanent)) } })) {
      const json = nftJson({ tokenId: p.tokenId, tier: p.tier, design: p.design, slides: permanent }, {
        image: files.cover.url!, view: files.view.url!, site: `${SITE}${portalViewPath(p.chain, p.network, p.tokenId)}`,
      })
      if (await store({ json: { type: 'application/json', bytes: async () => Buffer.from(JSON.stringify(json)) } })) uri = files.json.url
    }
  }

  if (uri || JSON.stringify(files) !== before) {
    const { error: e } = await db.from('portal_art').upsert({ ...key, files, uri, updated_at: new Date().toISOString() })
    if (e) throw new Error(`portal_art: ${e.message}`)
  }
  return uri
}
