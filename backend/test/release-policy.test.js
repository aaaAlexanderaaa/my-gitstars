const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DAY_MS,
  normalizeRepoSlug,
  parseCooldownDaysParam,
  isUnpinnedTag,
  isPrereleaseTag,
  compareVersions,
  evaluateReleaseStatus,
  hasNormalizedUpdate
} = require('../src/lib/releasePolicy');

const NOW = new Date('2026-12-01T00:00:00.000Z');
const daysAgo = (days) => new Date(NOW.getTime() - days * DAY_MS);

test('normalizeRepoSlug lowercases valid owner/repo and rejects malformed inputs', () => {
  assert.deepEqual(normalizeRepoSlug('  Traefik/Traefik  '), {
    repo: 'traefik/traefik',
    owner: 'traefik',
    name: 'traefik'
  });
  assert.deepEqual(normalizeRepoSlug('n8n-io/n8n.js'), {
    repo: 'n8n-io/n8n.js',
    owner: 'n8n-io',
    name: 'n8n.js'
  });
  assert.equal(normalizeRepoSlug('traefik'), null);
  assert.equal(normalizeRepoSlug('a/b/c'), null);
  assert.equal(normalizeRepoSlug('../secret'), null);
  assert.equal(normalizeRepoSlug('owner/..'), null);
  assert.equal(normalizeRepoSlug('owner/bad space'), null);
  assert.equal(normalizeRepoSlug(null), null);
});

test('parseCooldownDaysParam accepts 0 and positive integers, rejects invalid strings', () => {
  assert.deepEqual(parseCooldownDaysParam(undefined, 7), { valid: true, value: 7 });
  assert.deepEqual(parseCooldownDaysParam('0', 7), { valid: true, value: 0 });
  assert.deepEqual(parseCooldownDaysParam('14', 7), { valid: true, value: 14 });
  assert.equal(parseCooldownDaysParam('-1', 7).valid, false);
  assert.equal(parseCooldownDaysParam('3.5', 7).valid, false);
  assert.equal(parseCooldownDaysParam('abc', 7).valid, false);
});

test('prerelease and unpinned tag detection catches common conventions without false positives', () => {
  for (const tag of ['v2.0.0-rc1', 'v2.0.0-rc.1', '1.0.0-beta', '1.0.0-alpha.2', '1.0.0-dev.4', '1.0.0-pre1', 'nightly-20261130']) {
    assert.equal(isPrereleaseTag(tag), true, `expected prerelease: ${tag}`);
  }
  for (const tag of ['v1.2.3', '2026.11.0', 'v1.2.3-lts', 'release-1.4.0', 'arc-2.0.0']) {
    assert.equal(isPrereleaseTag(tag), false, `expected stable: ${tag}`);
  }
  for (const tag of ['latest', ':latest', 'LATEST', 'main', 'edge', 'nightly']) {
    assert.equal(isUnpinnedTag(tag), true, `expected unpinned: ${tag}`);
  }
  assert.equal(isUnpinnedTag('v1.2.3'), false);
});

test('compareVersions normalizes leading v and handles 2-segment, 3-segment, and CalVer', () => {
  assert.equal(compareVersions('v1.2.0', '1.2.0'), 0);
  assert.equal(compareVersions('v1.2', '1.2.0'), 0);
  assert.equal(compareVersions('1.10.0', '1.2.9'), 1);
  assert.equal(compareVersions('v2026.11.1', '2026.11.0'), 1);
  assert.equal(compareVersions('1.2.0-rc1', '1.2.0'), -1);
  assert.equal(compareVersions('custom-hash', '1.0.0'), null);
  assert.equal(hasNormalizedUpdate('v1.2.0', '1.2.0'), false);
  assert.equal(hasNormalizedUpdate('1.2.0', 'v1.3.0'), true);
});

