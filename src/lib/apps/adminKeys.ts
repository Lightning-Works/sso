/** Browser side of the character admin keys. The keys themselves never come back from the server. */
export type KeyOwner = { kind: 'app' | 'character'; id: number }

/** Which apps and characters have a key set, by id. */
export interface KeyStatus {
  apps: number[]
  characters: number[]
  /** Apps with a DiviGo API secret. */
  secrets: number[]
}

/** Shown in the key box when one is saved. Sending it back means "leave it as it is". */
export const SAVED_KEY = '••••••••••••••••'

const URL = '/api/admin/admin-keys'

async function read<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as T
}

const post = (path: string, body: object) =>
  fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const keyStatus = async () => read<KeyStatus>(await fetch(URL, { cache: 'no-store' }))

/**
 * Saves a typed key; emptying the box removes it; an untouched box does nothing. `had` is whether
 * one was known to be set: if that's unknown, an empty box must not wipe a key we couldn't see.
 */
export async function saveAdminKey(owner: KeyOwner, typed: string, had?: boolean): Promise<void> {
  if (typed === SAVED_KEY || (!typed.trim() && !had)) return
  await read(await post(URL, { ...owner, key: typed.trim() }))
}

export const trainCharacter = async (owner: KeyOwner, text: string) =>
  read<{ chunksProcessed?: number }>(await post(`${URL}/train`, { ...owner, text }))
