
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer } from "../mcp.js";

export async function createMcpBridge(userId: string) {
  // Create an MCP server for the authenticated user
  const mcpServer = createMcpServer(userId);

  // Create an MCP client
  const mcpClient = new Client({
    name: "twiggy-genie-agent",
    version: "1.0.0",
  });

  // Connect client and server using in-memory transport
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  await mcpServer.connect(serverTransport);
  await mcpClient.connect(clientTransport);

  return {
    // Get available MCP tools
    listTools: async () => {
      return await mcpClient.listTools();
    },

    // Execute an MCP tool
    callTool: async (
      name: string,
      args: Record<string, unknown>
    ) => {
      return await mcpClient.callTool({
        name,
        arguments: args,
      });
    },

    // Close the connection
    close: async () => {
      await mcpClient.close();
      await mcpServer.close();
    },
  };
}
