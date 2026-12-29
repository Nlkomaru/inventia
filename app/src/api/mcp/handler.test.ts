import { env } from "cloudflare:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { listMcpToolCalls } from "../../repositories/mcpToolUsageRepository";
import { createTestAuthHeaders } from "../../test/apiTokenAuth";
import { apiApp } from "../app";
import {
    type McpAuthServer,
    mcpResourceUrl,
    protectedResourceMetadata,
} from "./oauth";
import { createMcpServer } from "./server";

const validToken = {
    audience: mcpResourceUrl,
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    scope: ["mcp:read", "mcp:write"],
};

const envWithAuthServer = (validateToken: McpAuthServer["validateToken"]) => ({
    ...env,
    AUTH_SERVER: { validateToken },
});

const mcpEnv = envWithAuthServer(async (_resource, token) =>
    token === "test-oauth-token" ? validToken : null,
);

const listTools = (
    headers: Record<string, string>,
    bindings: ReturnType<typeof envWithAuthServer> = mcpEnv,
) =>
    apiApp.fetch(
        new Request(mcpResourceUrl, {
            method: "POST",
            headers: {
                accept: "application/json, text/event-stream",
                "content-type": "application/json",
                ...headers,
            },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: 1,
                method: "tools/list",
                params: {},
            }),
        }),
        bindings,
    );

describe("MCP OAuth", () => {
    const metadata =
        'resource_metadata="https://inventia.nikomaru.dev/.well-known/oauth-protected-resource/api/mcp", scope="mcp:read mcp:write"';
    const authorization = "Bearer test-oauth-token";

    it("challenges requests without a token", async () => {
        const response = await listTools({});
        expect(response.status).toBe(401);
        expect(response.headers.get("www-authenticate")).toBe(
            `Bearer ${metadata}`,
        );
    });

    it("rejects API tokens, foreign audiences, and expired tokens", async () => {
        const responses = [
            await listTools(await createTestAuthHeaders()),
            await listTools(
                { authorization },
                envWithAuthServer(async () => ({
                    ...validToken,
                    audience: "https://cho.nikomaru.dev/api/mcp",
                })),
            ),
            await listTools(
                { authorization },
                envWithAuthServer(async () => ({
                    ...validToken,
                    expiresAt: Math.floor(Date.now() / 1000) - 1,
                })),
            ),
        ];
        for (const response of responses) {
            expect(response.status).toBe(401);
            expect(response.headers.get("www-authenticate")).toBe(
                `Bearer error="invalid_token", ${metadata}`,
            );
        }
    });

    it("requires both the read and write scopes", async () => {
        const response = await listTools(
            { authorization },
            envWithAuthServer(async () => ({
                ...validToken,
                scope: ["mcp:read"],
            })),
        );
        expect(response.status).toBe(403);
        expect(response.headers.get("www-authenticate")).toBe(
            `Bearer error="insufficient_scope", ${metadata}`,
        );
    });

    it("fails closed when the authorization server is unreachable", async () => {
        const response = await listTools(
            { authorization },
            envWithAuthServer(async () => {
                throw new Error("unreachable");
            }),
        );
        expect(response.status).toBe(503);
    });

    it("does not accept OAuth access tokens on the HTTP API", async () => {
        const response = await apiApp.fetch(
            new Request("https://inventia.test/api/items", {
                headers: { authorization },
            }),
            mcpEnv,
        );
        expect(response.status).toBe(401);
    });

    it("serves protected resource metadata at both well-known paths only", async () => {
        const base =
            "https://inventia.nikomaru.dev/.well-known/oauth-protected-resource";
        for (const url of [base, `${base}/api/mcp`]) {
            const response = protectedResourceMetadata(new Request(url));
            await expect(response?.json()).resolves.toEqual({
                resource: mcpResourceUrl,
                authorization_servers: ["https://mcp-auth.nikomaru.dev"],
                scopes_supported: ["mcp:read", "mcp:write"],
                bearer_methods_supported: ["header"],
                resource_name: "Inventia MCP",
            });
        }
        expect(
            protectedResourceMetadata(new Request(`${base}/other`)),
        ).toBeNull();
    });
});

