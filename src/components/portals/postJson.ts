/** Sends JSON to our own server. Its refusals are written for the user, so they're thrown as they are. */
export async function postJson<T>(path: string, body: object, method: 'POST' | 'PUT' = 'POST'): Promise<T> {
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
  return data as T
}
