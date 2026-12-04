import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
    openRouterAppTitle,
    openRouterAppUrl,
    openRouterEmbeddingDimensions,
} from "../domain/integration";
import { createOpenRouterEmbeddings } from "./embeddingService";
import { updateOpenRouterIntegration } from "./integrationService";

const testEncryptionKey = btoa(
    String.fromCharCode(...new Uint8Array(32).fill(7)),
);

describe("OpenRouter embeddings", () => {
    it("sends attribution headers with embedding requests", async () => {
        await updateOpenRouterIntegration(env.DB, testEncryptionKey, {
            embeddingApiKey: "sk-or-test-embedding",
        });

        const requests: Array<{ url: string; headers: Headers }> = [];
        const embeddings = await createOpenRouterEmbeddings(
            env.DB,
            testEncryptionKey,
            "牛乳",
            async (input, init) => {
                requests.push({
                    url: String(input),
                    headers: new Headers(init?.headers),
                });
                return Response.json({
                    data: [
                        {
                            index: 0,
                            embedding: Array.from(
                                { length: openRouterEmbeddingDimensions },
                                () => 0.1,
                            ),
                        },
                    ],
                });
            },
        );

        expect(requests).toHaveLength(1);
        expect(requests[0]?.url).toBe(
            "https://openrouter.ai/api/v1/embeddings",
        );
        expect(requests[0]?.headers.get("http-referer")).toBe(openRouterAppUrl);
        expect(requests[0]?.headers.get("x-title")).toBe(openRouterAppTitle);
        expect(requests[0]?.headers.get("authorization")).toBe(
            "Bearer sk-or-test-embedding",
        );
        expect(embeddings).toHaveLength(1);
        expect(embeddings[0]).toHaveLength(openRouterEmbeddingDimensions);
    });
});
