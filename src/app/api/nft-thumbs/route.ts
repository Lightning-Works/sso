import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import sharp from 'sharp'
import { createClient } from '@/lib/supabase/server'

// Public-data image cache — no per-user data, so the service role (bypasses
// RLS) is correct here, same as gates/loans/comics. The cookie-bound anon
// client used before couldn't write to storage for anonymous visitors,
// which silently broke thumbnail generation for everyone (upload always
// failed → every NFT card and modal fell back to hotlinking the wallet's
// raw external image gateway, which is what actually breaks in-browser).
const supabaseAdmin = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

// All downloads for a batch request run concurrently (see below), capped
// individually by DOWNLOAD_TIMEOUT — give the function enough wall-clock
// room for a slow gateway response to still land instead of getting killed
// mid-request.
export const maxDuration = 60

const BUCKET = 'nft-thumbs'
const MAX_STATIC_SIZE = 800
const ANIM_SIZE = 500          // animated frames are smaller (many frames × pixels)
const ANIM_MAX_FRAMES = 48     // hard upper bound on frames
const ANIM_PIXEL_BUDGET = 45_000_000 // decoded pixels (frames × w × h) per encode — keep small so several can run without exhausting serverless disk
const GEN_CONCURRENCY = 2      // heavy animated encodes run at most this many at once
const WEBP_QUALITY = 80
const DOWNLOAD_TIMEOUT = 20000
// Refuse "image bombs" (tiny files that decode to billions of pixels). Real NFT art, even long animations, is far below this.
const MAX_INPUT_PIXELS = 500_000_000

// "boomerang" mode: play the animation forward, then in reverse, at half speed —
// a smoother, nicer loop than a hard forward cut. Baked into the webp so a plain
// <img> (thumbnail AND modal) gets it with zero client cost. Frames are extracted
// one page at a time (low memory), spanning the WHOLE animation (so timing stays
// right, not sped up by truncation).
const BOOM_SIZE = 340          // px — crisp in a grid tile, acceptable upscaled in the modal
const BOOM_FWD_FRAMES = 90     // max frames kept for the forward pass (keeps ALL frames for typical <=90-frame cards, so motion stays smooth rather than choppy; larger sources are strided down)
const BOOM_SLOW = 2           // 2 = half speed
const BOOM_MAX_DECODE = 130_000_000 // frames × w × h ceiling; above this, fall back to a static frame

// Bump when the thumbnail encoding changes so existing cached thumbs are
// regenerated under a new key. a5 = adaptive frame cap + limited concurrency, so
// batches of big animations don't collectively run the disk out of space (which
// silently dropped many cards to a static frame).
const THUMB_VERSION = 'a5'

interface ThumbRequest {
  id: string
  imageUrl: string | null
  chain: string
}

function thumbPath(chain: string, id: string, mode: string): string {
  const safe = id.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 200)
  const suffix = mode === 'boomerang' ? 'b' : ''
  return `${chain.toLowerCase().replace(/[^a-z0-9]/g, '')}/${safe}.${THUMB_VERSION}${suffix}.webp`
}

// Public IPFS gateways, in preference order. The wallet hands us dweb.link URLs,
// but those (and ipfs.io) frequently rate-limit (HTTP 429) server-side, which
// silently failed thumbnail generation for any not-yet-cached NFT. When a URL is
// an /ipfs/<cid> link we walk these gateways until one returns the image, so a
// single gateway being throttled no longer breaks thumbnails.
const IPFS_GATEWAYS = [
  'https://gateway.pinata.cloud/ipfs/',
  'https://dweb.link/ipfs/',
  'https://ipfs.io/ipfs/',
  'https://atomichub-ipfs.com/ipfs/',
  'https://cloudflare-ipfs.com/ipfs/',
]
function ipfsCid(url: string): string | null {
  const m = url.match(/\/ipfs\/(.+)$/)
  return m ? m[1] : null
}

// Only public web addresses: no local, private-network or non-web links.
function isPublicWebUrl(raw: string): boolean {
  let u: URL
  try { u = new URL(raw) } catch { return false }
  if (u.protocol === 'data:') return true // on-chain art embedded in the link itself
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false
  if (h.includes(':')) return !/^(::1?|f[cd]|fe80|::ffff:)/.test(h) // IPv6 literals
  const ip = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (!ip) return /[a-z]/.test(h)
  const [a, b] = [Number(ip[1]), Number(ip[2])]
  return !(a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224)
}