test('evaluateReleaseStatus enforces 7-day cooldown, exposes latest + safe, and classifies all 5 states', () => {
  const releases = [
    { tagName: 'v1.5.0', publishedAt: daysAgo(1), isDraft: true, isPrerelease: false },
    { tagName: 'v1.5.0-rc1', publishedAt: daysAgo(1), isDraft: false, isPrerelease: false },
    { tagName: 'v1.4.0', publishedAt: daysAgo(2), isDraft: false, isPrerelease: false, htmlUrl: 'https://github.com/acme/app/releases/tag/v1.4.0' },
    { tagName: 'v1.3.0', publishedAt: daysAgo(16), isDraft: false, isPrerelease: false, htmlUrl: 'https://github.com/acme/app/releases/tag/v1.3.0' },
    { tagName: 'v1.2.0', publishedAt: daysAgo(40), isDraft: false, isPrerelease: false }
  ];

  // 1. upgrade_available: safe (1.3.0, 16d) > current (1.2.0); latest (1.4.0, 2d) still exposed
  const upgrade = evaluateReleaseStatus({
    repo: 'acme/app',
    currentlyUsedVersion: '1.2.0',
    releases,
    cooldownDays: 7,
    now: NOW
  });
  assert.equal(upgrade.upgrade_status, 'upgrade_available');
  assert.equal(upgrade.update_available, true);
  assert.equal(upgrade.safe_version, '1.3.0');
  assert.equal(upgrade.latest_version, '1.4.0');
  assert.equal(upgrade.safe.age_days, 16);
  assert.equal(upgrade.latest.age_days, 2);

  // 2. cooldown: running 1.3.0, latest 1.4.0 is only 2 days old (< 7d) -> emergency latest metadata preserved
  const cooling = evaluateReleaseStatus({
    repo: 'acme/app',
    currentlyUsedVersion: 'v1.3.0',
    releases,
    cooldownDays: 7,
    now: NOW
  });
  assert.equal(cooling.upgrade_status, 'cooldown');
  assert.equal(cooling.update_available, false);
  assert.equal(cooling.latest.tag, 'v1.4.0');
  assert.equal(cooling.latest.url, 'https://github.com/acme/app/releases/tag/v1.4.0');

  // 2b. cooldown_days=0 disables cooldown immediately
  const immediate = evaluateReleaseStatus({
    repo: 'acme/app',
    currentlyUsedVersion: '1.3.0',
    releases,
    cooldownDays: 0,
    now: NOW
  });
  assert.equal(immediate.upgrade_status, 'upgrade_available');
  assert.equal(immediate.update_available, true);
  assert.equal(immediate.safe_version, '1.4.0');

  // 3. up_to_date: 1.4.0 matches v1.4.0 without false positive
  const upToDate = evaluateReleaseStatus({
    repo: 'acme/app',
    currentlyUsedVersion: '1.4.0',
    releases,
    cooldownDays: 7,
    now: NOW
  });
  assert.equal(upToDate.upgrade_status, 'up_to_date');
  assert.equal(upToDate.update_available, false);

  // 4. latest_tag_risk: unpinned :latest tag flagged while safe/latest stay populated
  const unpinned = evaluateReleaseStatus({
    repo: 'acme/app',
    currentlyUsedVersion: ':latest',
    releases,
    cooldownDays: 7,
    now: NOW
  });
  assert.equal(unpinned.upgrade_status, 'latest_tag_risk');
  assert.equal(unpinned.update_available, false);
  assert.equal(unpinned.safe_version, '1.3.0');

  // 5. unknown: unparseable or missing current version still returns latest/safe windows
  const unknown = evaluateReleaseStatus({
    repo: 'acme/app',
    currentlyUsedVersion: null,
    releases,
    cooldownDays: 7,
    now: NOW
  });
  assert.equal(unknown.upgrade_status, 'unknown');
  assert.equal(unknown.update_available, false);
  assert.equal(unknown.latest_version, '1.4.0');
  assert.equal(unknown.safe_version, '1.3.0');
});
