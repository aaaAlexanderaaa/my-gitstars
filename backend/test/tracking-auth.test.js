const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createTrackingAuthMiddleware,
  extractBearerToken,
  timingSafeTokenMatch
} = require('../src/middleware/trackingAuth');

function runMiddleware(middleware, reqOverrides = {}) {
  let nextCalled = false;
  let statusCode = null;
  let jsonBody = null;

  const req = {
    headers: {},
    isAuthenticated: () => false,
    ...reqOverrides
  };
  const res = {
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

  return { nextCalled, statusCode, jsonBody, req };
}

test('extractBearerToken parses RFC 6750 headers cleanly', () => {
  assert.equal(extractBearerToken('Bearer abc123'), 'abc123');
  assert.equal(extractBearerToken('bearer   token-xyz'), 'token-xyz');
  assert.equal(extractBearerToken('Basic dXNlcjpwYXNz'), null);
  assert.equal(extractBearerToken('Bearer '), null);
  assert.equal(extractBearerToken(undefined), null);
});

test('timingSafeTokenMatch handles equal, unequal, and differing lengths safely', () => {
  assert.equal(timingSafeTokenMatch('secret-token-value', 'secret-token-value'), true);
  assert.equal(timingSafeTokenMatch('secret-token-value', 'secret-token-valuX'), false);
  assert.equal(timingSafeTokenMatch('secret-token-value', 'short'), false);
  assert.equal(timingSafeTokenMatch('', ''), false);
});

test('trackingAuth allows authenticated browser session even when API_BEARER_TOKEN is unset', () => {
  const mw = createTrackingAuthMiddleware(() => '');
  const result = runMiddleware(mw, {
    isAuthenticated: () => true,
    user: { id: 1, username: 'alex' }
  });
  assert.equal(result.nextCalled, true);
  assert.equal(result.req.authMode, 'session');
});

test('trackingAuth rejects Bearer headers when API_BEARER_TOKEN is unset', () => {
  const mw = createTrackingAuthMiddleware(() => undefined);
  const result = runMiddleware(mw, {
    headers: { authorization: 'Bearer any-token' }
  });
  assert.equal(result.nextCalled, false);
  assert.equal(result.statusCode, 401);
  assert.deepEqual(result.jsonBody, { error: 'Unauthorized' });
});

test('trackingAuth accepts matching Bearer token and rejects wrong token when configured', () => {
  const mw = createTrackingAuthMiddleware(() => 'prod-secret-token-99');

  const ok = runMiddleware(mw, {
    headers: { authorization: 'Bearer prod-secret-token-99' }
  });
  assert.equal(ok.nextCalled, true);
  assert.equal(ok.req.authMode, 'bearer');

  const bad = runMiddleware(mw, {
    headers: { authorization: 'Bearer wrong-token' }
  });
  assert.equal(bad.nextCalled, false);
  assert.equal(bad.statusCode, 401);
});
