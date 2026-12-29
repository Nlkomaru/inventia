import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/settings/mcp/")({
    staticData: {
        breadcrumbs: [{ label: "MCP エンドポイント" }],
    },
    component: McpSettingsPage,
});

const mcpEndpointUrl = "https://inventia.nikomaru.dev/api/mcp";

function McpSettingsPage() {
    return (
        <main className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
            <header>
                <h1 className="mt-1 text-2xl font-bold">MCP 設定</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                    MCP は OAuth で認証します。OAuth に対応した MCP
                    クライアントへ次の URL
                    を登録し、開いた画面で読み取りと書き込みの両方を許可してください。API
                    トークンでは接続できません。
                </p>
            </header>

            <section
                aria-labelledby="endpoint-title"
                className="flex flex-col gap-2"
            >
                <h2 className="font-bold" id="endpoint-title">
                    エンドポイント
                </h2>
                <pre className="overflow-x-auto rounded-lg bg-muted p-4 text-sm">
                    <code>{mcpEndpointUrl}</code>
                </pre>
            </section>
        </main>
    );
}
