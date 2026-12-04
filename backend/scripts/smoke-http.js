/**
 * Smoke test: boots the real Express app with the database layer stubbed out and
 * exercises the whole HTTP surface - status codes, content types, auth guards, CORS,
 * static/SPA routing and the OAuth redirect.
 *
 * No database or GitHub credentials required, so it runs anywhere:
 *   npm test
 */
process.env.NODE_ENV = 'development';
process.env.GITHUB_CLIENT_ID = 'test-id';
process.env.GITHUB_CLIENT_SECRET = 'test-secret';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.APP_URL = 'http://localhost:4111';
process.env.PORT = '4111';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { sequelize } = require('../src/models');

const expectedFrontendDir = process.env.FRONTEND_DIR || path.resolve(__dirname, '../../frontend/build');
const frontendBuilt = fs.existsSync(path.join(expectedFrontendDir, 'index.html'));
if (process.env.SMOKE_REQUIRE_FRONTEND === '1' && !frontendBuilt) {
  console.error(`SMOKE_REQUIRE_FRONTEND=1 set, but ${expectedFrontendDir}/index.html is missing`);
  process.exit(1);
}

// --- stub the database -------------------------------------------------------
sequelize.authenticate = async () => true;
const seenSql = [];
sequelize.query = async function (sql, options) {
  const text = typeof sql === 'string' ? sql : sql.query;
  seenSql.push(text);
  if (options && options.type === 'SELECT') return [];
  return [[], 0];
};

const express = require('express');
const passport = require('passport');
const { configurePassport } = require('../src/config/passport');
const { configureMiddleware } = require('../src/config/middleware');
const { configureRoutes } = require('../src/config/routes');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
const { sessionStore, allowedOrigins } = configureMiddleware(app);

// The store object is already wired into express-session; swap its persistence for an
// in-memory map so the harness does not need a real Postgres. Construction, wiring and
// `sync()` (table creation) are still exercised against the stubbed dialect.
const memory = new Map();
sessionStore.get = (sid, cb) => process.nextTick(() => cb(null, memory.get(sid) || null));
sessionStore.set = (sid, data, cb) => { memory.set(sid, data); process.nextTick(() => cb(null)); };
sessionStore.touch = (sid, data, cb) => process.nextTick(() => cb(null));
sessionStore.destroy = (sid, cb) => { memory.delete(sid); process.nextTick(() => cb(null)); };

configurePassport(passport);
configureRoutes(app);

