/* eslint-disable @typescript-eslint/no-explicit-any -- copied file, kept the same as the original */
/**
 * GoBanq Assets reference client (TypeScript, Node 18+). No dependencies.
 *
 * Copied from Go-Banq/gobanq-assets client-kit (0.15.0). SERVER code only: never ship it, or the
 * app secret, to a browser.
 *
 *   const gb = new GoBanqAssetsClient({ baseUrl, appId, secret })
 *   const me = await gb.get('/v1/whoami')
 *   const r  = await gb.post('/v1/some/endpoint', body, { idempotencyKey: 'order-123-mint' })
 *
 * Idempotency keys: derive them from YOUR record (e.g. `reward-${rewardId}`), never random per
 * attempt, so a retry after a timeout can never create a second mint or upload.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export interface GoBanqClientOptions {
  baseUrl: string
  appId: string
  secret: string
  timeoutMs?: number
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
}

export class GoBanqApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable: boolean,
    readonly requestId?: string
  ) {
    super(message)
  }
}

export function signGoBanqRequest(
  secret: string,
  method: string,
  pathWithQuery: string,
  timestamp: string,
  nonce: string,
  body: Uint8Array
): string {
  const bodyHash = createHash('sha256').update(body).digest('hex')
  const canonical = [method.toUpperCase(), pathWithQuery, timestamp, nonce, bodyHash].join('\n')
  return createHmac('sha256', secret).update(canonical).digest('hex')
}

/** Verify a webhook GoBanq sent you. Pass the RAW body string exactly as received. */
export function verifyGoBanqWebhook(
  secret: string,
  headers: { timestamp?: string | null; signature?: string | null },
  rawBody: string,
  maxAgeMs = 5 * 60_000
): boolean {
  const { timestamp, signature } = headers
  if (!timestamp || !signature || !/^\d{13}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) return false
  if (Math.abs(Date.now() - Number(timestamp)) > maxAgeMs) return false
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}

export class GoBanqAssetsClient {
  constructor(private readonly opts: GoBanqClientOptions) {}

  get<T = any>(path: string): Promise<T> {
    return this.request<T>('GET', path)
  }

  post<T = any>(path: string, body: unknown, opts: { idempotencyKey?: string } = {}): Promise<T> {
    return this.request<T>('POST', path, Buffer.from(JSON.stringify(body)), 'application/json', opts.idempotencyKey)
  }

  /** Raw bytes (for uploads). */
  postBytes<T = any>(path: string, bytes: Uint8Array, contentType: string, opts: { idempotencyKey?: string } = {}): Promise<T> {
    return this.request<T>('POST', path, bytes, contentType, opts.idempotencyKey)
  }

  /** Poll a job until it is done or dead. */
  async waitForJob(jobId: string, opts: { timeoutMs?: number; intervalMs?: number } = {}): Promise<any> {
    const deadline = Date.now() + (opts.timeoutMs ?? 120_000)
    for (;;) {
      const { job } = await this.get<{ job: any }>(`/v1/jobs/${encodeURIComponent(jobId)}`)
      if (job.status === 'done' || job.status === 'dead') return job
      if (Date.now() > deadline) throw new GoBanqApiError(0, 'CLIENT_TIMEOUT', `job ${jobId} still ${job.status}`, true)
      await new Promise((r) => setTimeout(r, opts.intervalMs ?? 2000))
    }
  }

  private async request<T>(
    method: string,
    path: string,
    body: Uint8Array = new Uint8Array(0),
    contentType?: string,
    idempotencyKey?: string
  ): Promise<T> {
    const url = new URL(path, this.opts.baseUrl)
    const pathWithQuery = url.pathname + url.search
    const timestamp = Date.now().toString()
    const nonce = randomBytes(18).toString('base64url')
    const headers: Record<string, string> = {
      'x-gobanq-app': this.opts.appId,
      'x-gobanq-timestamp': timestamp,
      'x-gobanq-nonce': nonce,
      'x-gobanq-signature': signGoBanqRequest(this.opts.secret, method, pathWithQuery, timestamp, nonce, body),
    }
    if (contentType) headers['content-type'] = contentType
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey
    const f = this.opts.fetchImpl ?? fetch
    const res = await f(url.toString(), {
      method,
      headers,
      body: method === 'GET' ? undefined : (body as unknown as BodyInit),
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 30_000),
    })
    const text = await res.text()
    let json: any = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      throw new GoBanqApiError(res.status, 'BAD_RESPONSE', 'response was not JSON', res.status >= 500)
    }
    if (!res.ok) {
      const e = json?.error ?? {}
      throw new GoBanqApiError(res.status, e.code ?? 'HTTP_' + res.status, e.message ?? 'request failed', Boolean(e.retryable), json?.requestId)
    }
    return json as T
  }
}
