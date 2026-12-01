/**
 * Real PostgreSQL integration tests for programmatic release tracking (`TrackedRepos`
 * and `TrackedReleases`), star isolation, OAuth token reuse, refresh error handling,
 * and the shared v1 release summary envelope.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  sequelize,
  User,
  Repo,
  TrackedRepo,
  TrackedRelease,
  REPO_SYNC_CONFLICT_FIELDS
} = require('../src/models');
const TrackingService = require('../src/services/trackingService');
const TrackingSummaryService = require('../src/services/trackingSummaryService');
const SyncService = require('../src/services/syncService');
const { DAY_MS } = require('../src/lib/releasePolicy');
const { skipReason, reset, close, starPayload } = require('./helpers/db');

async function resetAll() {
  await reset();
  await sequelize.query('TRUNCATE TABLE "TrackedReleases", "TrackedRepos" RESTART IDENTITY CASCADE');
}

function stubTrackingGitHub(mapByRepo = {}) {
  return {
    rateLimitRemaining: 5000,
    getRepositoryMetadata: async (owner, name) => {
      const entry = mapByRepo[`${owner}/${name}`];
      if (!entry || entry.notFound) {
        const err = new Error('Not Found');
        err.status = 404;
        throw err;
      }
      if (entry.error) throw entry.error;
      return entry.metadata || {
        description: `${owner}/${name} description`,
        language: 'Go',
        stargazersCount: 1200,
        forksCount: 140,
        topics: ['infra']
      };
    },
    getRepositoryReleases: async (owner, name) => {
      const entry = mapByRepo[`${owner}/${name}`];
      if (!entry) return [];
      if (entry.error) throw entry.error;
      return entry.releases || [];
    }
  };
}

test('programmatic release tracking and v1 summary envelope', async (t) => {
  const skip = await skipReason();
  if (skip) {
    t.skip(skip);
    return;
  }

  t.after(close);

  await t.test('idempotently syncs lowercase owner/repo without touching GitHub stars', async () => {
    await resetAll();
    const user = await User.create({ githubId: 'u1', username: 'owner', accessToken: 'tok-1' });
    await Repo.upsert(
      { ...starPayload(900100, 'starred-only'), UserId: user.id, isFollowed: true, customTags: ['keep-tag'] },
      { conflictFields: REPO_SYNC_CONFLICT_FIELDS }
    );

    const first = await TrackingService.syncTrackedRepos([
      { repo: 'Traefik/Traefik', currently_used_version: '3.2.1', source: 'compose-edge', notes: 'edge proxy', tags: ['infra'] },
      { repo: 'immich-app/immich', currently_used_version: 'latest', source: 'compose-media' }
    ]);
    assert.equal(first.created, 2);
    assert.equal(first.updated, 0);
    assert.equal(first.synced, 2);

    // Second sync omits notes/tags -> existing user notes and tags are preserved.
    const second = await TrackingService.syncTrackedRepos([
      { repo: 'traefik/traefik', currently_used_version: '3.3.0' }
    ]);
    assert.equal(second.created, 0);
    assert.equal(second.updated, 1);

    const traefik = await TrackedRepo.findOne({ where: { repo: 'traefik/traefik' } });
    assert.equal(traefik.currentlyUsedVersion, '3.3.0');
    assert.equal(traefik.source, 'compose-edge');
    assert.equal(traefik.notes, 'edge proxy');
    assert.deepEqual(traefik.customTags, ['infra']);

    // Starred Repos table was neither polluted nor altered.
    const starredRepos = await Repo.findAll({ where: { UserId: user.id } });
    assert.equal(starredRepos.length, 1);
    assert.equal(starredRepos[0].name, 'starred-only');
    assert.deepEqual(starredRepos[0].customTags, ['keep-tag']);
  });

  await t.test('replace mode removes omitted tracked entries, guards empty replace, and isolates stars', async () => {
    await resetAll();
    const user = await User.create({ githubId: 'u2', username: 'owner2', accessToken: 'tok-2' });
    await Repo.upsert(
      { ...starPayload(900200, 'kept-star'), UserId: user.id, isFollowed: true },
      { conflictFields: REPO_SYNC_CONFLICT_FIELDS }
    );

    await TrackingService.syncTrackedRepos([
      { repo: 'traefik/traefik', currently_used_version: '3.2.1' },
      { repo: 'caddyserver/caddy', currently_used_version: '2.9.0' }
    ]);

    await assert.rejects(
      () => TrackingService.syncTrackedRepos([], { mode: 'replace' }),
      /allow_empty_replace/
    );

    const replaced = await TrackingService.syncTrackedRepos(
      [{ repo: 'traefik/traefik', currently_used_version: '3.2.1' }],
      { mode: 'replace' }
    );
    assert.equal(replaced.removed, 1);
    assert.equal(await TrackedRepo.count(), 1);

    // Star unfollow sweep never touches TrackedRepos.
    await SyncService.reconcileUnfollowed(user.id, new Set(['999999']));
    assert.equal(await TrackedRepo.count(), 1);
  });

  await t.test('refresh stores releases, distinguishes 404 repo errors, and evaluates v1 summary', async () => {
    await resetAll();
    await User.create({ githubId: 'u3', username: 'owner3', accessToken: 'tok-3' });

    const now = new Date('2026-12-01T00:00:00.000Z');
    const daysAgo = (d) => new Date(now.getTime() - d * DAY_MS);

    await TrackingService.syncTrackedRepos([
      { repo: 'traefik/traefik', currently_used_version: '3.2.1', source: 'compose-edge' },
      { repo: 'caddyserver/caddy', currently_used_version: '2.9.0', source: 'compose-edge' },
      { repo: 'immich-app/immich', currently_used_version: ':latest', source: 'compose-media' },
      { repo: 'missing/repo-404', currently_used_version: '1.0.0', source: 'legacy' }
    ]);

    const ghStub = stubTrackingGitHub({
      'traefik/traefik': {
        releases: [
          { githubReleaseId: 't-rc', tagName: 'v3.5.0-rc1', publishedAt: daysAgo(1), isPrerelease: false, isDraft: false },
          { githubReleaseId: 't-new', tagName: 'v3.4.0', publishedAt: daysAgo(2), htmlUrl: 'https://github.com/traefik/traefik/releases/tag/v3.4.0', isPrerelease: false, isDraft: false },
          { githubReleaseId: 't-safe', tagName: 'v3.3.2', publishedAt: daysAgo(15), htmlUrl: 'https://github.com/traefik/traefik/releases/tag/v3.3.2', isPrerelease: false, isDraft: false }
        ]
      },
      'caddyserver/caddy': {
        releases: [
          { githubReleaseId: 'c-new', tagName: 'v2.9.1', publishedAt: daysAgo(3), htmlUrl: 'https://github.com/caddyserver/caddy/releases/tag/v2.9.1', isPrerelease: false, isDraft: false },
          { githubReleaseId: 'c-cur', tagName: 'v2.9.0', publishedAt: daysAgo(30), htmlUrl: 'https://github.com/caddyserver/caddy/releases/tag/v2.9.0', isPrerelease: false, isDraft: false }
        ]
      },
      'immich-app/immich': {
        releases: [
          { githubReleaseId: 'i-safe', tagName: 'v1.123.0', publishedAt: daysAgo(14), htmlUrl: 'https://github.com/immich-app/immich/releases/tag/v1.123.0', isPrerelease: false, isDraft: false }
        ]
      },
      'missing/repo-404': { notFound: true }
    });

    const refreshRes = await TrackingService.refreshTrackedRepos({
      force: true,
      paceMs: 0,
      githubService: ghStub
    });
    assert.equal(refreshRes.processed, 4);
    assert.equal(refreshRes.successful, 3);
    assert.equal(refreshRes.failed, 1);

    // Ensure releases_last_fetched timestamps are fresh relative to fixed test `now`.
    await TrackedRepo.update(
      { releasesLastFetched: new Date(now.getTime() - 60 * 60 * 1000) },
      { where: { releasesFetchError: null } }
    );

    const summary = await TrackingSummaryService.buildReleaseSummary({ cooldownDays: 7, now });
    assert.equal(summary.schema_version, 1);
    assert.equal(summary.domain, 'opensource_releases');
    assert.equal(summary.owner, 'my-gitstars');
    assert.equal(summary.host_id, 'fleet');
    assert.equal(summary.stale_after_seconds, 28800);
    assert.equal(summary.status, 'partial');
    assert.deepEqual(summary.delta, { added: [], changed: [], removed: [] });
    assert.equal(summary.summary.total, 4);
    assert.equal(summary.summary.upgrade_available, 1);
    assert.equal(summary.summary.cooldown, 1);
    assert.equal(summary.summary.latest_tag_risk, 1);
    assert.equal(summary.summary.unknown, 1);
    assert.equal(summary.summary.fetch_errors, 1);

    const byRepo = new Map(summary.items.map(i => [i.repo, i]));
    assert.equal(byRepo.get('traefik/traefik').upgrade_status, 'upgrade_available');
    assert.equal(byRepo.get('traefik/traefik').safe_version, '3.3.2');
    assert.equal(byRepo.get('traefik/traefik').latest_version, '3.4.0');
    assert.equal(byRepo.get('caddyserver/caddy').upgrade_status, 'cooldown');
    assert.equal(byRepo.get('caddyserver/caddy').latest_version, '2.9.1');
    assert.equal(byRepo.get('immich-app/immich').upgrade_status, 'latest_tag_risk');
    assert.match(byRepo.get('missing/repo-404').fetch_error, /404/);

    // updates_only excludes cooldown unless include_cooldown=true
    const updatesOnly = await TrackingSummaryService.buildReleaseSummary({ updatesOnly: true, cooldownDays: 7, now });
    assert.deepEqual(updatesOnly.items.map(i => i.repo).sort(), ['immich-app/immich', 'traefik/traefik']);

    const withCooldown = await TrackingSummaryService.buildReleaseSummary({
      updatesOnly: true,
      includeCooldown: true,
      cooldownDays: 7,
      now
    });
    assert.deepEqual(
      withCooldown.items.map(i => i.repo).sort(),
      ['caddyserver/caddy', 'immich-app/immich', 'traefik/traefik']
    );

    // cooldown_days=0 immediately turns caddy into upgrade_available
    const zeroCooldown = await TrackingSummaryService.buildReleaseSummary({
      cooldownDays: 0,
      repos: ['caddyserver/caddy'],
      now
    });
    assert.equal(zeroCooldown.items.length, 1);
    assert.equal(zeroCooldown.items[0].upgrade_status, 'upgrade_available');
    assert.equal(zeroCooldown.items[0].safe_version, '2.9.1');

    // Stale detection when newest check is > 8h old
    const staleSummary = await TrackingSummaryService.buildReleaseSummary({
      cooldownDays: 7,
      now: new Date(now.getTime() + 10 * 60 * 60 * 1000)
    });
    assert.equal(staleSummary.status, 'stale');
  });

  await t.test('surfaces clear actionable error when no GitHub OAuth token is stored', async () => {
    await resetAll();
    await TrackingService.syncTrackedRepos([
      { repo: 'traefik/traefik', currently_used_version: '3.2.1' }
    ]);

    const summary = await TrackingSummaryService.buildReleaseSummary();
    assert.equal(summary.status, 'failed');
    assert.match(summary.error, /Sign in once via GitHub OAuth/);
  });

  await t.test('CRUD updates and deletes tracked repos cleanly with cascading release removal', async () => {
    await resetAll();
    await TrackingService.syncTrackedRepos([
      { repo: 'restic/restic', currently_used_version: '0.17.1', source: 'ansible' }
    ]);
    const tracked = await TrackedRepo.findOne({ where: { repo: 'restic/restic' } });
    await TrackedRelease.create({
      trackedRepoId: tracked.id,
      githubReleaseId: 'r-1',
      tagName: 'v0.17.3',
      publishedAt: new Date(Date.now() - 20 * DAY_MS)
    });

    await TrackingService.updateTrackedRepo(tracked.id, {
      currently_used_version: '0.17.3',
      tags: ['backup', 'cli'],
      notes: 'Verified prune'
    });
    const list = await TrackingSummaryService.listTrackedRepos();
    assert.equal(list.repos[0].upgrade_status, 'up_to_date');
    assert.deepEqual(list.repos[0].customTags, ['backup', 'cli']);

    await TrackingService.deleteTrackedRepo(tracked.id);
    assert.equal(await TrackedRepo.count(), 0);
    assert.equal(await TrackedRelease.count(), 0);
  });

  await t.test('getTrackedRepoReleases maps upstream GitHub 404 to 502 on explicit refresh and records fetch error', async () => {
    await resetAll();
    await TrackingService.syncTrackedRepos([
      { repo: 'ghost/missing-repo', currently_used_version: '1.0.0' }
    ]);
    const tracked = await TrackedRepo.findOne({ where: { repo: 'ghost/missing-repo' } });

    const failingGithub = {
      rateLimitRemaining: 5000,
      async getRepositoryMetadata() {
        const err = new Error('Not Found');
        err.status = 404;
        throw err;
      },
      async getRepositoryReleases() {
        return [];
      }
    };

    await assert.rejects(
      () => TrackingSummaryService.getTrackedRepoReleases(tracked.id, {
        refresh: true,
        githubService: failingGithub
      }),
      (err) => err.status === 502 && /not found or inaccessible on GitHub \(404\)/i.test(err.message)
    );

    // Non-refresh read succeeds and surfaces the recorded releasesFetchError.
    const cached = await TrackingSummaryService.getTrackedRepoReleases(tracked.id, {
      refresh: false,
      githubService: failingGithub
    });
    assert.match(cached.tracked.releasesFetchError, /404/);
  });
});
