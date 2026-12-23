/**
 * The characters an owner can put inside a Portal. The list comes from
 * /Users/geoffreymccabe/lightningworks-portal-art (catalog.json there is copied here), and the pictures are in the
 * `portal-art` storage. An id is permanent: mirrored Portals point at it, so never rename or remove one.
 */
import list from './catalog.json'

export interface Character {
  id: string
  name: string
  universe: string
  comic: string | null
  villain: boolean
}

/** Everyone's first picture, then everyone's second, and so on, so the grid starts with the whole cast. */
function castFirst(all: Character[]): Character[] {
  const seen = new Map<string, number>()
  const turn = all.map((c) => {
    const n = seen.get(c.name) ?? 0
    seen.set(c.name, n + 1)
    return n
  })
  return all.map((c, i) => ({ c, turn: turn[i] })).sort((a, b) => a.turn - b.turn).map(({ c }) => c)
}

export const CHARACTERS = castFirst(list as Character[])
const BY_ID = new Map(CHARACTERS.map((c) => [c.id, c]))
export const characterById = (id: string): Character | undefined => BY_ID.get(id)

const ART = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/portal-art`
export const pictureUrl = (id: string): string => `${ART}/library/${id}.webp`
export const thumbUrl = (id: string): string => `${ART}/thumbs/${id}.webp`
export const clipUrl = (path: string): string => `${ART}/${path}`

/** What the character is from. A comic that already names its universe ("Siege: Flamma") stands alone. */
export function sourceOf(c: Character): string {
  if (!c.comic || c.comic === c.universe) return c.universe
  return c.comic.startsWith(c.universe.split(' ')[0]) ? c.comic : `${c.universe}, ${c.comic}`
}