async function fetchImageOnce(url: string): Promise<Buffer | null> {
  if (!isPublicWebUrl(url)) return null
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT)
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'LightningWorks-SSO/1.0' },
    })
    clearTimeout(timeout)
    if (!res.ok) return null // 429/5xx from a throttled gateway → try the next one
    const contentType = res.headers.get('content-type') || ''
    if (contentType.startsWith('video/')) return null
    const buffer = Buffer.from(await res.arrayBuffer())
    if (buffer.length < 100 || buffer.length > 35_000_000) return null
    return buffer
  } catch {
    return null
  }
}

async function fetchImageOrThrow(url: string): Promise<Buffer> {
  const b = await fetchImageOnce(url)
  if (!b) throw new Error('no image')
  return b
}

async function downloadImage(url: string): Promise<Buffer | null> {
  const cid = ipfsCid(url)
  if (!cid) return fetchImageOnce(url)
  // Race a few gateways at once and take the first that returns a real image —
  // one gateway being throttled (429) no longer stalls the whole download, which
  // is what made generation so slow that most cards timed out before finishing.
  const origin = (() => { try { return new URL(url).origin + '/ipfs/' } catch { return null } })()
  const gateways = [...new Set([...(origin ? [origin] : []), ...IPFS_GATEWAYS])].slice(0, 4)
  try {
    return await Promise.any(gateways.map(g => fetchImageOrThrow(g + cid)))
  } catch {
    return null
  }
}

// Build a forward-then-reverse (boomerang), half-speed animated webp. Frames are
// pulled one page at a time to keep memory low, and span the entire source so the
// motion plays at the true (halved) speed rather than a truncated fast loop.
async function generateBoomerang(imageBuffer: Buffer): Promise<Buffer | null> {
  try {
    const meta = await sharp(imageBuffer, { animated: true, limitInputPixels: MAX_INPUT_PIXELS }).metadata()
    const n = meta.pages || 1
    const W = meta.width || 0
    const pageH = meta.pageHeight || (meta.height && n ? Math.round(meta.height / n) : 0)
    if (n < 2 || !W || !pageH) return null
    if (n * W * pageH > BOOM_MAX_DECODE) return null // too big to decode safely → caller uses a static frame

    // Keep frames evenly across the whole animation (K-stride), so timing is preserved.
    const K = Math.max(1, Math.ceil(n / BOOM_FWD_FRAMES))
    const idxs: number[] = []
    for (let i = 0; i < n; i += K) idxs.push(i)

    const frames: Buffer[] = []
    for (const i of idxs) {
      frames.push(await sharp(imageBuffer, { page: i, pages: 1, limitInputPixels: MAX_INPUT_PIXELS })
        .resize({ width: BOOM_SIZE, height: BOOM_SIZE, fit: 'inside', withoutEnlargement: true })
        .png().toBuffer())
    }
    if (frames.length < 2) return null

    // forward, then reverse (excluding the two endpoints so they don't double up)
    const order = frames.length > 2 ? [...frames, ...frames.slice(1, -1).reverse()] : [...frames, frames[0]]
    const src0 = (meta.delay && meta.delay.length ? meta.delay[0] : 0) || 70
    const per = Math.min(1000, Math.max(50, Math.round(src0 * K * BOOM_SLOW)))
    return await sharp(order, { join: { animated: true } })
      .webp({ quality: WEBP_QUALITY, loop: 0, delay: order.map(() => per), effort: 3 })
      .toBuffer()
  } catch {
    return null
  }
}

