/**
 * Pure release-version normalization, prerelease filtering, supply-chain cooldown
 * math, and 5-state upgrade evaluation.
 *
 * Kept free of database and network dependencies with explicit UTC timestamps so
 * every rule is deterministic and testable without clock drift.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_COOLDOWN_DAYS = 7;

const REPO_SLUG_PATTERN = /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/;

const UNPINNED_TAGS = new Set([
  'latest',
  'main',
  'master',
  'edge',
  'nightly',
  'stable',
  'head',
  'canary',
  'dev'
]);

const PRERELEASE_MARKER_PATTERN =
  /(?:^|[-._+])(alpha|beta|rc|dev|pre|preview|canary|next|snapshot|nightly|edge)(?:$|[-._+\d])/i;

const VERSION_PATTERN =
  /^[vV]?(\d+)\.(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function getDefaultCooldownDays(env = process.env) {
  const raw = env && env.RELEASE_COOLDOWN_DAYS;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return DEFAULT_COOLDOWN_DAYS;
  }
  const parsed = Number.parseInt(String(raw).trim(), 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_COOLDOWN_DAYS;
}

function parseCooldownDaysParam(raw, fallback = getDefaultCooldownDays()) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { valid: true, value: fallback };
  }
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) {
    return { valid: false, error: 'cooldown_days must be a non-negative integer' };
  }
  const parsed = Number.parseInt(text, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 3650) {
    return { valid: false, error: 'cooldown_days must be between 0 and 3650' };
  }
  return { valid: true, value: parsed };
}

/**
 * Normalize an owner/repo string to lowercase and validate its structure.
 * Rejects path traversal ("..") and malformed segments.
 */
function normalizeRepoSlug(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim().toLowerCase();
  if (!REPO_SLUG_PATTERN.test(trimmed)) return null;
  const [owner, name] = trimmed.split('/');
  if (!owner || !name || owner === '.' || owner === '..' || name === '.' || name === '..') {
    return null;
  }
  if (trimmed.length > 200) return null;
  return { repo: `${owner}/${name}`, owner, name };
}

function stripLeadingV(tag) {
  if (typeof tag !== 'string') return '';
  return tag.trim().replace(/^[vV](?=\d)/, '');
}

function isUnpinnedTag(version) {
  if (typeof version !== 'string') return false;
  const normalized = version.trim().replace(/^:/, '').toLowerCase();
  if (!normalized) return false;
  return UNPINNED_TAGS.has(normalized);
}

function isPrereleaseTag(tagName) {
  if (typeof tagName !== 'string') return false;
  const trimmed = tagName.trim();
  if (!trimmed) return false;
  return PRERELEASE_MARKER_PATTERN.test(trimmed);
}

function isStableRelease(release) {
  if (!release || typeof release !== 'object') return false;
  if (release.isDraft === true || release.draft === true) return false;
  if (release.isPrerelease === true || release.prerelease === true) return false;
  const tagName = release.tagName || release.tag_name;
  if (typeof tagName !== 'string' || !tagName.trim()) return false;
  if (isPrereleaseTag(tagName)) return false;
  return true;
}

/**
 * Parse a semantic or numeric dotted version (with optional leading `v`).
 * Returns null for non-version labels so callers treat them as `unknown` instead of guessing.
 */
function parseVersion(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = VERSION_PATTERN.exec(trimmed);
  if (!match) return null;

  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = match[3] !== undefined ? Number.parseInt(match[3], 10) : 0;
  const extra = match[4] !== undefined ? Number.parseInt(match[4], 10) : 0;
  const prereleaseLabel = match[5] || null;
  const prerelease = Boolean(prereleaseLabel && isPrereleaseTag(`0.0.0-${prereleaseLabel}`));

  return {
    parts: [major, minor, patch, extra],
    prerelease,
    prereleaseLabel,
    normalized: stripLeadingV(trimmed)
  };
}

/**
 * Compare two version strings numerically.
 * Returns -1 (a < b), 0 (a == b), 1 (a > b), or null when either cannot be parsed.
 */
function compareVersions(a, b) {
  const parsedA = typeof a === 'string' ? parseVersion(a) : a;
  const parsedB = typeof b === 'string' ? parseVersion(b) : b;
  if (!parsedA || !parsedB) return null;

  for (let i = 0; i < 4; i++) {
    if (parsedA.parts[i] !== parsedB.parts[i]) {
      return parsedA.parts[i] > parsedB.parts[i] ? 1 : -1;
    }
  }

  // Per SemVer precedence, a prerelease precedes its matching final release (1.2.0-rc1 < 1.2.0).
  if (parsedA.prerelease !== parsedB.prerelease) {
    return parsedA.prerelease ? -1 : 1;
  }

  return 0;
}

