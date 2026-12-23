import type { PortalTier } from '../config'

/** How wide the picture behind the frame is, compared to the Portal. The frame's glowing edge covers the rest. */
export const FRAME_HOLE = 0.56
export const frameUrl = (tier: PortalTier | string): string => `/portals/frames/${tier.toLowerCase()}.webp`
