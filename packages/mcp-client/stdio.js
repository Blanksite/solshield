import { readFileSync } from "node:fs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ErrorCode, McpError, CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { localTools, runLocalTool } from "./local-tools.js";

export async function serve() {
  const { name, version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
  const server = new Server({ name, version }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: localTools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    let report;
    try {
      report = runLocalTool(params.name, params.arguments);
    } catch (error) {
      throw new McpError(ErrorCode.InvalidParams, error.message);
    }
    return { content: [{ type: "text", text: JSON.stringify(report) }], structuredContent: report };
  });
  await server.connect(new StdioServerTransport());
}
