/**
 * Real PostgreSQL + real HTTP Streamable HTTP MCP integration tests using the
 * official `@modelcontextprotocol/sdk` Client and StreamableHTTPClientTransport.
 *
 * Verifies dual-tier token isolation (`API_BEARER_TOKEN` tracking-only vs
 * `MCP_BEARER_TOKEN` full workbench), `MCP_READ_ONLY=true`, per-user isolation,
 * server-side star search/pagination, safe writes, bounded changelogs, resources,
 * prompts, and zero leakage of `User.accessToken`.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');

const {
  sequelize,
  User,
  Repo,
  Release,
  TrackedRepo,
  TrackedRelease,
  REPO_SYNC_CONFLICT_FIELDS
} = require('../src/models');
const mcpRouter = require('../src/routes/mcp');
const aiDiscoveryRouter = require('../src/routes/aiDiscovery');
const { DAY_MS } = require('../src/lib/releasePolicy');
const { skipReason, reset, close, starPayload } = require('./helpers/db');

async function resetAll() {
  await reset();
  await sequelize.query('TRUNCATE TABLE "TrackedReleases", "TrackedRepos" RESTART IDENTITY CASCADE');
}

async function startTestServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use(aiDiscoveryRouter);
  app.use('/mcp', mcpRouter);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

async function connectMcpClient(baseUrl, token) {
  const client = new Client({ name: 'mcp-integration-test', version: '1.0.0' });
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers }
  });
  await client.connect(transport);
  return { client, transport };
}

test('MCP Streamable HTTP end-to-end integration against real PostgreSQL', async (t) => {
  const skip = await skipReason();
  if (skip) {
    t.skip(skip);
    return;
  }

  const prevEnv = {
    MCP_BEARER_TOKEN: process.env.MCP_BEARER_TOKEN,
    API_BEARER_TOKEN: process.env.API_BEARER_TOKEN,
    MCP_READ_ONLY: process.env.MCP_READ_ONLY,
    TRACKING_GITHUB_USER: process.env.TRACKING_GITHUB_USER,
    APP_URL: process.env.APP_URL
  };

  process.env.MCP_BEARER_TOKEN = 'test-mcp-full-token-xyz';
  process.env.API_BEARER_TOKEN = 'test-tracking-only-token-abc';
  process.env.MCP_READ_ONLY = 'false';
  process.env.TRACKING_GITHUB_USER = 'alice';

  const { server, baseUrl } = await startTestServer();
  process.env.APP_URL = baseUrl;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await close();
  });

  await t.test('serves /llm.txt, /llms.txt, and /.well-known/mcp.json publicly', async () => {
    const [llmRes, llmsRes, manifestRes] = await Promise.all([
      fetch(`${baseUrl}/llm.txt`),
      fetch(`${baseUrl}/llms.txt`),
      fetch(`${baseUrl}/.well-known/mcp.json`)
    ]);

    assert.equal(llmRes.status, 200);
    assert.equal(llmsRes.status, 200);
    assert.equal(manifestRes.status, 200);

    const llmText = await llmRes.text();
    const llmsText = await llmsRes.text();
    const manifest = await manifestRes.json();

    assert.equal(llmText, llmsText);
    assert.match(llmText, /^# my-gitstars/);
    assert.equal(llmText.includes(process.env.MCP_BEARER_TOKEN), false);
    assert.equal(llmText.includes(process.env.API_BEARER_TOKEN), false);
    assert.equal(manifest.transport.endpoint, `${baseUrl}/mcp`);
    assert.equal(manifest.documentation, `${baseUrl}/llm.txt`);
  });

  await t.test('API_BEARER_TOKEN exposes strictly tracking tools/resources/prompts and never touches Stars', async () => {
    await resetAll();
    const alice = await User.create({ githubId: 'u-alice', username: 'alice', accessToken: 'gho_secret_alice_token' });
    await Repo.upsert(
      {
        ...starPayload(5001, 'private-secret-star'),
        UserId: alice.id,
        fullName: 'alice/private-secret-star',
        notes: 'Highly personal note',
        customTags: ['personal']
      },
      { conflictFields: REPO_SYNC_CONFLICT_FIELDS }
    );

    const { client, transport } = await connectMcpClient(baseUrl, process.env.API_BEARER_TOKEN);
    try {
      const { tools } = await client.listTools();
      const toolNames = tools.map(item => item.name).sort();
      assert.deepEqual(toolNames, [
        'get_release_summary',
        'get_tracked_repo_releases',
        'list_tracked_repos',
        'refresh_tracked_releases',
        'update_tracked_repo',
        'upsert_tracked_repos'
      ]);

      const { resources } = await client.listResources();
      assert.deepEqual(
        resources.map(r => r.uri).sort(),
        ['gitstars://guide', 'gitstars://tracking/summary']
      );

      const { prompts } = await client.listPrompts();
      assert.deepEqual(
        prompts.map(p => p.name).sort(),
        ['emergency_cve_check', 'review_safe_upgrades']
      );

      // Upsert tracked repos via MCP without touching starred Repos table.
      const upsertRes = await client.callTool({
        name: 'upsert_tracked_repos',
        arguments: {
          repos: [
            { repo: 'Traefik/Traefik', currently_used_version: '3.2.0', source: 'compose-edge', tags: ['proxy'] },
            { repo: 'immich-app/immich', currently_used_version: 'latest', source: 'compose-media' }
          ]
        }
      });
      assert.equal(upsertRes.isError, undefined);
      assert.equal(upsertRes.structuredContent.created, 2);

      // Seed cached releases with long changelog body to test cooldown & truncation.
      const traefik = await TrackedRepo.findOne({ where: { repo: 'traefik/traefik' } });
      const now = Date.now();
      await TrackedRelease.bulkCreate([
        {
          trackedRepoId: traefik.id,
          githubReleaseId: 'rel-new',
          tagName: 'v3.4.0',
          name: '3.4.0',
          body: 'X'.repeat(5000),
          htmlUrl: 'https://github.com/traefik/traefik/releases/tag/v3.4.0',
          publishedAt: new Date(now - 2 * DAY_MS),
          isPrerelease: false,
          isDraft: false
        },
        {
          trackedRepoId: traefik.id,
          githubReleaseId: 'rel-safe',
          tagName: 'v3.3.1',
          name: '3.3.1',
          body: 'Stable release notes',
          htmlUrl: 'https://github.com/traefik/traefik/releases/tag/v3.3.1',
          publishedAt: new Date(now - 14 * DAY_MS),
          isPrerelease: false,
          isDraft: false
        }
      ]);
      await traefik.update({ hasReleases: true, releasesLastFetched: new Date(now) });

      const summaryCall = await client.callTool({
        name: 'get_release_summary',
        arguments: { updates_only: true, include_cooldown: true }
      });
      const envPayload = summaryCall.structuredContent;
      assert.equal(envPayload.schema_version, 1);
      assert.equal(envPayload.summary.upgrade_available, 1);
      assert.equal(envPayload.summary.latest_tag_risk, 1);
      assert.equal(JSON.stringify(summaryCall).includes('gho_secret_alice_token'), false);

      // Changelog truncation check.
      const relCall = await client.callTool({
        name: 'get_tracked_repo_releases',
        arguments: { repo: 'traefik/traefik', limit: 2, max_body_chars: 300 }
      });
      assert.equal(relCall.structuredContent.releases[0].body_truncated, true);
      assert.match(relCall.structuredContent.releases[0].body, /\[truncated:/);

      // Attempting to invoke a Star tool with API_BEARER_TOKEN must be rejected cleanly.
      const blockedCall = await client.callTool({
        name: 'search_starred_repos',
        arguments: { query: 'private' }
      });
      assert.equal(blockedCall.isError, true);
      assert.match(blockedCall.content[0].text, /not found/i);
      assert.equal(JSON.stringify(blockedCall).includes('private-secret-star'), false);

      // Personal star row remains untouched.
      assert.equal(await Repo.count({ where: { UserId: alice.id } }), 1);
    } finally {
      await transport.close().catch(() => {});
      await client.close().catch(() => {});
    }
  });

  await t.test('MCP_BEARER_TOKEN unlocks full workbench with strict per-user isolation and safe writes', async () => {
    await resetAll();
    const alice = await User.create({ githubId: 'u-alice', username: 'alice', accessToken: 'gho_secret_alice_token' });
    const bob = await User.create({ githubId: 'u-bob', username: 'bob', accessToken: 'gho_secret_bob_token' });

    await Repo.bulkCreate([
      {
        ...starPayload(6001, 'ripgrep'),
        UserId: alice.id,
        owner: 'BurntSushi',
        fullName: 'BurntSushi/ripgrep',
        description: 'Fast recursive line-oriented search tool in Rust',
        language: 'Rust',
        stargazersCount: 52000,
        customTags: ['cli', 'search'],
        topics: ['rust', 'grep'],
        notes: 'Daily grep replacement on macOS',
        isFollowed: true,
        hasReleases: true,
        latestVersion: 'v14.1.1',
        currentlyUsedVersion: 'v14.0.0',
        updateAvailable: true,
        releasesLastFetched: new Date()
      },
      {
        ...starPayload(6002, 'caddy'),
        UserId: alice.id,
        owner: 'caddyserver',
        fullName: 'caddyserver/caddy',
        description: 'Fast and extensible multi-platform HTTP server',
        language: 'Go',
        stargazersCount: 60000,
        customTags: ['infra'],
        topics: ['reverse-proxy', 'tls'],
        notes: null,
        isFollowed: true
      },
      {
        ...starPayload(6003, 'bob-only-secret'),
        UserId: bob.id,
        owner: 'bob',
        fullName: 'bob/bob-only-secret',
        description: 'Should never be visible to alice',
        language: 'Rust',
        customTags: ['cli'],
        notes: 'Bobs private note',
        isFollowed: true
      }
    ]);

    const rgRepo = await Repo.findOne({ where: { UserId: alice.id, name: 'ripgrep' } });
    await Release.bulkCreate([
      {
        repoId: rgRepo.id,
        githubReleaseId: 'rg-14-1-1',
        tagName: 'v14.1.1',
        name: '14.1.1',
        body: 'Bug fixes and speedups',
        publishedAt: new Date(Date.now() - 20 * DAY_MS),
        isPrerelease: false,
        isDraft: false
      },
      {
        repoId: rgRepo.id,
        githubReleaseId: 'rg-14-0-0',
        tagName: 'v14.0.0',
        name: '14.0.0',
        body: 'Initial 14 release',
        publishedAt: new Date(Date.now() - 120 * DAY_MS),
        isPrerelease: false,
        isDraft: false
      }
    ]);

    const { client, transport } = await connectMcpClient(baseUrl, process.env.MCP_BEARER_TOKEN);
    try {
      const { tools } = await client.listTools();
      assert.equal(tools.length, 17);

      // Search with query + language + tag combined, verifying Bob's repo is isolated out.
      const searchRes = await client.callTool({
        name: 'search_starred_repos',
        arguments: { query: 'grep', language: 'rust', tags: ['cli'], limit: 10 }
      });
      const searchData = searchRes.structuredContent;
      assert.equal(searchData.total_matched, 1);
      assert.equal(searchData.items[0].full_name, 'BurntSushi/ripgrep');
      assert.equal(JSON.stringify(searchData).includes('bob-only-secret'), false);
      assert.equal(JSON.stringify(searchData).includes('gho_secret_alice_token'), false);

      // Cannot inspect Bob's repo even by slug.
      const bobLookup = await client.callTool({
        name: 'get_starred_repo',
        arguments: { repo: 'bob/bob-only-secret' }
      });
      assert.equal(bobLookup.isError, true);

      // Safe writes: tags, notes, version on Alice's repo.
      const tagAdd = await client.callTool({
        name: 'update_star_tags',
        arguments: { repo: 'burntsushi/ripgrep', tags: ['terminal', 'favorite'], action: 'add' }
      });
      assert.equal(tagAdd.isError, undefined);
      assert.deepEqual(tagAdd.structuredContent.tags.sort(), ['cli', 'favorite', 'search', 'terminal']);

      const notesUpdate = await client.callTool({
        name: 'update_star_notes',
        arguments: { repo: 'burntsushi/ripgrep', notes: 'Updated via MCP agent' }
      });
      assert.equal(notesUpdate.structuredContent.notes, 'Updated via MCP agent');

      const versionUpdate = await client.callTool({
        name: 'set_star_version',
        arguments: { repo: 'burntsushi/ripgrep', version: 'v14.1.1' }
      });
      assert.equal(versionUpdate.structuredContent.currently_used_version, 'v14.1.1');
      assert.equal(versionUpdate.structuredContent.update_available, false);

      // Resources & prompts work end-to-end.
      const statsResource = await client.readResource({ uri: 'gitstars://stars/stats' });
      const statsJson = JSON.parse(statsResource.contents[0].text);
      assert.equal(statsJson.followed, 2);
      assert.equal(statsJson.with_notes, 1);

      const guideResource = await client.readResource({ uri: 'gitstars://guide' });
      assert.match(guideResource.contents[0].text, /^# my-gitstars/);

      const promptRes = await client.getPrompt({
        name: 'triage_starred_repos',
        arguments: { query: 'rust', limit: '5' }
      });
      assert.match(promptRes.messages[0].content.text, /list_star_tags/);
    } finally {
      await transport.close().catch(() => {});
      await client.close().catch(() => {});
    }
  });

  await t.test('MCP_READ_ONLY=true removes all write tools across scopes', async () => {
    process.env.MCP_READ_ONLY = 'true';
    try {
      const { client, transport } = await connectMcpClient(baseUrl, process.env.MCP_BEARER_TOKEN);
      try {
        const { tools } = await client.listTools();
        assert.equal(tools.length, 10);
        assert.equal(tools.every(tool => tool.annotations?.readOnlyHint === true), true);
        assert.equal(tools.some(tool => tool.name === 'update_star_notes'), false);
        assert.equal(tools.some(tool => tool.name === 'upsert_tracked_repos'), false);
      } finally {
        await transport.close().catch(() => {});
        await client.close().catch(() => {});
      }
    } finally {
      process.env.MCP_READ_ONLY = 'false';
    }
  });
});
