/**
 * Base URL of the Kinet.ink chat window. It must be the same Kinet.ink that
 * api/admin/admin-keys/train teaches, or the chat never sees what was taught.
 * (Until 2026-Dec-22 this was the retired kinetink.lovable.app copy, with its own database.)
 * Overridable via env.
 */
export const CHAT_EMBED_BASE =
  process.env.NEXT_PUBLIC_KINET_EMBED_BASE || 'https://kinet.ink'

/**
 * Exact origin of the chat embed, derived from CHAT_EMBED_BASE so it follows
 * the env override (and the next Kinet rename) automatically.
 *
 * Used for BOTH directions of the identity handshake:
 *  - inbound: only trust messages whose origin matches this exactly.
 *  - outbound: never post identity to a '*' target.
 *
 * A substring test (`origin.includes('lovable.app')`) is NOT safe — it also
 * matches attacker-controlled hosts such as https://evil-lovable.app.bad.com,
 * which would let any page that framed us harvest the user's identity.
 * Empty string if the base is unparseable, in which case the handshake is
 * disabled rather than falling open.
 */
export const CHAT_EMBED_ORIGIN: string = (() => {
  try {
    return new URL(CHAT_EMBED_BASE).origin
  } catch {
    return ''
  }
})()

/** True only for the exact chat-embed origin. Fails closed. */
export function isChatEmbedOrigin(origin: string): boolean {
  return CHAT_EMBED_ORIGIN !== '' && origin === CHAT_EMBED_ORIGIN
}
