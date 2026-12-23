/** Shared by the browser and the server. */
import type { View } from '@/lib/panZoom'

export const PICKS = 5
export const PROMPT_MAX = 300

/** One of the 5 places: a character, and the animation chosen for it (null = the still picture). */
export interface Pick {
  image: string
  clip: string | null
  /** How the owner framed it. Missing on choices saved before framing existed. */
  view?: View
}

export type ClipStatus = 'unpaid' | 'making' | 'ready' | 'failed'

export interface ClipView {
  id: string
  image: string
  prompt: string
  status: ClipStatus
  video: string | null
  /** What to send and where, while unpaid. */
  pay: { divi: string; address: string } | null
}

export interface ClipPrice {
  usd: number
  /** Null while animations are free (testing). */
  divi: string | null
}

export interface DesignScreen {
  picks: Pick[]
  clips: ClipView[]
  /** Null when animations can't be sold right now. */
  price: ClipPrice | null
  divigo: boolean
}

/** What a finished Portal shows, in order. */
export interface PortalSlide {
  name: string
  image: string
  video: string | null
  view?: View
}
