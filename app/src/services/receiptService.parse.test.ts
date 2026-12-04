import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { newId } from "../domain/id";
import { openRouterAppTitle, openRouterAppUrl } from "../domain/integration";
import { insertReceipt } from "../repositories/receiptRepository";
import { updateOpenRouterIntegration } from "./integrationService";
import { parseReceipt } from "./receiptService";

const testEncryptionKey = btoa(
    String.fromCharCode(...new Uint8Array(32).fill(9)),
);

describe("parseReceipt OpenRouter attribution", () => {
    it("sends HTTP-Referer and X-Title headers when calling OpenRouter", async () => {
        await updateOpenRouterIntegration(env.DB, testEncryptionKey, {
            visionApiKey: "sk-or-test-vision",
        });

        const receiptId = newId();
        const objectKey = `receipts/${receiptId}.jpg`;
        await env.RECEIPTS.put(objectKey, new Uint8Array([0xff, 0xd8, 0xff]), {
            httpMetadata: { contentType: "image/jpeg" },
        });
        await insertReceipt(env.DB, {
            id: receiptId,
            objectKey,
            contentType: "image/jpeg",
            byteSize: 3,
        });

        const capturedHeaders: Headers[] = [];
        const detail = await parseReceipt(
            {
                DB: env.DB,
                RECEIPTS: env.RECEIPTS,
                SETTINGS_ENCRYPTION_KEY: testEncryptionKey,
            },
            receiptId,
            {
                fetcher: async (_input, init) => {
                    capturedHeaders.push(new Headers(init?.headers));
                    return Response.json({
                        id: "chatcmpl-test",
                        object: "chat.completion",
                        created: 1_700_000_000,
                        model: "google/gemini-3.7-flash",
                        choices: [
                            {
                                index: 0,
                                finish_reason: "stop",
                                message: {
                                    role: "assistant",
                                    content: JSON.stringify({
                                        storeName: "テストスーパー",
                                        purchasedAt: "2026-12-04T05:00:00",
                                        totalPrice: 198,
                                        pricesIncludeTax: true,
                                        lines: [
                                            {
                                                name: "牛乳 1L",
                                                completedName: "牛乳",
                                                quantity: 1000,
                                                price: 198,
                                                taxRate: 8,
                                                stockRelevant: true,
                                                expiry: {
                                                    printedDate: null,
                                                    estimatedDate: null,
                                                    source: "unknown",
                                                    confidence: "low",
                                                    estimateReason: null,
                                                },
                                                stocking: {
                                                    categoryName: null,
                                                    baseUnit: "mL",
                                                    baseDimension: "volume",
                                                },
                                            },
                                        ],
                                    }),
                                },
                            },
                        ],
                        usage: {
                            prompt_tokens: 10,
                            completion_tokens: 20,
                            total_tokens: 30,
                        },
                    });
                },
            },
        );

        expect(detail.status).toBe("parsed");
        expect(capturedHeaders.length).toBeGreaterThanOrEqual(1);
        expect(capturedHeaders[0]?.get("http-referer")).toBe(openRouterAppUrl);
        expect(capturedHeaders[0]?.get("x-title")).toBe(openRouterAppTitle);
    });
});
