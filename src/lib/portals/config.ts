/**
 * The LightningWorks Portal collection. To move Portals to a new contract, change it here.
 *
 * The Portals' original art links are dead and their tiers were never stored on chain in a
 * readable way, so both live here. Tiers were read from all 777 token links on 2026-Dec-21.
 */
export const PORTAL_CHAIN = 'Ethereum'
export const PORTAL_CONTRACT = '0xD59De7961d5a681A6980A69Ac057225F901cEa86'
export const PORTAL_SUPPLY = 777
/** With the extras, which exist only as mirrors. */
export const PORTAL_TOTAL = 1000
/** Sent with the first mirror of each Portal, at the going rate. See gifts.ts. */
export const GIFT_USD = 80
export const GIFT_TEXT = `$${GIFT_USD} of $LWT`
export const PORTAL_TAB_NAME = 'LIGHTNINGWORKS PORTALS'

export type PortalTier = 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary'

/** Every Portal not listed here is Common. */
const TIERS: [PortalTier, number[]][] = [
  ['Legendary', [271]],
  ['Epic', [32, 307, 312, 376, 387, 457, 543, 575, 598, 650, 651, 689, 712]],
  ['Rare', [8, 43, 109, 187, 238, 242, 252, 263, 272, 282, 293, 295, 316, 374, 400, 416, 428, 449, 453, 460, 461, 474, 486, 488, 533, 571, 581, 585, 596, 611, 622, 647, 649, 655, 662, 664, 687, 706, 725, 742, 744, 745]],
  ['Uncommon', [
    4, 11, 13, 18, 23, 29, 34, 41, 49, 56, 58, 61, 62, 75, 81, 100, 102, 105, 106, 114, 116, 117, 119, 133,
    136, 143, 145, 147, 155, 166, 177, 181, 206, 207, 208, 212, 214, 217, 229, 248, 251, 261, 267, 269, 273,
    276, 280, 296, 298, 299, 304, 310, 313, 325, 337, 345, 347, 348, 349, 351, 356, 364, 367, 368, 383, 386,
    390, 392, 399, 404, 406, 407, 417, 422, 425, 429, 432, 433, 434, 440, 446, 451, 456, 463, 466, 483, 491,
    496, 499, 501, 508, 512, 514, 516, 524, 526, 528, 531, 534, 539, 541, 546, 551, 553, 555, 564, 568, 574,
    576, 578, 579, 586, 589, 593, 597, 599, 603, 604, 605, 612, 613, 618, 620, 623, 625, 626, 627, 632, 633,
    636, 652, 657, 659, 665, 679, 683, 685, 692, 696, 701, 702, 704, 708, 713, 715, 718, 720, 721, 723, 727,
    728, 734, 747, 751, 752, 753, 756, 758, 761, 763, 765, 769, 773, 776,
  ]],
]
const TIER_BY_ID = new Map(TIERS.flatMap(([tier, ids]) => ids.map((id) => [id, tier] as const)))

export const portalTier = (id: number): PortalTier => TIER_BY_ID.get(id) ?? 'Common'
export const portalImage = (tier: PortalTier): string => `/portals/${tier.toLowerCase()}.webp`

/** The same address on Polygon is a different collection, so the chain must match too. */
export const isPortalContract = (chain: string, address: string): boolean =>
  chain.toLowerCase() === PORTAL_CHAIN.toLowerCase() && address.toLowerCase() === PORTAL_CONTRACT.toLowerCase()
