/** Gus Gum's settings. Odds, tiers and the boost formula live in GoBanq's series rules, not here. */

/** False while it's being built: only superadmins can use it. */
export const GUM_OPEN = false

/** The sites whose page may call /api/gum from a browser. */
export const GUM_ORIGINS = ['https://dev.lightningworks.io', 'https://lightningworks.io', 'https://www.lightningworks.io', 'https://gusgum.com', 'https://www.gusgum.com']

/** Where the picture maker reads the 1200 px layers: <folder>/<Layer>/t<n>.webp */
export const LAYERS = 'https://dev.lightningworks.io/gum/art/1200'
export const PICTURE = 1200

export const LWT_MINT = 'Z7VPiaavgGe73ab7S9C6uEhT24WB8zGSXCL644p3HN7'
