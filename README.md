# Inventia

pnpm workspace containing the TanStack Start application and its component
workbench.

## Packages

- `app/` — TanStack Start on Cloudflare Workers, Hono API, MCP endpoint, Base UI components, and TanStack Table

## Development

Install all workspace dependencies:

```bash
pnpm install
```

Run the app and Storybook together:

```bash
pnpm dev
```

The app listens on <http://localhost:3000> and Storybook on
<http://localhost:6006>. To run one package:

```bash
pnpm --filter inventia dev
pnpm --filter @inventia/storybook dev
```

## API

TanStack Start forwards `/api/*` to the Hono app in `app/src/api/app.ts`.

| Path | Purpose |
| --- | --- |
| `/api/health` | Health status and deployment timestamp |
| `/api/openapi` | OpenAPI 3.1 document |
| `/api/scalar` | Scalar API reference |
| `/api/mcp` | Stateless MCP Streamable HTTP endpoint (OAuth 2.1) |
| `/api/stores` | Store master data, favicon images, and the store name index |
| `/api/prices` | Price observations across every item, newest first |
| `/api/providers` | External provider master data used as the destination of stock issues |
| `/api/settings/integrations/openrouter` | OpenRouter integration status and encrypted API key configuration |

### API の認証

`/api/mcp` を除く `/api/*` は API トークンで認証します。トークンは設定の「API トークン」
(`/settings/tokens`) で発行し、値は発行時に一度だけ表示されます。DB には
SHA-256 のハッシュだけを保存します。

```bash
curl -H "Authorization: Bearer inv_…" "https://inventia.nikomaru.dev/api/items?q=牛乳"
```

- `/api/health`、`/api/openapi`、`/api/scalar` はトークン無しで取得できます。
- 店舗のファビコン（`/api/stores/{id}/favicon`）とレシート画像
  （`/api/receipts/{id}/image`）は、店舗・価格記録の `faviconUrl` やレシートの
  `imageUrl` に含まれる署名付きの URL（`exp` と `sig`）で取得すると、トークン無しでも
  読めます。ブラウザの `<img>` が画像を表示するための経路で、署名は同じ UTC 日のうちは
  同じ値になり、約 1 週間で失効します。署名があってもアップロードと削除にはトークンが
  必要です。
- 使わなくなったトークンは同じ画面から失効させてください。失効した行は履歴として残ります。
- Cloudflare Access を `/api` で無効にしても、トークンが無ければデータは読めません・書けません。

### MCP の認証

`/api/mcp` は共有の OAuth 2.1 認可サーバー `https://mcp-auth.nikomaru.dev` が発行した
アクセストークンだけを受け付け、Service Binding `AUTH_SERVER` の `validateToken` で検証します。
API トークンでは接続できません。

- 保護リソースのメタデータ（RFC 9728）は `/.well-known/oauth-protected-resource/api/mcp` で
  公開します。Cloudflare Access では、このパスと `/api/mcp` をログインなしで通してください。
- スコープは `mcp:read` と `mcp:write` の両方が必要です。
- トークンがない・無効・期限切れなら `401`、スコープ不足なら `403`、認可サーバーに
  接続できなければ `503` を返します。

The MCP server exposes these tools through the same services as the HTTP API:

| Area | Tools |
| --- | --- |
| System | `get_health` |
| Inventory (read) | `search_inventory_semantic`, `resolve_inventory_items`, `get_inventory_items`, `list_expiring_inventory`, `list_stale_stocktake_items` |
| Inventory (write) | `create_inventory_item`, `update_inventory_item`, `adjust_inventory_stock`, `stocktake_inventory_item`, `correct_inventory_lot_expiry` |
| Prices | `get_price_history`, `get_price_histories`, `compare_unit_prices`, `compare_unit_prices_across_items` |
| Categories | `list_categories`, `list_category_tree`, `get_category`, `create_category` |
| Locations | `list_locations`, `list_location_tree`, `get_location`, `create_location` |
| External providers | `list_external_providers`, `create_external_provider`, `update_external_provider`, `delete_external_provider` |
| Stores | `resolve_stores` |
| Receipts | `list_receipt_examples` |

Items and prices are read in batches: `get_inventory_items`, `get_price_histories` and
`compare_unit_prices_across_items` take a list of ids, so reading one item means passing a
single-element list rather than calling a separate per-item tool. Printed names are matched in
batches the same way: `resolve_inventory_items`, `resolve_stores` and
`list_receipt_examples` take a list of names and answer them in one call instead of one
search per name.

### 価格の内容量単位

