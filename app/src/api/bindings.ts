import type { McpAuthServer } from "./mcp/oauth";

/** Hono environment backed by Wrangler-generated Cloudflare bindings. */
export type ApiBindings = {
    Bindings: Omit<Cloudflare.Env, "AUTH_SERVER"> & {
        AUTH_SERVER: McpAuthServer;
    };
};
