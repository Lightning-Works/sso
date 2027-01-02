# LightningWorks SSO — API Reference

**Base URL:** `https://sso.lightningworks.io`

All API endpoints accept and return JSON. CORS is enabled on public endpoints.

---

## Authentication

### POST `/api/verify` — Verify User Token

Verifies a JWT token from SSO login. Used by external apps to validate users.

**CORS:** Enabled (all origins)

**Request:**
```json
{
  "token": "eyJhbGciOi..."
}
```

**Response (200):**
```json
{
  "valid": true,
  "user": {
    "id": "uuid",
    "email": "player@email.com",
    "username": "gandalfskywalker",
    "display_name": "GandalfSkywalker",
    "role": "user",
    "avatar_url": "https://...",
    "avatar_outer_color": "#ff6600",
    "avatar_inner_color": "#3366ff",
    "avatar_pan_x": 0.5,
    "avatar_pan_y": 0.5,
    "avatar_zoom": 1.0,
    "created_at": "2026-03-19T...",
    "last_sign_in": "2026-03-19T..."
  }
}
```

**Error (401):** `{ "error": "Invalid token" }`

---

## User Data

### GET `/api/user/profile` — Get User Profile

**Query Parameters:** `username=xxx` OR `id=uuid` (one required)

**Response (200):**
```json
{
  "user": {
    "id": "uuid",
    "username": "gandalfskywalker",
    "display_name": "GandalfSkywalker",
    "avatar_url": "https://...",
    "created_at": "2026-03-19T..."
  }
}
```

### GET `/api/user/wallets` — Get User's Connected Wallets

Returns all connected wallet addresses across EVM (Ethereum, Polygon, Base, Core, SKALE), Solana, and WAX.

**Query Parameters:** `username=xxx` OR `id=uuid` (one required)

**Response (200):**
```json
{
  "user_id": "uuid",
  "wallets": [
    {
      "chain_type": "evm",
      "wallet_provider": "metamask",
      "wallet_address": "0x1a2b...3c4d",
      "connected_at": "2026-03-19T..."
    },
    {
      "chain_type": "solana",
      "wallet_provider": "phantom",
      "wallet_address": "7Xf2...9kL",
      "connected_at": "2026-03-19T..."
    },
    {
      "chain_type": "wax",
      "wallet_provider": "wax",
      "wallet_address": "phmo4.c.wam",
      "connected_at": "2026-03-19T..."
    }
  ],
  "count": 3
}
```

### GET `/api/user/balances` — Get Live Token Balances

Fetches live token balances from all connected wallets. May take 2-5 seconds.

**Query Parameters:** `username=xxx` OR `id=uuid` (one required)

**Response (200):**
```json
{
  "user_id": "uuid",
  "wallets": 2,
  "balances": [
    { "symbol": "SOL", "name": "Solana", "balance": "12.5000", "chain": "solana", "wallet_address": "7Xf2...9kL" },
    { "symbol": "ETH", "name": "Ethereum", "balance": "0.4200", "chain": "evm", "wallet_address": "0x1a2b...3c4d" },
    { "symbol": "WAX", "name": "WAX Token", "balance": "1500.0000", "chain": "wax", "wallet_address": "phmo4.c.wam" },
    { "symbol": "TLM", "name": "Trilium", "balance": "25000.0000", "chain": "wax", "wallet_address": "phmo4.c.wam" }
  ]
}
```

---

### POST `/api/app/avatar` — Set a User's Picture (server-to-server)

