import { describe, expect, it } from "vitest";
import { openRouterAttributionHeaders } from "../domain/integration";
import {
    getOpenRouterUsage,
    type IntegrationServiceError,
    listOpenRouterVisionModels,
} from "./integrationService";

describe("OpenRouter usage", () => {
    it("uses the configured workspace ID for Activity API", async () => {
        const requests: string[] = [];
        const usage = await getOpenRouterUsage(
            {
                OPENROUTER_MANAGEMENT_KEY: "management-key",
                OPENROUTER_WORKSPACE_ID: "656c4b87-d2ac-4bbe-b79c-c9d79c735536",
            },
            async (input, init) => {
                requests.push(String(input));
                expect(init?.headers).toMatchObject({
                    ...openRouterAttributionHeaders,
                    authorization: "Bearer management-key",
                });
                return Response.json({
                    data: [
                        {
                            model: "openai/gpt-5",
                            provider_name: "OpenAI",
                            requests: 2,
                            prompt_tokens: 100,
                            completion_tokens: 50,
                            reasoning_tokens: 20,
                            usage: 0.2,
                        },
                        {
                            model: "openai/gpt-5",
                            provider_name: "OpenAI",
                            requests: 1,
                            prompt_tokens: 40,
                            completion_tokens: 10,
                            reasoning_tokens: 5,
                            usage: 0.05,
                        },
                        {
                            model: "anthropic/claude-sonnet-4",
                            provider_name: "Anthropic",
                            requests: 1,
                            prompt_tokens: 20,
                            completion_tokens: 30,
                            usage: 0.1,
                        },
                    ],
                });
            },
        );

        expect(requests).toEqual([
            "https://openrouter.ai/api/v1/activity?group_by=workspace&workspace_id=656c4b87-d2ac-4bbe-b79c-c9d79c735536",
        ]);
        expect(usage).toEqual({
            periodDays: 30,
            requestCount: 4,
            promptTokens: 160,
            completionTokens: 90,
            reasoningTokens: 25,
            totalTokens: 250,
            cost: 0.35,
            models: [
                {
                    model: "openai/gpt-5",
                    providerName: "OpenAI",
                    requestCount: 3,
                    promptTokens: 140,
                    completionTokens: 60,
                    reasoningTokens: 25,
                    totalTokens: 200,
                    cost: 0.25,
                },
                {
                    model: "anthropic/claude-sonnet-4",
                    providerName: "Anthropic",
                    requestCount: 1,
                    promptTokens: 20,
                    completionTokens: 30,
                    reasoningTokens: 0,
                    totalTokens: 50,
                    cost: 0.1,
                },
            ],
        });
    });

    it("reports when the workspace ID is unavailable", async () => {
        await expect(
            getOpenRouterUsage({
                OPENROUTER_MANAGEMENT_KEY: "management-key",
            }),
        ).rejects.toMatchObject({
            code: "INTEGRATION_WORKSPACE_UNAVAILABLE",
            status: 503,
        } satisfies Partial<IntegrationServiceError>);
    });

    it("does not call OpenRouter when the management secret is unavailable", async () => {
        await expect(getOpenRouterUsage({})).rejects.toMatchObject({
            code: "INTEGRATION_MANAGEMENT_KEY_UNAVAILABLE",
            status: 503,
        } satisfies Partial<IntegrationServiceError>);
    });
});

describe("OpenRouter model list", () => {
    it("sends attribution headers when fetching models", async () => {
        const requests: Array<{
            url: string;
            headers: HeadersInit | undefined;
        }> = [];
        const result = await listOpenRouterVisionModels(
            {} as D1Database,
            "invalid-key",
            async (input, init) => {
                requests.push({ url: String(input), headers: init?.headers });
                return Response.json({
                    data: [
                        {
                            id: "google/gemini-3.7-flash",
                            name: "Gemini 3.7 Flash",
                            architecture: {
                                input_modalities: ["text", "image"],
                            },
                        },
                    ],
                });
            },
        );

        expect(requests).toHaveLength(1);
        expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/models");
        expect(requests[0]?.headers).toMatchObject({
            ...openRouterAttributionHeaders,
            accept: "application/json",
        });
        expect(result.models).toEqual([
            { id: "google/gemini-3.7-flash", name: "Gemini 3.7 Flash" },
        ]);
    });
});
