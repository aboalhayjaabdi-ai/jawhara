/**
 * The shared key Claude sends as "Authorization: Bearer ..." when it calls /api/mcp.
 * Read from CLAUDE_MCP_SECRET, or CLAUDE_MCP_SECRET_NEW (the name the owner used in Vercel).
 */
export function mcpSecret(): string {
  return process.env.CLAUDE_MCP_SECRET || process.env.CLAUDE_MCP_SECRET_NEW || "";
}