function request(method, path, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1',
      port: 4111,
      method,
      path,
      headers: {
        ...headers,
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    }, res => {
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: data.slice(0, 300),
        fullBody: data
      }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const results = [];
function check(name, condition, detail) {
  results.push({ name, ok: !!condition, detail });
}

(async () => {
  await sessionStore.sync();
  const server = app.listen(4111);
  await new Promise(r => server.once('listening', r));

  console.log('allowedOrigins:', allowedOrigins);

  const health = await request('GET', '/api/health');
  check('GET /api/health -> 200 JSON', health.status === 200 && health.headers['content-type'].includes('json'), `${health.status} ${health.body}`);
  check('GET /api/health includes Link header pointing to /llm.txt', (health.headers.link || '').includes('</llm.txt>'), String(health.headers.link));
  if (frontendBuilt) {
    check('health reports frontend present', health.body.includes('"frontend":"ok"'), health.body);
  } else {
    check('health reports frontend missing when unbuilt', health.body.includes('"frontend":"missing"'), health.body);
  }

  const llmTxt = await request('GET', '/llm.txt');
  check('GET /llm.txt -> 200 text/plain agent guide', llmTxt.status === 200 && (llmTxt.headers['content-type'] || '').includes('text/plain') && llmTxt.body.startsWith('# my-gitstars'), `${llmTxt.status} ${llmTxt.headers['content-type']}`);

  const llmsTxt = await request('GET', '/llms.txt');
  check('GET /llms.txt -> 200 alias matches /llm.txt', llmsTxt.status === 200 && llmsTxt.fullBody === llmTxt.fullBody, `${llmsTxt.status}`);

  const mcpManifest = await request('GET', '/.well-known/mcp.json');
  check('GET /.well-known/mcp.json -> 200 JSON discovery manifest', mcpManifest.status === 200 && (mcpManifest.headers['content-type'] || '').includes('json') && mcpManifest.fullBody.includes('"streamable-http"'), `${mcpManifest.status} ${mcpManifest.body}`);

  const user = await request('GET', '/auth/user');
  check('GET /auth/user unauthenticated -> 401 JSON', user.status === 401 && user.body.includes('Unauthorized'), `${user.status} ${user.body}`);

  const repos = await request('GET', '/api/repos');
  check('GET /api/repos unauthenticated -> 401 JSON', repos.status === 401, `${repos.status} ${repos.body}`);

  const unknownApi = await request('GET', '/api/does-not-exist');
  check('unknown /api path -> 404 JSON, not HTML', unknownApi.status === 404 && unknownApi.headers['content-type'].includes('json'), `${unknownApi.status} ${unknownApi.headers['content-type']} ${unknownApi.body}`);

  const unknownAuth = await request('GET', '/auth/nope');
  check('unknown /auth path -> 404 JSON', unknownAuth.status === 404 && unknownAuth.headers['content-type'].includes('json'), `${unknownAuth.status} ${unknownAuth.body}`);

  if (frontendBuilt) {
    const root = await request('GET', '/');
    check('GET / -> 200 html', root.status === 200 && root.headers['content-type'].includes('html'), `${root.status} ${root.headers['content-type']}`);

    const dash = await request('GET', '/dashboard');
    check('GET /dashboard -> 301 redirect to /dashboard/', dash.status === 301 && dash.headers.location === '/dashboard/', `${dash.status} ${dash.headers.location}`);

    const dashSlash = await request('GET', '/dashboard/');
    check('GET /dashboard/ -> 200 html', dashSlash.status === 200 && dashSlash.headers['content-type'].includes('html'), `${dashSlash.status} ${dashSlash.headers['content-type']}`);

    const bogusPage = await request('GET', '/totally/unknown/page');
    check('unknown page -> 404 (not 200 landing page)', bogusPage.status === 404, `${bogusPage.status}`);
  } else {
    const root = await request('GET', '/');
    check('GET / without built frontend -> 503 JSON', root.status === 503 && (root.headers['content-type'] || '').includes('json'), `${root.status} ${root.body}`);
  }

  const evilCors = await request('GET', '/api/health', { Origin: 'https://evil.example' });
  check('CORS: foreign origin gets no ACAO header', !evilCors.headers['access-control-allow-origin'], String(evilCors.headers['access-control-allow-origin']));

  const goodCors = await request('GET', '/api/health', { Origin: 'http://localhost:3000' });
  check('CORS: dev frontend origin allowed', goodCors.headers['access-control-allow-origin'] === 'http://localhost:3000', String(goodCors.headers['access-control-allow-origin']));

  const oauth = await request('GET', '/auth/github');
  const location = oauth.headers.location || '';
  check('GET /auth/github -> 302 to github', oauth.status === 302 && location.startsWith('https://github.com/login/oauth/authorize'), `${oauth.status} ${location.slice(0, 90)}`);
  check('OAuth redirect carries a state nonce', /[?&]state=[^&]+/.test(location), location.slice(0, 160));

  const logout = await request('POST', '/auth/logout');
  check('POST /auth/logout -> 200', logout.status === 200, `${logout.status} ${logout.body}`);

  const securityHeader = health.headers['x-content-type-options'];
  check('security headers present', securityHeader === 'nosniff', String(securityHeader));

  check('Sessions table created by store.sync()', seenSql.some(sql => /Sessions/i.test(sql)), seenSql.filter(s => /Sessions/i.test(s))[0] || 'none');

  // Every route added in this pass must exist and be guarded by authentication.
  const guarded = [
    ['GET', '/api/stats'],
    ['GET', '/api/export'],
    ['POST', '/api/import'],
    ['GET', '/api/tags/counts'],
    ['GET', '/api/custom-tags'],
    ['POST', '/api/repos/bulk-tags'],
    ['PATCH', '/api/tags/foo'],
    ['DELETE', '/api/tags/foo'],
    ['PUT', '/api/repos/1/notes'],
    ['DELETE', '/api/repos/unfollowed'],
    ['POST', '/api/repos/1/tags'],
    ['DELETE', '/api/repos/1/tags'],
    ['GET', '/api/repos/owner/name/readme'],
    ['GET', '/api/sync/status'],
    ['POST', '/api/sync'],
    ['GET', '/api/releases/repo/1'],
    ['GET', '/api/releases/evaluations'],
    ['GET', '/api/tracking/releases/summary'],
    ['GET', '/api/tracking/repos'],
    ['POST', '/api/tracking/repos/sync'],
    ['POST', '/api/tracking/refresh']
  ];

  for (const [method, path] of guarded) {
    const res = await request(method, path, {}, method === 'GET' || method === 'DELETE' ? undefined : {});
    const ok = res.status === 401 && (res.headers['content-type'] || '').includes('json');
    check(`${method} ${path} requires auth (401 JSON, route exists)`, ok, `${res.status} ${res.headers['content-type']} ${res.body}`);
  }

  // Bearer token auth is disabled by default when API_BEARER_TOKEN is unset.
  const disabledBearer = await request('GET', '/api/tracking/releases/summary', { Authorization: 'Bearer some-token' });
  check('Bearer token rejected when API_BEARER_TOKEN is unset -> 401', disabledBearer.status === 401, `${disabledBearer.status} ${disabledBearer.body}`);

  // When API_BEARER_TOKEN is set, valid Bearer passes /api/tracking/* and /mcp (tracking scope) but NEVER /api/repos.
  process.env.API_BEARER_TOKEN = 'smoke-test-secret-token';
  process.env.MCP_BEARER_TOKEN = 'smoke-test-mcp-full-token';
  try {
    const badBearer = await request('GET', '/api/tracking/releases/summary', { Authorization: 'Bearer wrong-token' });
    check('Invalid Bearer token on /api/tracking/releases/summary -> 401', badBearer.status === 401, `${badBearer.status} ${badBearer.body}`);

    const goodBearer = await request('GET', '/api/tracking/releases/summary', { Authorization: 'Bearer smoke-test-secret-token' });
    check('Valid Bearer token on /api/tracking/releases/summary -> 200 v1 JSON', goodBearer.status === 200 && goodBearer.body.includes('"schema_version":1'), `${goodBearer.status} ${goodBearer.body}`);

    const scopedRepos = await request('GET', '/api/repos', { Authorization: 'Bearer smoke-test-secret-token' });
    check('Bearer token is scoped to /api/tracking/* only (GET /api/repos -> 401)', scopedRepos.status === 401, `${scopedRepos.status} ${scopedRepos.body}`);

    const mcpNoAuth = await request('POST', '/mcp', { Accept: 'application/json, text/event-stream' }, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    check('POST /mcp without credentials -> 401 with WWW-Authenticate', mcpNoAuth.status === 401 && (mcpNoAuth.headers['www-authenticate'] || '').includes('Bearer'), `${mcpNoAuth.status} ${mcpNoAuth.body}`);

    const mcpGet = await request('GET', '/mcp', { Authorization: 'Bearer smoke-test-mcp-full-token' });
    check('GET /mcp on stateless server -> 405 Method Not Allowed', mcpGet.status === 405 && mcpGet.headers.allow === 'POST', `${mcpGet.status} ${mcpGet.body}`);

    const mcpTrackingTools = await request(
      'POST',
      '/mcp',
      { Authorization: 'Bearer smoke-test-secret-token', Accept: 'application/json, text/event-stream' },
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
    );
    check('POST /mcp with API_BEARER_TOKEN returns tracking tools only (no star tools)', mcpTrackingTools.status === 200 && mcpTrackingTools.fullBody.includes('get_release_summary') && !mcpTrackingTools.fullBody.includes('search_starred_repos'), `${mcpTrackingTools.status} ${mcpTrackingTools.body}`);

    const mcpFullTools = await request(
      'POST',
      '/mcp',
      { Authorization: 'Bearer smoke-test-mcp-full-token', Accept: 'application/json, text/event-stream' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }
    );
    check('POST /mcp with MCP_BEARER_TOKEN returns full workbench tools', mcpFullTools.status === 200 && mcpFullTools.fullBody.includes('get_release_summary') && mcpFullTools.fullBody.includes('search_starred_repos'), `${mcpFullTools.status} ${mcpFullTools.body}`);

    const mcpSubpath404 = await request('GET', '/mcp/unknown', { Authorization: 'Bearer smoke-test-mcp-full-token' });
    check('Unknown /mcp/* subpath -> 404 JSON, not HTML', mcpSubpath404.status === 404 && (mcpSubpath404.headers['content-type'] || '').includes('json'), `${mcpSubpath404.status} ${mcpSubpath404.body}`);
  } finally {
    delete process.env.API_BEARER_TOKEN;
    delete process.env.MCP_BEARER_TOKEN;
  }

  // The SPA fallback must not shadow a genuinely missing API route.
  const missing = await request('POST', '/api/not-a-route', {}, {});
  check('POST /api/not-a-route -> 404 JSON', missing.status === 404 && (missing.headers['content-type'] || '').includes('json'), `${missing.status} ${missing.body}`);

  server.close();
  await sequelize.close().catch(() => {});

  let failed = 0;
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  <-- ${r.detail}`}`);
    if (!r.ok) failed++;
  }
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(err => {
  console.error('HARNESS ERROR', err);
  process.exit(1);
});