describe("MCP HTTP handler", () => {
    it("records each tools/call before dispatching it", async () => {
        const response = await apiApp.fetch(
            new Request("https://inventia.test/api/mcp", {
                method: "POST",
                headers: {
                    "content-type": "application/json",
                    authorization: "Bearer test-oauth-token",
                },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: crypto.randomUUID(),
                    method: "tools/call",
                    params: { name: "get_health", arguments: {} },
                }),
            }),
            mcpEnv,
        );

        expect(response.status).toBe(200);
        const calls = await listMcpToolCalls(env.DB, "get_health");
        expect(calls.at(-1)).toMatchObject({
            id: expect.any(String),
            toolId: expect.any(String),
            calledAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        });
    });

    it("returns 400 for server/discover with unsupported protocol version 2026-07-28", async () => {
        const response = await apiApp.fetch(
            new Request("https://inventia.test/api/mcp", {
                method: "POST",
                headers: {
                    accept: "application/json, text/event-stream",
                    "content-type": "application/json",
                    "mcp-method": "server/discover",
                    "mcp-protocol-version": "2026-07-28",
                    "user-agent": "Cloudflare-MCP-Portal",
                    authorization: "Bearer test-oauth-token",
                },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: crypto.randomUUID(),
                    method: "server/discover",
                    params: {},
                }),
            }),
            mcpEnv,
        );

        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({
            jsonrpc: "2.0",
            error: {
                code: -32000,
                message: expect.stringContaining(
                    "Unsupported protocol version",
                ),
            },
            id: null,
        });
    });

    it("negotiates 2025-11-25 on initialize when client requests 2026-07-28", async () => {
        const requestId = crypto.randomUUID();
        const response = await apiApp.fetch(
            new Request("https://inventia.test/api/mcp", {
                method: "POST",
                headers: {
                    accept: "application/json, text/event-stream",
                    "content-type": "application/json",
                    "mcp-protocol-version": "2026-07-28",
                    "user-agent": "Cloudflare-MCP-Portal",
                    authorization: "Bearer test-oauth-token",
                },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: requestId,
                    method: "initialize",
                    params: {
                        protocolVersion: "2026-07-28",
                        capabilities: {},
                        clientInfo: {
                            name: "Cloudflare-MCP-Portal",
                            version: "1.0.0",
                        },
                    },
                }),
            }),
            mcpEnv,
        );

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({
            jsonrpc: "2.0",
            id: requestId,
            result: {
                protocolVersion: "2025-11-25",
                serverInfo: { name: "inventia-api" },
            },
        });
    });

    it("returns the tools list for tools/list with protocol version 2025-11-25", async () => {
        const requestId = crypto.randomUUID();
        const response = await apiApp.fetch(
            new Request("https://inventia.test/api/mcp", {
                method: "POST",
                headers: {
                    accept: "application/json, text/event-stream",
                    "content-type": "application/json",
                    "mcp-protocol-version": "2025-11-25",
                    authorization: "Bearer test-oauth-token",
                },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: requestId,
                    method: "tools/list",
                    params: {},
                }),
            }),
            mcpEnv,
        );

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({
            jsonrpc: "2.0",
            id: requestId,
            result: {
                tools: expect.arrayContaining([
                    expect.objectContaining({ name: "get_health" }),
                    expect.objectContaining({
                        name: "search_inventory_semantic",
                    }),
                ]),
            },
        });
    });

    it("exposes semantic inventory search instead of normal search", async () => {
        const [clientTransport, serverTransport] =
            InMemoryTransport.createLinkedPair();
        const server = createMcpServer(env);
        const client = new Client({
            name: "inventia-test",
            version: "1.0.0",
        });
        try {
            await Promise.all([
                server.connect(serverTransport),
                client.connect(clientTransport),
            ]);
            const listed = await client.listTools();
            const toolNames = listed.tools.map((tool) => tool.name);

            expect(toolNames).toContain("search_inventory_semantic");
            expect(toolNames).not.toContain("search_inventory");
        } finally {
            await client.close();
            await server.close();
        }
    });
});