function toTimestampMs(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function buildReleaseWindow(release, repoSlug, nowMs) {
  const tag = String(release.tagName || release.tag_name).trim();
  const publishedMs = toTimestampMs(release.publishedAt || release.published_at);
  const ageDays = publishedMs === null
    ? null
    : Math.max(0, Math.round(((nowMs - publishedMs) / DAY_MS) * 10) / 10);

  const fallbackUrl = repoSlug
    ? `https://github.com/${repoSlug}/releases/tag/${encodeURIComponent(tag)}`
    : null;

  return {
    tag,
    version: stripLeadingV(tag),
    published_at: publishedMs === null ? null : new Date(publishedMs).toISOString(),
    age_days: ageDays,
    url: release.htmlUrl || release.html_url || fallbackUrl
  };
}

/**
 * Evaluate release readiness for one repository under the supply-chain cooldown window.
 *
 * @param {object} params
 * @param {string} [params.repo] - Lowercase `owner/repo` used to synthesize release URLs when absent
 * @param {string|null} [params.currentlyUsedVersion]
 * @param {Array<object>} [params.releases]
 * @param {number} [params.cooldownDays]
 * @param {Date|string|number} [params.now] - Explicit UTC timestamp for deterministic evaluation
 */
function evaluateReleaseStatus({
  repo = null,
  currentlyUsedVersion = null,
  releases = [],
  cooldownDays = DEFAULT_COOLDOWN_DAYS,
  now = new Date()
}) {
  const nowMs = typeof now === 'number' ? now : toTimestampMs(now) ?? Date.now();
  const effectiveCooldownDays =
    Number.isInteger(cooldownDays) && cooldownDays >= 0 ? cooldownDays : DEFAULT_COOLDOWN_DAYS;
  const cooldownMs = effectiveCooldownDays * DAY_MS;

  const stable = (Array.isArray(releases) ? releases : [])
    .filter(isStableRelease)
    .sort((a, b) => {
      const timeA = toTimestampMs(a.publishedAt || a.published_at) ?? -1;
      const timeB = toTimestampMs(b.publishedAt || b.published_at) ?? -1;
      if (timeB !== timeA) return timeB - timeA;
      const cmp = compareVersions(b.tagName || b.tag_name, a.tagName || a.tag_name);
      return cmp === null ? 0 : cmp;
    });

  const latestRaw = stable[0] || null;
  const safeRaw = stable.find((release) => {
    const publishedMs = toTimestampMs(release.publishedAt || release.published_at);
    if (publishedMs === null) return effectiveCooldownDays === 0;
    return (nowMs - publishedMs) >= cooldownMs;
  }) || null;

  const latest = latestRaw ? buildReleaseWindow(latestRaw, repo, nowMs) : null;
  const safe = safeRaw ? buildReleaseWindow(safeRaw, repo, nowMs) : null;

  const currentTrimmed = typeof currentlyUsedVersion === 'string' && currentlyUsedVersion.trim()
    ? currentlyUsedVersion.trim()
    : null;

  let upgradeStatus = 'unknown';
  let updateAvailable = false;

  if (currentTrimmed && isUnpinnedTag(currentTrimmed)) {
    upgradeStatus = 'latest_tag_risk';
    updateAvailable = false;
  } else if (!latest || !currentTrimmed) {
    upgradeStatus = 'unknown';
    updateAvailable = false;
  } else {
    const parsedCurrent = parseVersion(currentTrimmed);
    const cmpLatest = parsedCurrent ? compareVersions(latest.tag, parsedCurrent) : null;
    const cmpSafe = parsedCurrent && safe ? compareVersions(safe.tag, parsedCurrent) : null;

    if (!parsedCurrent || cmpLatest === null) {
      upgradeStatus = 'unknown';
      updateAvailable = false;
    } else if (cmpSafe !== null && cmpSafe > 0) {
      upgradeStatus = 'upgrade_available';
      updateAvailable = true;
    } else if (cmpLatest > 0) {
      upgradeStatus = 'cooldown';
      updateAvailable = false;
    } else {
      upgradeStatus = 'up_to_date';
      updateAvailable = false;
    }
  }

  return {
    upgrade_status: upgradeStatus,
    update_available: updateAvailable,
    cooldown_days: effectiveCooldownDays,
    latest_version: latest ? latest.version : null,
    safe_version: safe ? safe.version : null,
    latest,
    safe
  };
}

/**
 * Semver-aware update comparison for legacy starred repos (`Repos.updateAvailable`).
 * Prevents false positives between `v1.2.0` and `1.2.0`, while falling back to
 * exact inequality for non-numeric tags.
 */
function hasNormalizedUpdate(currentVersion, latestVersion) {
  if (!currentVersion || !latestVersion) return false;
  const cmp = compareVersions(latestVersion, currentVersion);
  if (cmp !== null) return cmp > 0;
  return String(currentVersion).trim() !== String(latestVersion).trim();
}

module.exports = {
  DAY_MS,
  DEFAULT_COOLDOWN_DAYS,
  getDefaultCooldownDays,
  parseCooldownDaysParam,
  normalizeRepoSlug,
  stripLeadingV,
  isUnpinnedTag,
  isPrereleaseTag,
  isStableRelease,
  parseVersion,
  compareVersions,
  evaluateReleaseStatus,
  hasNormalizedUpdate
};
