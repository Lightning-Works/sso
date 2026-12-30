/** Kinetink's image-to-video service (its portal-i2v function). Server only. */
import { pictureUrl } from './catalog'

const URL = 'https://matteqdhinpiwfnvxaef.supabase.co/functions/v1/portal-i2v'

export type Progress = { state: 'making' } | { state: 'failed'; why: string } | { state: 'ready'; video: Buffer }

export const animatorReady = (): boolean => !!process.env.KINETINK_PORTAL_KEY

async function call<T>(body: object): Promise<T> {
  const res = await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-portal-key': process.env.KINETINK_PORTAL_KEY ?? '' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(45_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`animator ${res.status}: ${data.error ?? ''}`)
  return data as T
}

export const animator = {
  /** False when the prompt asks for something that can't go in a Portal. Throws if it couldn't be checked. */
  allowed: async (prompt: string): Promise<boolean> => (await call<{ ok: boolean }>({ action: 'check', prompt })).ok === true,
  start: async (image: string, prompt: string): Promise<string> => (await call<{ job: string }>({ action: 'start', image_url: pictureUrl(image), prompt })).job,
  /** A finished clip has been looked at against its picture before it comes back. */
  async progress(job: string, image: string): Promise<Progress> {
    const r = await call<{ state: 'making' | 'failed' | 'ready'; error?: string; video?: string }>({ action: 'status', job, image_url: pictureUrl(image) })
    if (r.state === 'ready' && r.video) return { state: 'ready', video: Buffer.from(r.video, 'base64') }
    return r.state === 'failed' || r.state === 'ready' ? { state: 'failed', why: r.error ?? 'no video' } : { state: 'making' }
  },
}
export type Animator = typeof animator