価格の登録・訂正 API の `contentUnit` は 1〜50 文字の単位名を受け付けます。
個数 (`count`) の品目では、品目の基準単位と同じ名前を指定してください。
「玉」「袋」「箱」など、固定の単位一覧にない名前も画面と API の両方で利用できます。
異なる個数単位同士の換算は行いません。質量・体積は引き続き `g` / `kg` /
`mL` / `L` の互換単位で指定し、基準単位へ換算します。

### レシート解析

`POST /api/receipts/{id}/parse` は解析と照合結果の保存が完了してから応答します。
モデル呼び出しはリトライと tool 呼び出しを含めて最大 5 分です。クライアントの
タイムアウトに余裕を持たせ、応答まで接続を維持してください。成功時は `parsed`、
解析失敗時は `failed` と対処方法を含む `errorMessage` を返します。

長時間の解析は、応答後最大 30 秒で終了する Workers の `waitUntil` では実行しません。
画面を再読み込みした場合、取込中のレシートは 5 秒間隔で詳細を再取得しますが、
接続の切断をまたぐ解析の継続は保証されません。以前の処理で「解析中」のまま残った
レシートは、取込画面の「解析する」から再実行できます。

## Verification

```bash
pnpm check
pnpm build
pnpm test
```

`pnpm test` runs Vitest inside the Workers runtime with a local D1 built from
`app/migrations`, so it never touches the deployed bindings.

### Bindings during development

`app/wrangler.jsonc` binds the deployed D1 database, R2 bucket and the two
Vectorize indexes (`inventia-items` for item names, `inventia-stores` for store
names), and `dev`, `build` and `preview` all connect to them. There is no local
emulation, so **`dev` and `preview` read and write production data**.

The deployed Worker sits behind Cloudflare Access, so the remote bindings need
an Access service token. Put it in `app/.env`, which Vite loads into the
environment Wrangler reads:

```dotenv
CLOUDFLARE_ACCESS_CLIENT_ID=...
CLOUDFLARE_ACCESS_CLIENT_SECRET=...
```

## Cloudflare deployment

Authenticate and deploy the app package with the workspace-local Wrangler:

```bash
pnpm --filter inventia exec wrangler login
pnpm --filter inventia deploy
```

Store production secrets with
`pnpm --filter inventia exec wrangler secret put <NAME>`; keep non-secret
variables and bindings in `app/wrangler.jsonc`.

The OpenRouter settings page stores two purpose-scoped API keys encrypted in D1: the embedding key (`perplexity/pplx-embed-v1-4b`, 1536 dimensions) used only for vector search, and the image-reading key used only for receipt parsing. Save each key separately from the settings page; submitting the legacy `apiKey` field writes the same value to both slots for migration. Vector search and semantic reindexing require the embedding key, while receipt parsing requires the image-reading key. After switching the embedding model, rebuild both vector indexes with POST `/api/items/reindex` and POST `/api/stores/reindex` because stored vectors keep the previous model's dimensions.
Production deployments sync the repository Actions secrets `SETTINGS_ENCRYPTION_KEY` and
`OPENROUTER_MANAGEMENT_KEY` to the Worker through `cloudflare/wrangler-action`.
`OPENROUTER_WORKSPACE_ID` is a non-secret Wrangler variable configured in
`app/wrangler.jsonc` and identifies the workspace used by the usage dashboard.
For local development, set both secrets in an untracked `app/.dev.vars` file:

```dotenv
SETTINGS_ENCRYPTION_KEY=<32-byte-base64-value>
OPENROUTER_MANAGEMENT_KEY=<OpenRouter-management-key>
```

Never commit either value. Keep `SETTINGS_ENCRYPTION_KEY` stable; after rotating
it, save both OpenRouter API keys again from the settings page. The key also
derives the signature of image URLs (store favicons and receipt photos), so
rotating it only invalidates
URLs that were already handed out; they are re-issued on the next read.

The settings API changes a shared application-wide credential. Keep the
browser-facing screens behind the existing Cloudflare Access application; the
API itself is protected by API tokens instead, so `/api` can be excluded from
Access.

Local development normally uses the remote D1 database configured in
`app/wrangler.jsonc`, which requires Wrangler account authentication. In a
non-interactive environment, expose a Cloudflare Access service token instead:

```bash
export CLOUDFLARE_ACCESS_CLIENT_ID=<CLIENT_ID>
export CLOUDFLARE_ACCESS_CLIENT_SECRET=<CLIENT_SECRET>
pnpm --filter inventia dev
```

When both variables are present, Vite proxies `/api` to the deployed Worker and
adds the service-token headers on the server side. This avoids Wrangler's
interactive OAuth flow; the credentials are not exposed to browser code. All
API writes in this mode modify the deployed D1 database. Keep both values
outside the repository and configure a Service Auth policy on the existing
Access application that protects the Worker.
