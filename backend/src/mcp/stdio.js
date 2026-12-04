#!/usr/bin/env node
/**
 * Local stdio MCP server entrypoint (`cd backend && npm run mcp:stdio`).
 *
 * Reuses the exact same `createMcpServer()` tool/resource/prompt registry as
 * the HTTP `/mcp` route. Diagnostics write strictly to `stderr` so `stdout`
 * remains a clean JSON-RPC frame stream.
 */
const { loadEnv } = require('../config/env');
loadEnv();

const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { sequelize } = require('../models');
const { createMcpServer } = require('./serverFactory');
const { isMcpReadOnly } = require('../middleware/mcpAuth');
const { resolveBaseUrl } = require('../lib/llmGuide');

async function main() {
  await sequelize.authenticate();

  const scope = String(process.env.MCP_STDIO_SCOPE || 'full').trim().toLowerCase() === 'tracking'
    ? 'tracking'
    : 'full';
  const readOnly = isMcpReadOnly(process.env);

  const server = createMcpServer({
    scope,
    readOnly,
    baseUrl: resolveBaseUrl(null, process.env)
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[my-gitstars-mcp] stdio server ready (scope=${scope}, readOnly=${readOnly})`);

  const shutdown = async () => {
    await server.close().catch(() => {});
    await sequelize.close().catch(() => {});
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('[my-gitstars-mcp] fatal startup error:', error.message || error);
  process.exit(1);
});
