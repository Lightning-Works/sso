/** The 5 characters for a Portal nobody chooses for. Server only. */
import { randomInt } from 'crypto'
import { WHOLE } from '@/lib/panZoom'
import { CHARACTERS, sourceOf, type Character } from './catalog'
import type { FinalPick } from './picks'
import { PICKS } from './types'

/** 5 different characters, each as likely as any other however many pictures it has, then one of its pictures. */
export function randomPicks(from: Character[] = CHARACTERS, pick: (max: number) => number = randomInt): FinalPick[] {
  const left = [...Map.groupBy(from, (c) => `${c.universe}/${c.name}`).values()]
  return Array.from({ length: PICKS }, () => {
    const [pictures] = left.splice(pick(left.length), 1)
    const c = pictures[pick(pictures.length)]
    return { image: c.id, clip: null, view: WHOLE, name: c.name, source: sourceOf(c), video: null }
  })
}