async function generateThumb(imageBuffer: Buffer, mode = 'default'): Promise<Buffer | null> {
  // Boomerang mode: forward-then-reverse, half-speed webp. Falls through to the
  // normal path (or a static frame) if the source is static or too big.
  if (mode === 'boomerang') {
    const boom = await generateBoomerang(imageBuffer)
    if (boom) return boom
  }
  // Preserve animation: read every frame ({ animated: true }) and re-encode to an
  // animated webp. Some animated files can trip the animated pipeline, so fall
  // back to a static frame rather than producing no thumbnail at all.
  // Animated sources: cap the number of frames so libvips' temp usage fits the
  // serverless disk (a 120-frame 1080x1440 webp otherwise fails with 'No space
  // left on device'). Static sources / any failure fall through to a still frame.
  try {
    const meta = await sharp(imageBuffer, { animated: true, limitInputPixels: MAX_INPUT_PIXELS }).metadata()
    const total = meta.pages || 1
    if (total > 1) {
      // Frames that fit the disk budget for THIS source's frame size, so big-frame
      // animations (Magori) use fewer frames rather than failing to a static frame.
      const fw = meta.width || 1000
      const fh = meta.pageHeight || Math.round((meta.height || 1000) / total) || 1000
      const byBudget = Math.max(1, Math.floor(ANIM_PIXEL_BUDGET / (fw * fh)))
      const pages = Math.min(total, ANIM_MAX_FRAMES, byBudget)
      return await sharp(imageBuffer, { animated: true, pages, limitInputPixels: MAX_INPUT_PIXELS })
        .resize({ width: ANIM_SIZE, height: ANIM_SIZE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: WEBP_QUALITY })
        .toBuffer()
    }
  } catch { /* fall through to a static frame */ }
  try {
    return await sharp(imageBuffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .resize({ width: MAX_STATIC_SIZE, height: MAX_STATIC_SIZE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer()
  } catch {
    return null
  }
}

export async function POST(request: Request) {
  const supabase = supabaseAdmin

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const action = (body.action as string) || 'generate'
  // Optional rendering mode. 'boomerang' = forward-then-reverse, half-speed webp.
  const mode = body.anim === 'boomerang' ? 'boomerang' : 'default'

  // ── Single NFT refresh ──
  if (action === 'refresh') {
    // Replacing an existing picture needs a signed-in person.
    const { data: { user } } = await (await createClient()).auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
    const nft = body.nft as ThumbRequest | undefined
    if (!nft?.imageUrl) {
      return NextResponse.json({ error: 'No image URL' }, { status: 400 })
    }

    try {
      const path = thumbPath(nft.chain, nft.id, mode)
      const imageBuffer = await downloadImage(nft.imageUrl)
      if (!imageBuffer) {
        return NextResponse.json({ error: 'Failed to download image' }, { status: 502 })
      }

      const thumb = await generateThumb(imageBuffer, mode)
      if (!thumb) {
        return NextResponse.json({ error: 'Failed to process image' }, { status: 502 })
      }

      const { error } = await supabase.storage.from(BUCKET).upload(path, thumb, {
        contentType: 'image/webp',
        upsert: true,
      })
      if (error) {
        return NextResponse.json({ error: 'Failed to upload thumbnail' }, { status: 500 })
      }

      const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(path)
      return NextResponse.json({ thumbUrl: urlData.publicUrl + '?v=' + Date.now() })
    } catch (e) {
      console.error('Thumb refresh error:', e)
      return NextResponse.json({ error: 'Internal error' }, { status: 500 })
    }
  }

  // ── Batch generate ──
  const nfts = (body.nfts as ThumbRequest[]) || []
  if (nfts.length === 0) {
    return NextResponse.json({ thumbs: {} })
  }

  const thumbs: Record<string, string> = {}

  // Check which thumbnails already exist
  const existingSet = new Set<string>()
  const chainDirs = [...new Set(nfts.map(n => n.chain.toLowerCase().replace(/[^a-z0-9]/g, '')))]
  for (const dir of chainDirs) {
    try {
      const { data: files } = await supabase.storage.from(BUCKET).list(dir, { limit: 1000 })
      if (files) {
        for (const f of files) existingSet.add(`${dir}/${f.name}`)
      }
    } catch { /* bucket may not exist yet */ }
  }

  // Return existing thumb URLs, queue missing ones
  const toGenerate: ThumbRequest[] = []
  for (const nft of nfts) {
    if (!nft.imageUrl) continue
    const path = thumbPath(nft.chain, nft.id, mode)
    if (existingSet.has(path)) {
      const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(path)
      thumbs[nft.id] = urlData.publicUrl
    } else {
      toGenerate.push(nft)
    }
  }

  // Generate missing thumbnails with LIMITED concurrency. Animated encodes are
  // heavy (many frames spill to libvips temp); running them all at once exhausts
  // the serverless disk and silently drops cards to a static frame. A small pool
  // keeps disk/memory bounded while still overlapping downloads.
  const genOne = async (nft: ThumbRequest) => {
    try {
      const imageBuffer = await downloadImage(nft.imageUrl!)
      if (!imageBuffer) return
      const thumb = await generateThumb(imageBuffer, mode)
      if (!thumb) return
      const path = thumbPath(nft.chain, nft.id, mode)
      const { error } = await supabase.storage.from(BUCKET).upload(path, thumb, { contentType: 'image/webp', upsert: true })
      if (!error) {
        const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(path)
        thumbs[nft.id] = urlData.publicUrl
      }
    } catch { /* skip failed thumbnails silently */ }
  }
  const queue = [...toGenerate]
  await Promise.all(Array.from({ length: Math.min(GEN_CONCURRENCY, queue.length) }, async () => {
    while (queue.length) { const nft = queue.shift(); if (nft) await genOne(nft) }
  }))

  // No cleanup here — cleanup should be a separate admin action,
  // not per-request, to avoid deleting valid thumbs from other views/pages

  return NextResponse.json({ thumbs })
}
