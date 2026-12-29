import handler from "@tanstack/react-start/server-entry";
import { protectedResourceMetadata } from "./api/mcp/oauth";

export default {
    fetch: (request: Request) =>
        protectedResourceMetadata(request) ?? handler.fetch(request),
};
