/**
 * Request-scoped MCP server factory shared by both Streamable HTTP (`/mcp`)
 * and local `stdio` (`backend/src/mcp/stdio.js`) transports.
 *
 * Creating a scoped `McpServer` per request keeps tool/resource/prompt visibility
 * strictly bound to the caller's auth tier (`full` vs `tracking`) and `readOnly` flag.
 */
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { MCP_SERVER_INFO } = require('./catalog');
const { registerTrackingTools } = require('./trackingTools');
const { registerStarTools } = require('./starTools');
const { registerResourcesAndPrompts } = require('./resourcesAndPrompts');

function createMcpServer(options = {}) {
  const scope = options.scope === 'full' ? 'full' : 'tracking';
  const readOnly = Boolean(options.readOnly);
  const context = {
    scope,
    readOnly,
    user: options.user || null,
    baseUrl: options.baseUrl || null,
    resolveUser: options.resolveUser || null
  };

  const scopeInstruction = scope === 'full'
    ? 'Full workbench access: personal GitHub stars, tags, notes, READMEs, releases, and programmatic release tracking.'
    : 'Programmatic release tracking access only (TrackedRepos, cooldown summaries, changelogs). Personal GitHub stars are outside this token scope.';

  const writeInstruction = readOnly
    ? 'Read-only mode is active; write tools are disabled.'
    : 'Non-destructive write tools are enabled; destructive deletes remain disabled.';

  const server = new McpServer(
    {
      name: MCP_SERVER_INFO.name,
      version: MCP_SERVER_INFO.version
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {}
      },
      instructions: `${MCP_SERVER_INFO.title}. ${scopeInstruction} ${writeInstruction} Read gitstars://guide or GET /llm.txt for full usage guidance.`
    }
  );

  registerTrackingTools(server, context);
  if (scope === 'full') {
    registerStarTools(server, context);
  }
  registerResourcesAndPrompts(server, context);

  return server;
}

module.exports = { createMcpServer };
