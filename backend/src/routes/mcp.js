/**
 * Streamable HTTP MCP route (`/mcp`).
 *
 * Runs in stateless JSON-response mode (`sessionIdGenerator: undefined`,
 * `enableJsonResponse: true`) so single-container restarts and reverse proxies
 * never leave agents holding stale MCP session IDs.
 */
const express = require('express');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { ensureMcpAuth } = require('../middleware/mcpAuth');
const { createMcpServer } = require('../mcp/serverFactory');
const { resolveBaseUrl } = require('../lib/llmGuide');

const router = express.Router();

// Fail-closed dual-tier authentication on every `/mcp` method.
router.use(ensureMcpAuth);

router.post('/', async (req, res) => {
  const auth = req.mcpAuth || { scope: 'tracking', readOnly: true, user: null };
  const server = createMcpServer({
    scope: auth.scope,
    readOnly: auth.readOnly,
    user: auth.user,
    baseUrl: resolveBaseUrl(req)
  });

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error('[mcp] Error handling Streamable HTTP request:', error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: 'Internal server error'
        },
        id: null
      });
    }
  }
});

// Stateless Streamable HTTP server: reject standalone GET SSE streams and DELETE session teardown cleanly.
router.all('/', (req, res) => {
  res.setHeader('Allow', 'POST');
  res.status(405).json({
    jsonrpc: '2.0',
    error: {
      code: -32000,
      message: 'Method not allowed. This stateless MCP server accepts JSON-RPC POST requests on /mcp.'
    },
    id: null
  });
});

module.exports = router;
