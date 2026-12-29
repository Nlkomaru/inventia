import type { MiddlewareHandler } from "hono";
import type { ApiBindings } from "../bindings";

export const mcpResourceUrl = "https://inventia.nikomaru.dev/api/mcp";

const metadataPath = "/.well-known/oauth-protected-resource";
const metadataUrl = `https://inventia.nikomaru.dev${metadataPath}/api/mcp`;
// 読み取りと書き込みの tool を 1 つの MCP server で公開するため、両方を必須にする
const requiredScopes = ["mcp:read", "mcp:write"];

interface ValidatedAccessToken {
    audience: string;
    /** Unix 時刻（秒） */
    expiresAt: number;
    scope: string[];
}

/** 共有 Worker `mcp-auth` が Service Binding で公開する RPC。 */
export interface McpAuthServer {
    validateToken(
        resource: string,
        token: string,
    ): Promise<ValidatedAccessToken | null>;
}

/** RFC 9728 のメタデータを返す。対象外のパスは null を返し、通常の routing へ渡す。 */
export const protectedResourceMetadata = (
    request: Request,
): Response | null => {
    const { pathname } = new URL(request.url);
    if (pathname !== metadataPath && pathname !== `${metadataPath}/api/mcp`) {
        return null;
    }
    const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "MCP-Protocol-Version",
    };
    if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers });
    }
    if (request.method !== "GET") {
        return new Response(null, {
            status: 405,
            headers: { ...headers, Allow: "GET, OPTIONS" },
        });
    }
    return Response.json(
        {
            resource: mcpResourceUrl,
            authorization_servers: ["https://mcp-auth.nikomaru.dev"],
            scopes_supported: requiredScopes,
            bearer_methods_supported: ["header"],
            resource_name: "Inventia MCP",
        },
        { headers: { ...headers, "Cache-Control": "public, max-age=300" } },
    );
};

const challenge = (error?: "invalid_token" | "insufficient_scope"): string =>
    `Bearer ${error ? `error="${error}", ` : ""}resource_metadata="${metadataUrl}", scope="${requiredScopes.join(" ")}"`;

const errorBody = (code: string, message: string) => ({
    error: { code, message },
});

/** 共有の認可サーバーが /api/mcp 向けに発行したアクセストークンだけを通す。 */
export const mcpOAuth: MiddlewareHandler<ApiBindings> = async (c, next) => {
    c.header("Cache-Control", "no-store");
    const token = c.req
        .header("authorization")
        ?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) {
        c.header("WWW-Authenticate", challenge());
        return c.json(
            errorBody(
                "MCP_ACCESS_TOKEN_REQUIRED",
                "MCP への接続には OAuth の認可が必要です。",
            ),
            401,
        );
    }

    let validated: ValidatedAccessToken | null;
    try {
        validated = await c.env.AUTH_SERVER.validateToken(
            mcpResourceUrl,
            token,
        );
    } catch (error) {
        console.error("MCP access token validation failed", error);
        return c.json(
            errorBody(
                "MCP_AUTH_UNAVAILABLE",
                "認可サーバーに接続できませんでした。時間をおいて再試行してください。",
            ),
            503,
        );
    }
    if (
        !validated ||
        validated.audience !== mcpResourceUrl ||
        !(validated.expiresAt * 1000 > Date.now())
    ) {
        c.header("WWW-Authenticate", challenge("invalid_token"));
        return c.json(
            errorBody(
                "MCP_ACCESS_TOKEN_INVALID",
                "アクセストークンが無効か、期限切れです。",
            ),
            401,
        );
    }
    const { scope } = validated;
    if (!requiredScopes.every((required) => scope.includes(required))) {
        c.header("WWW-Authenticate", challenge("insufficient_scope"));
        return c.json(
            errorBody(
                "MCP_INSUFFICIENT_SCOPE",
                "mcp:read と mcp:write の両方の許可が必要です。",
            ),
            403,
        );
    }
    return next();
};
