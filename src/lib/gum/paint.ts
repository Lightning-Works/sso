/** The picture maker: draws every look that's waiting and hands it to GoBanq for permanent storage. Server only. */
import sharp from 'sharp'
import { loadFile } from '@/lib/portals/design/cover'
import { LAYERS, PICTURE } from './config'
import type { GumSeries } from './series'

/** `3-1-t12-1-5` is one picture number per layer, bottom layer first. Null for an ultra rare, whose art is a finished picture. */
export function layerFiles(look: string, layerOrder: string[]): string[] | null {
  const parts = look.split('-')
  if (parts.length !== layerOrder.length || !parts.every((p) => /^t?\d{1,3}$/.test(p))) return null
  return layerOrder.map((layer, i) => `${layer}/t${parts[i].replace('t', '')}.webp`)
}

/** Storage is free below this, so the test network's pictures are made to fit and cost nothing. */
const FREE_BYTES = 100_000

export async function drawLook(files: string[], free: boolean, load = (f: string) => loadFile(`${LAYERS}/${f}`)): Promise<Buffer> {
  const [bottom, ...rest] = await Promise.all(files.map(load))
  const { width, height } = await sharp(bottom).metadata()
  if (width !== PICTURE || height !== PICTURE) throw new Error(`gum layer ${files[0]} is ${width}x${height}`)
  const picture = await sharp(bottom).composite(rest.map((input) => ({ input }))).removeAlpha().png().toBuffer()
  if (!free) return sharp(picture).webp({ quality: 90 }).toBuffer()
  for (const quality of [60, 40, 25, 10]) {
    const small = await sharp(picture).resize(800).webp({ quality }).toBuffer()
    if (small.length < FREE_BYTES) return small
  }
  throw new Error('the test picture is over the free size')
}

/** Draws for up to `budgetMs`. What's left over is done by the next call. */
export async function paintWanted(series: GumSeries, budgetMs: number): Promise<{ drawn: number; left: number }> {
  const until = Date.now() + budgetMs
  const { layerOrder, looks } = await series.wanted()
  if (!looks.length) return { drawn: 0, left: 0 }
  const free = (await series.series()).network !== 'mainnet'
  const queue = looks.flatMap((look) => { const files = layerFiles(look, layerOrder); return files ? [{ look, files }] : [] })
  let drawn = 0
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let next = Date.now() < until ? queue.shift() : undefined; next; next = Date.now() < until ? queue.shift() : undefined) {
      try {
        await series.setPicture(next.look, await drawLook(next.files, free))
        drawn++
      } catch (e) {
        console.error(`gum picture ${next.look}:`, (e as Error).message)
      }
    }
  }))
  return { drawn, left: looks.length - drawn }
}
