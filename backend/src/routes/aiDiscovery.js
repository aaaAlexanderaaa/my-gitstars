/**
 * Public, read-only AI discovery routes:
 *   - GET /llm.txt              Primary agent usage guide (plain text / Markdown)
 *   - GET /llms.txt             Standard plural alias returning identical content
 *   - GET /.well-known/mcp.json Machine-readable MCP discovery manifest
 *
 * Intentionally unauthenticated and free of user data or secrets so agents can
 * inspect capabilities, auth requirements, and schemas before connecting to `/mcp`.
 */
const express = require('express');
const {
  resolveBaseUrl,
  renderLlmTxt,
  buildMcpDiscoveryManifest
} = require('../lib/llmGuide');

const router = express.Router();

function serveLlmGuide(req, res) {
  const baseUrl = resolveBaseUrl(req);
  const body = renderLlmTxt({ baseUrl });
  const acceptsMarkdown = typeof req.headers.accept === 'string' &&
    req.headers.accept.includes('text/markdown') &&
    !req.headers.accept.includes('text/html');

  res.setHeader('Content-Type', acceptsMarkdown ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Link', '</.well-known/mcp.json>; rel="service-desc"; type="application/json"');
  res.status(200).send(body);
}

router.get('/llm.txt', serveLlmGuide);
router.get('/llms.txt', serveLlmGuide);

router.get('/.well-known/mcp.json', (req, res) => {
  const baseUrl = resolveBaseUrl(req);
  const manifest = buildMcpDiscoveryManifest({ baseUrl });
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Link', '</llm.txt>; rel="describedby"; type="text/plain"');
  res.status(200).json(manifest);
});

module.exports = router;
