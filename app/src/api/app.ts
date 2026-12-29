import { OpenAPIHono } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import { apiTokenAuth } from "./apiTokenAuth";
import type { ApiBindings } from "./bindings";
import { categoriesApp } from "./http/categories";
import { externalProvidersApp } from "./http/external-providers";
import { healthApp } from "./http/health";
import { integrationsApp } from "./http/integrations";
import { itemsApp } from "./http/items";
import { locationsApp } from "./http/locations";
import { lotsApp } from "./http/lots";
import { priceResearchApp } from "./http/price-research";
import { priceRecordsApp, pricesApp } from "./http/prices";
import { receiptsApp } from "./http/receipts";
import { stockInventoryApp, stockItemsApp } from "./http/stock";
import { storesApp } from "./http/stores";
import { usageApp } from "./http/usage";
import { handleMcpRequest } from "./mcp/handler";
import { mcpOAuth } from "./mcp/oauth";

export const apiApp = new OpenAPIHono<ApiBindings>();

// MCP だけは API トークンではなく OAuth で認証するため、apiTokenAuth より先に登録する
apiApp.all("/api/mcp", mcpOAuth, handleMcpRequest);

// ほかの /api/* はすべてここでトークンを検証する。Cloudflare Access を /api で
// 無効にしても、外部からはトークンが無いと何も読めない・書けない
apiApp.use("/api/*", apiTokenAuth);

apiApp.route("/api/health", healthApp);
apiApp.route("/api/categories", categoriesApp);
apiApp.route("/api/locations", locationsApp);
apiApp.route("/api/items", itemsApp);
apiApp.route("/api/items", pricesApp);
apiApp.route("/api/items", stockItemsApp);
apiApp.route("/api/items", lotsApp);
apiApp.route("/api/inventory", stockInventoryApp);
apiApp.route("/api/settings/integrations", integrationsApp);
apiApp.route("/api/settings/usage", usageApp);
apiApp.route("/api/receipts", receiptsApp);
apiApp.route("/api/stores", storesApp);
apiApp.route("/api/providers", externalProvidersApp);
apiApp.route("/api/prices", priceRecordsApp);
apiApp.route("/api/price-research", priceResearchApp);

apiApp.doc31("/api/openapi", {
    openapi: "3.1.0",
    info: {
        title: "Inventia API",
        version: "1.0.0",
        description: "HTTP API and health surface for Inventia.",
    },
});

apiApp.get(
    "/api/scalar",
    Scalar({
        url: "/api/openapi",
    }),
);

export default apiApp;
