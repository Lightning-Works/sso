# LW-SSO style guide

**The look:** dark, black glass panels on a grey page, purple for anything active, Bebas Neue headings, Open Sans text.

**One place for styling:** `src/app/globals.css`. The named values are at the top (`--lw-...`), the shared classes below.
`src/lib/theme.ts` lets an app or company override some of them on the login page. Never write a colour, size, font or
shadow in a component: add a named value first. Older screens still have some written in; move them when you touch them.

| Need | Use |
|---|---|
| Button | `.lw-btn` with `.lw-btn-primary` (main action) or `.lw-btn-connect` (everything else) |
| Pop-up panel | `src/components/Modal.tsx` |
| Tabs | `.lw-tabs` and `.lw-tab` with `aria-selected` |
| Pick one from a short list | `.lw-choice-list` and `.lw-choice` with `aria-checked` |
| Text box | `.lw-input` (one line), `textarea.lw-input.lw-clip-prompt` (several) |
| Section and its title | `.lw-section`, `.lw-section-title` |
| Working | `.lw-dots` |
| Error, success | `.lw-error`, `.lw-success` |
| Choose pictures from a grid, numbered in order | `.lw-pick-grid`, `.lw-pick-card` with `aria-pressed`, `.lw-pick-tray` (`src/components/portals/CharacterChooser.tsx`) |
| Let someone zoom and move a picture, never leaving an empty edge | `src/components/PanZoom.tsx` (the maths is `src/lib/panZoom.ts`, also used by the server) |
| Big amount box with its coin and a Max button | `.lw-deposit-amount`, `.lw-deposit-input`, `.lw-deposit-unit` (`src/app/wallet/deposit/page.tsx`) |
| Numbered progress steps (done, working, failed) | `ol.lw-steps` with `li[data-state]` |
| Label and value rows (To, Fee) | `dl.lw-receipt.lw-deposit-summary` |
| Copy button | `src/components/CopyButton.tsx` |
| Add or make a Divi address | `src/components/divi/DiviNew.tsx`; show its secrets with `DiviReveal.tsx` |
| A Portal with its characters | `src/components/portals/PortalView.tsx` |
| NFT grid with menus and viewer | `src/components/NftGrid.tsx` |
| Dropdown, tooltip | None yet. Build a shared one before the first use |

**Rules:** no browser-default select, tooltip, alert or confirm. No information only on hover. Phone layout first. No
helper text or toasts unless Geoff asked. Links to other sites open in a new tab with `rel="noopener"`.