Avatar-only app credential: header `X-LW-Avatar-Secret` must equal the `LW_AVATAR_SECRET` env value (Vercel). Body `{ user, url, pan_x?, pan_y?, zoom? }`: `user` is the SSO user id, `url` must be in the route's SOURCES list (today only Stone Spheres' public picture storage, Pizote Press Supabase bucket sg-avatars/own/), at most 5 MB, WebP/JPEG/PNG/GIF/MP4 (a .mov is stored as .mp4). Does what the account page's Save does (old files removed, `user_avatars/<id>/avatar.<ext>`, profiles.avatar_url + framing, audit row `profile.avatar.upload`). Used by Stone Spheres' edge function sg-avatar (Geoff 2026-Dec-21: a picture uploaded in the game becomes the player's LightningWorks picture). Source: src/app/api/app/avatar/route.ts.

## Token Gating

### POST `/api/gate` — Evaluate Token Gate Rules

Checks whether a user's connected wallets satisfy one or more token gating rules. Supports EVM tokens, Solana tokens, WAX tokens, NFT ownership, NFT traits, collection counts, and custom tokens on any EVM chain.

**CORS:** Enabled (all origins)

**Authentication:** A valid JWT token is **always required**. The gate only checks wallets belonging to the authenticated user.

**Request:**
```json
{
  "token": "jwt-token-from-sso-login",
  "rules": [ ... ]
}
```

**Response (200):**
```json
{
  "user_id": "uuid",
  "pass": true,
  "results": [
    { "rule": "token_balance", "pass": true, "detail": "Balance check: TLM (required: 100000)" },
    { "rule": "nft_ownership", "pass": true, "detail": "NFT found" }
  ],
  "timestamp": "2026-03-28T...",
  "signature": "hmac-sha256-hex"
}
```

`pass` is `true` only if ALL rules pass. Each rule returns its own result.

**Response signature:** If `GATE_SIGNING_SECRET` is configured, the response includes an HMAC-SHA256 `signature` field. Game servers should verify this signature to confirm the response was not tampered with. Details for balance/count are intentionally omitted from the response to prevent information leakage.

**Security:**
- JWT token required on every request (no unauthenticated access)
- Only the authenticated user's wallets are checked
- No user-supplied RPC URLs accepted (SSRF prevention)
- Maximum 10 rules per request (DoS prevention)
- All inputs validated (addresses, decimals, min values)
- 8-second timeout per external RPC call
- Signed responses for server-to-server verification

**Important:** For game servers, **always verify the gate result server-to-server**. Do not trust client-side gate checks — call this API from your backend, not from the game client's browser.

---

### Rule Types

#### 1. `token_balance` — Minimum Token Balance

Check if the user holds a minimum amount of a token.

**Native tokens (ETH, SOL, WAX):**
```json
{
  "type": "token_balance",
  "chain": "evm",
  "symbol": "ETH",
  "min_balance": 0.1
}
```

**ERC-20 / SPL tokens:**
```json
{
  "type": "token_balance",
  "chain": "evm",
  "symbol": "USDC",
  "contract": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  "decimals": 6,
  "min_balance": 100,
  "evm_chain": "ethereum"
}
```

**WAX tokens:**
```json
{
  "type": "token_balance",
  "chain": "wax",
  "symbol": "TLM",
  "contract": "alien.worlds",
  "min_balance": 100000
}
```

**Solana SPL tokens:**
```json
{
  "type": "token_balance",
  "chain": "solana",
  "symbol": "BONK",
  "contract": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  "min_balance": 1000000
}
```

**Supported `evm_chain` values:** `ethereum`, `polygon`, `base`, `bsc`, `arbitrum`, `optimism`

---

#### 2. `custom_token` — Any ERC-20 on a Supported Chain

For ERC-20 tokens on any of our supported chains. Specify the chain and contract address.

```json
{
  "type": "custom_token",
  "chain": "evm",
  "evm_chain": "avalanche",
  "token_address": "0x49D5c2BdFfac6CE2BFdB6640F4F80f226bc10bAB",
  "token_symbol": "WETH.e",
  "decimals": 18,
  "min_balance": 0.5
}
```

**Supported `evm_chain` values:** `ethereum`, `polygon`, `base`, `bsc`, `arbitrum`, `optimism`, `avalanche`, `core`

Note: Custom RPC URLs are not accepted for security reasons. Contact us to add support for additional chains.

---

#### 3. `nft_ownership` — Owns Any NFT from a Collection

Returns true if the user owns at least one NFT from the specified collection.

**EVM:**
```json
{
  "type": "nft_ownership",
  "chain": "evm",
  "collection": "0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D",
  "evm_chain": "ethereum"
}
```

**Solana (by collection address):**
```json
{
  "type": "nft_ownership",
  "chain": "solana",
  "collection": "J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w"
}
```

**WAX (by collection name + optional schema):**
```json
{
  "type": "nft_ownership",
  "chain": "wax",
  "collection": "alien.worlds",
  "schema": "land.worlds"
}
```

---

#### 4. `nft_trait` — Owns NFT with Specific Trait

Check if the user owns an NFT from a collection with a specific attribute/trait value.

```json
{
  "type": "nft_trait",
  "chain": "evm",
  "collection": "0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D",
  "evm_chain": "ethereum",
  "trait_type": "Background",
  "trait_value": "Blue"
}
```

Omit `trait_value` to check if the trait exists with ANY value:
```json
{
  "type": "nft_trait",
  "chain": "wax",
  "collection": "alien.worlds",
  "schema": "tool.worlds",
  "trait_type": "rarity",
  "trait_value": "Legendary"
}
```

---

#### 5. `nft_collection_count` — Minimum NFTs from a Collection

Check if the user owns a minimum number of NFTs from a collection. Useful for "complete set" requirements.

```json
{
  "type": "nft_collection_count",
  "chain": "solana",
  "collection": "J1S9H3QjnRtBbbuD4HjPV6RpRhwuk4zKbxsnCHuTgh9w",
  "min_count": 5
}
```

**WAX example — owns 3+ land plots:**
```json
{
  "type": "nft_collection_count",
  "chain": "wax",
  "collection": "alien.worlds",
  "schema": "land.worlds",
  "min_count": 3
}
```

---

### Combining Multiple Rules

All rules must pass for the overall `pass` to be `true`. This lets you create complex gates:

**Example: VIP access requires ETH + specific NFT + minimum token balance:**
```json
{
  "token": "user-jwt-token",
  "rules": [
    {
      "type": "token_balance",
      "chain": "evm",
      "symbol": "ETH",
      "min_balance": 0.01,
      "evm_chain": "ethereum"
    },
    {
      "type": "nft_ownership",
      "chain": "evm",
      "collection": "0x1234...5678",
      "evm_chain": "polygon"
    },
    {
      "type": "token_balance",
      "chain": "wax",
      "symbol": "TLM",
      "contract": "alien.worlds",
      "min_balance": 100000
    }
  ]
}
```

**Response:**
```json
{
  "user_id": "uuid",
  "pass": false,
  "results": [
    { "rule": "token_balance", "pass": true, "balance": 0.42, "detail": "0.42 ETH (required: 0.01)" },
    { "rule": "nft_ownership", "pass": true, "detail": "NFT found" },
    { "rule": "token_balance", "pass": false, "balance": 50000, "detail": "50000 TLM (required: 100000)" }
  ]
}
```

---

## Wallet Portfolio Pages

Users can view their full token and NFT portfolios at these URLs:

| Chain | URL Pattern | Supported Chains |
|-------|-------------|------------------|
| EVM | `/wallet/evm?address={address}` | Ethereum, Polygon, Base, Core, SKALE Nebula |
| Solana | `/wallet/solana?address={address}` | Solana (regular + compressed NFTs) |
| WAX | `/wallet/wax?account={account}` | WAX (AtomicAssets NFTs, syndicate tokens) |

Each wallet page displays:
- Token balances with USD values (CoinGecko + DexScreener prices)
- Token logos (coin-logos CDN + Helius metadata)
- NFT grid with search, spam filtering, favorites
- NFT detail lightbox with attributes, rarity, external links

---

## WAX-Specific Features

### GET `/api/planet?index={0-5}` — Planet Governance Data

Returns Alien Worlds DAO governance data for a specific planet.

**Planets:** 0=Eyeke, 1=Kavian, 2=Magor, 3=Naron, 4=Neri, 5=Veles

**Response includes:** custodians, candidates, election cycle, staking config, token supply, proposal budgets.

---

## NFT Management

### GET `/api/nft-blacklist` — Get Global NFT Blacklist

Returns NFT IDs blacklisted by superadmins (spam NFTs hidden for all users).

### POST `/api/nft-blacklist` — Add to Blacklist (Superadmin)

### DELETE `/api/nft-blacklist` — Remove from Blacklist (Superadmin)

### POST `/api/nft-thumbs` — Generate NFT Thumbnails

Generates and caches WebP thumbnails (max 800px) in Supabase storage for faster grid loading.

---

## Admin

### GET `/api/admin/logs` — Audit Logs (Superadmin)

Search and filter all audit events. Supports full-text search, category/type filtering, date ranges, pagination.

### POST `/api/mfa-backup` — MFA Recovery

Disable 2FA using a backup code for account recovery.

---

## Integration Flow

### For External Apps (Games, Websites)

1. Redirect user to `https://sso.lightningworks.io/login?app={slug}&redirect={your_callback_url}`
2. User authenticates (Google, Discord, email, WAX Cloud Wallet)
3. SSO redirects back: `{your_callback_url}#access_token={jwt}&refresh_token={rt}&token_type=bearer`
4. Your app calls `POST /api/verify` with the token to get user info
5. Your app calls `POST /api/gate` with rules to check token/NFT requirements
6. Your app calls `GET /api/user/wallets` or `GET /api/user/balances` for wallet data

### Token Gating Quick Start

```javascript
// After verifying the user's token
const gateResponse = await fetch('https://sso.lightningworks.io/api/gate', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    token: userJwtToken,
    rules: [
      { type: 'nft_ownership', chain: 'evm', collection: '0xYourContract', evm_chain: 'polygon' },
      { type: 'token_balance', chain: 'solana', symbol: 'SOL', min_balance: 1.0 }
    ]
  })
})
const { pass, results } = await gateResponse.json()
if (pass) {
  // User meets all requirements — grant access
} else {
  // Show which requirements failed
  results.filter(r => !r.pass).forEach(r => console.log(r.detail))
}
```

## Linking a wallet (proof of ownership)

A wallet counts for gates, comic access and loans only after its owner has signed a message. Proofs live in `wallet_proofs`, which only the server can write. Server code must read wallets through `trustedWallets()` in `src/lib/wallets/trusted.ts`, never from `connected_wallets` directly. WAX has no proof step yet and is still taken on trust.

1. `POST /api/wallet/challenge` `{ chain, address }` returns `{ message, at }`. Chains: `solana`, `evm`, `divi`. Needs a signed-in session.
2. The wallet signs `message`.
3. `POST /api/wallet/link` `{ chain, provider, address, message, at, signature }` returns `{ linked, isNew }`. Solana signatures are base64. A message lasts 10 minutes.

Database: `docs/wallet-proofs-migration.sql`. Run it BEFORE deploying this code; without the table, no wallet counts.

## GoBanq wallet

The "GoBanq Wallet (Solana)" row appears when `NEXT_PUBLIC_GOBANQ_KEYS_ORIGIN` is set. It opens the self-custody wallet (repo Go-Banq/Keys) in its own window. See `src/lib/wallets/gobanq.ts`.

## POST /api/app/gum (server-to-server): Gus Gum in a Telegram bot

Header `X-LW-App-Gum-Secret`, one secret per app (`LW_APP_GUM_SECRET_LWB`). Send `{ action, telegram_id }`.

- `get`: returns `{ network, wallet, gums, waiting, more }`. `wallet` is the person's Starter Wallet, made on first use.
- `welcome`: gives one free gum the first time (test network only), then returns the same plus `welcomed`.

A person with a verified Telegram link is their LightningWorks account; anyone else is `telegram-<id>` in GoBanq. It can't move, forge or burn gum. While `GUM_OPEN` is false it only works on the test network.

## POST /api/app/wallet (server-to-server): the ONE LightningWorks wallet

Each person has one self-custody GoBanq Keys Solana wallet, with the same address in the game, on LW-SSO and in Telegram. Payouts only ever go to it.

**Header:** X-LW-App-Wallet-Secret. Each app has its own secret, so one can be revoked alone:
- LW_APP_WALLET_SECRET_GAME
- LW_APP_WALLET_SECRET_LWB
- LW_APP_WALLET_SECRET_PAYOUTS: the HAROLD payout service, which may only use `get` (anything else gets 403 forbidden)

**Who:** send `user` (an SSO uuid) or `telegram_id`. A Telegram id only works through a verified DiviGo link.

**Actions:**
- `get`: returns `{ user, address | null }`.
- `challenge` with `address`: returns `{ message, at }`. The message is good for a few minutes.
- `link` with `address`, `message`, `at` and `signature` (base64 of the Keys signature): returns `{ linked, address, isNew }`.

**Errors:**

| Error | Status | Meaning |
|---|---|---|
| unauthorized | 401 | Missing or wrong app secret |
| bad_action | 400 | Action isn't get, challenge or link |
| bad_address | 400 | Not a valid Solana address |
| bad_request | 400 | Message or signature missing or malformed |
| expired | 400 | The challenge is too old, or isn't one this server made |
| bad_signature | 400 | The signature doesn't match the wallet |
| no_user | 404 | No such account, or no verified link for that Telegram id |
| has_other_wallet | 409 | The person already has a different LightningWorks wallet; its address comes back with the error |
| taken | 409 | That wallet belongs to another account |
| rate_limited | 429 | More than 30 calls a minute for one person |

**Rules:**
- An app can't replace an existing wallet. Only the website can, after a sign-in in the last 10 minutes.
- The database allows one LightningWorks wallet per account, and one owner per Solana address (docs/lw-wallet-migration.sql).

## Deposits into a game's pool ($LWT into Sphere Hunter)

**What it does:** a player sends a coin from their OWN proven Phantom, Solflare or GoBanq Keys wallet into a game's pool wallet. The only pools and coins allowed are listed in src/lib/wallets/depositApps.ts. Today that's one: Sphere Hunter, $LWT (Token-2022, 6 decimals), into pool DoFitFVWTjgBu7nwxhmMZ5Af38wLHVTZW4gEAHjskMyK. That pool's own $LWT account is CSJHgfQKUebZEo6zfBJ32dXGF9on7wCK7rM1ZPGobDLb.

**Reference:** each deposit gets a one-time reference key (Solana Pay style). It's added as a read-only account on the transfer, and it's stored in app_deposits (docs/app-deposits-migration.sql).

**Page:** /wallet/deposit?app=sphere-hunter&coin=lwt&amount=N&player=<game player id, optional>. The game opens it in a new tab, WITHOUT noopener.
- `player` must be 1 to 64 characters of letters, digits and dashes. It's stored on the deposit and returned as `player`. The page doesn't show it, so anyone can put any player id in a link. The game server MUST credit a deposit only if its own link table maps `player` to the same LW-SSO `user`, and must otherwise refuse it.
- The page opens in its own tab only: it refuses to load inside another site's frame.
- After sending, the page shows Approved, Sent and Confirmed, asking the server about its own deposit every 8 seconds for up to 10 minutes (POST /api/wallet/deposit with action 'status'; it runs the same throttled on-chain check as the game's poll).
- Once the deposit is sent, the tab posts `{ type: 'lw-deposit', status: 'sent', app, reference }` to window.opener, but only to the origins in that app's returnOrigins (today https://play.pizote.press). It's only a hint to refresh sooner.
- GoBanq Keys sends the transfer itself, through gbk-send with asset `lw` and the deposit's `reference`. Before it sends, the page checks that the open Keys wallet is the one chosen. Then it reports the txid with the "sent" action.
- The GoBanq option only appears when NEXT_PUBLIC_GOBANQ_KEYS_ORIGIN is set. Don't set it until the Keys build at that address supports `reference` in gbk-send (gobanq-keys 4be47be or later).

**Signed in:** POST /api/wallet/deposit.
- `prepare` with `{ app, coin, amount, from, player? }` returns `{ id, reference, tx }`.
- `send` with `{ id, signed }` returns `{ txid }`. Before it broadcasts, the server checks:
  - every signature is valid;
  - the source wallet pays the fee;
  - there's exactly one TransferChecked, for exactly this amount of this coin, to the pool, carrying this reference;
  - nothing else in the transaction can move coins.
- `sent` with `{ id, txid }` returns `{ ok }`. A wallet that broadcast by itself uses it. It's only a claim: it's stored as claimed_signature, checked exactly like everything else, and never blocks another deposit.

**Server-to-server:** GET /api/app/deposits?app=sphere-hunter&since=<ISO time>.
- Header: X-LW-App-Deposits-Secret, with the value of LW_APP_DEPOSITS_SECRET_SPHERE_HUNTER.
- Returns `{ more, deposits: [{ reference, user, player, coin, amount, amountUnits, signature, status, createdAt, confirmedAt, updatedAt }] }`:
  - `user` is the LW-SSO account id (a uuid);
  - `amount` is in whole coins, as a decimal string;
  - `amountUnits` is the same amount in the coin's smallest units, as a whole-number string;
  - `signature` is set only once a deposit is confirmed.
- Paging:
  - rows come back if they changed since `since`, oldest change first, at most 500 at a time;
  - when `more` is true, ask again with `since` set to exactly the last row's `updatedAt`;
  - `updatedAt` comes from the database's clock and moves only when status, signature, note or confirmed time change;
  - between polls (not between pages), step `since` back a few minutes, because a row can commit slightly late;
  - credit each confirmed reference once.

**Status:** started, sent, confirmed, failed or expired. Only "confirmed" may be credited, and confirmed is final. Failed and expired are NOT final for 24 hours: a late valid payment can still turn them into confirmed. A deposit is confirmed when ONE finalized, successful transaction meets all of these:
- it carries the deposit's reference;
- it includes a TransferChecked where the authority is the deposit's own wallet, the coin is right, the destination is the pool's own account for that coin, and the amount is exact;
- that pool account's balance went up by exactly the amount.

A transaction can confirm only one deposit.

**Checking:**
- The chain is checked at most every 15 seconds per app.
- "sent" rows are checked first, then "started" rows, each oldest-checked first.
- For each deposit, it tries the claimed signature, then up to 3 pages of 100 finalized signatures carrying the reference, oldest first. Failed transactions are skipped for free. At most 25 transactions are opened per deposit, and 150 in total, per check.
- A second valid payment on the same reference is noted "review: extra_payment".
- Sent and started rows are checked until they're closed, however old they are.
- A started deposit with nothing on chain expires after 30 minutes. A sent one with no match is marked failed after 1 hour.
- Expired and failed rows are re-checked every 5 minutes for 24 hours. A late valid transaction still confirms them. One where coins reached the pool but didn't match gets a note starting "review:", for an admin to look at.

## GoBanq Keys recovery ticket

`GET /api/gobanq-keys/ticket?return=<url>`: for GoBanq Keys' 2-of-3 wallet recovery (custody plan decision 10). Keys releases its share of a wallet only to the same LW-SSO person right after a fresh sign-in.

- `return` must be `https://keys.gobanq.com/recover` or `https://gobanq-keys-test-production.up.railway.app/recover` (any query allowed, fragment dropped). Anything else: 400 `bad_return`.
- Not signed in, or this browser session's last real sign-in (password, code, social; from the session's own `amr`, not the account-wide last sign-in) is older than 10 minutes: 303 to `/login?next=` this route; after signing in the person comes straight back here.
- Fresh: 303 to `<return>#gbk-ticket=<ticket>`. The fragment never reaches a server.
- Ticket: `base64url(payload JSON) + "." + base64url(Ed25519 signature over the payload part's ASCII bytes)`. Payload `{"v":1,"aud":"gobanq-keys","sub":"<LW-SSO user id>","authAt":<unix s of that sign-in>,"iat":<unix s>,"exp":<iat+300>,"nonce":"<16 random bytes, base64url>"}`.
- Public key (raw 32 bytes, base64url): `wsoL-lt1iASy3anFDazfMdPJ0dx8rHTrmwAcHtb4who`. Private key only in Vercel as `GOBANQ_KEYS_TICKET_PRIVATE_KEY` (PKCS8 DER, base64); without it the route answers 503 `not_configured`.
- Limit: 10 tickets an hour per person (per server instance); Keys limits too.
