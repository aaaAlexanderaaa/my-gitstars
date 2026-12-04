const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createMcpAuthMiddleware,
  isMcpReadOnly,
  getMcpAuthPosture
} = require('../src/middleware/mcpAuth');
const {
  resolveBaseUrl,
  renderLlmTxt,
  buildMcpDiscoveryManifest
} = require('../src/lib/llmGuide');
const { sanitizeErrorMessage } = require('../src/mcp/formatters');

function runMiddleware(middleware, reqOverrides = {}) {
  let nextCalled = false;
  let statusCode = null;
  let jsonBody = null;
  const headers = {};

  const req = {
    headers: {},
    isAuthenticated: () => false,
    ...reqOverrides
  };
  const res = {
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      jsonBody = body;
      return this;
    }
  };

  middleware(req, res, () => {
    nextCalled = true;
  });

  return { nextCalled, statusCode, jsonBody, headers, req };
}

test('mcpAuth fails closed with 401 and WWW-Authenticate when no session or token matches', () => {
  const mw = createMcpAuthMiddleware(() => ({ mcpToken: '', trackingToken: '', readOnly: false }));
  const res = runMiddleware(mw, { headers: { authorization: 'Bearer anything' } });
  assert.equal(res.nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.match(res.headers['www-authenticate'], /Bearer/);
  assert.equal(res.jsonBody.jsonrpc, '2.0');
  assert.equal(res.jsonBody.error.code, -32001);
});

test('mcpAuth grants full scope for browser session and MCP_BEARER_TOKEN, and tracking scope for API_BEARER_TOKEN', () => {
  const mw = createMcpAuthMiddleware(() => ({
    mcpToken: 'mcp-full-secret',
    trackingToken: 'tracking-only-secret',
    readOnly: false
  }));

  const sessionRes = runMiddleware(mw, {
    isAuthenticated: () => true,
    user: { id: 7, username: 'alex' }
  });
  assert.equal(sessionRes.nextCalled, true);
  assert.equal(sessionRes.req.mcpAuth.authMode, 'session');
  assert.equal(sessionRes.req.mcpAuth.scope, 'full');
  assert.equal(sessionRes.req.mcpAuth.user.id, 7);

  const fullBearer = runMiddleware(mw, {
    headers: { authorization: 'Bearer mcp-full-secret' }
  });
  assert.equal(fullBearer.nextCalled, true);
  assert.equal(fullBearer.req.mcpAuth.authMode, 'mcp_bearer');
  assert.equal(fullBearer.req.mcpAuth.scope, 'full');
  assert.equal(fullBearer.req.mcpAuth.readOnly, false);

  const trackingBearer = runMiddleware(mw, {
    headers: { authorization: 'Bearer tracking-only-secret' }
  });
  assert.equal(trackingBearer.nextCalled, true);
  assert.equal(trackingBearer.req.mcpAuth.authMode, 'tracking_bearer');
  assert.equal(trackingBearer.req.mcpAuth.scope, 'tracking');

  const wrongBearer = runMiddleware(mw, {
    headers: { authorization: 'Bearer wrong-secret' }
  });
  assert.equal(wrongBearer.nextCalled, false);
  assert.equal(wrongBearer.statusCode, 401);
});

test('isMcpReadOnly and getMcpAuthPosture parse env flags without exposing secrets', () => {
  assert.equal(isMcpReadOnly({}), false);
  assert.equal(isMcpReadOnly({ MCP_READ_ONLY: 'false' }), false);
  assert.equal(isMcpReadOnly({ MCP_READ_ONLY: 'true' }), true);
  assert.equal(isMcpReadOnly({ MCP_READ_ONLY: '1' }), true);

  const posture = getMcpAuthPosture({
    MCP_BEARER_TOKEN: 'super-secret-mcp',
    API_BEARER_TOKEN: '',
    MCP_READ_ONLY: 'true'
  });
  assert.deepEqual(posture, {
    mcpBearerConfigured: true,
    trackingBearerConfigured: false,
    readOnly: true
  });
});

test('renderLlmTxt and buildMcpDiscoveryManifest derive URLs cleanly, reflect read-only mode, and never leak secrets', () => {
  const fakeEnv = {
    APP_URL: 'https://stars.example.com/',
    MCP_BEARER_TOKEN: 'TOP_SECRET_MCP_TOKEN_999',
    API_BEARER_TOKEN: 'TOP_SECRET_API_TOKEN_888',
    RELEASE_COOLDOWN_DAYS: '10',
    MCP_READ_ONLY: 'false'
  };

  assert.equal(resolveBaseUrl(null, fakeEnv), 'https://stars.example.com');

  const guide = renderLlmTxt({ env: fakeEnv });
  assert.match(guide, /^# my-gitstars\n\n> /);
  assert.match(guide, /https:\/\/stars\.example\.com\/mcp/);
  assert.match(guide, /10 days/);
  assert.match(guide, /`get_release_summary`/);
  assert.match(guide, /`search_starred_repos`/);
  assert.match(guide, /`update_star_tags`/);
  assert.match(guide, /## Optional/);
  assert.equal(guide.includes('TOP_SECRET_MCP_TOKEN_999'), false);
  assert.equal(guide.includes('TOP_SECRET_API_TOKEN_888'), false);

  const readOnlyGuide = renderLlmTxt({ env: { ...fakeEnv, MCP_READ_ONLY: 'true' } });
  assert.match(readOnlyGuide, /read-only/i);
  assert.equal(readOnlyGuide.includes('`update_star_tags`'), false);
  assert.equal(readOnlyGuide.includes('`upsert_tracked_repos`'), false);
  assert.match(readOnlyGuide, /`search_starred_repos`/);
  assert.match(readOnlyGuide, /`get_release_summary`/);

  const manifest = buildMcpDiscoveryManifest({ env: { ...fakeEnv, MCP_READ_ONLY: 'true' } });
  assert.equal(manifest.transport.endpoint, 'https://stars.example.com/mcp');
  assert.equal(manifest.documentation, 'https://stars.example.com/llm.txt');
  assert.equal(manifest.llms_txt, 'https://stars.example.com/llms.txt');
  assert.equal(manifest.policy.read_only, true);
  assert.equal(manifest.policy.destructive_tools_enabled, false);
  assert.equal(manifest.policy.default_cooldown_days, 10);
  assert.equal(manifest.authentication.scopes.full.enabled, true);
  assert.equal(manifest.authentication.scopes.tracking.enabled, true);
  assert.equal(manifest.capabilities.tools.some(t => t.access === 'write'), false);
  assert.equal(JSON.stringify(manifest).includes('TOP_SECRET'), false);
});

test('sanitizeErrorMessage redacts accidental tokens', () => {
  const cleaned = sanitizeErrorMessage(new Error('Upstream failed with Bearer secret123 and token ghp_abcdef123456'));
  assert.equal(cleaned.includes('secret123'), false);
  assert.equal(cleaned.includes('ghp_abcdef123456'), false);
  assert.match(cleaned, /Bearer \[REDACTED\]/);
  assert.match(cleaned, /token \[REDACTED\]/);
});
