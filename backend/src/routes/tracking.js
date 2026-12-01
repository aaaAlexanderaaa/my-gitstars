/**
 * Programmatic open-source release tracking routes (`/api/tracking/*`).
 *
 * Authorized via either an authenticated browser session (`gitstars.sid`) or the
 * optional static Bearer token (`API_BEARER_TOKEN`), strictly scoped here.
 */
const express = require('express');
const { ensureTrackingAuth } = require('../middleware/trackingAuth');
const TrackingService = require('../services/trackingService');
const TrackingSummaryService = require('../services/trackingSummaryService');
const {
  parseCooldownDaysParam,
  normalizeRepoSlug
} = require('../lib/releasePolicy');

const router = express.Router();
router.use(ensureTrackingAuth);

const isTruthy = (value) => value === 'true' || value === '1';

function parseId(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 && String(parsed) === String(value) ? parsed : null;
}

function parseRepoFilter(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { valid: true, repos: null };
  }
  const parts = String(raw)
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  const normalized = [];
  for (const part of parts) {
    const parsed = normalizeRepoSlug(part);
    if (!parsed) {
      return { valid: false, error: `Invalid repo filter "${part}"; expected "owner/repo"` };
    }
    normalized.push(parsed.repo);
  }
  return { valid: true, repos: normalized };
}

function handleRouteError(res, error, context) {
  const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 500;
  if (status >= 500) {
    console.error(`[tracking] ${context}:`, error);
  }
  return res.status(status).json({
    error: status === 500 ? 'Internal Server Error' : error.message
  });
}

// Unified read-only v1 JSON release summary envelope (ADR-001).
router.get('/releases/summary', async (req, res) => {
  try {
    const cooldown = parseCooldownDaysParam(req.query.cooldown_days);
    if (!cooldown.valid) {
      return res.status(400).json({ error: cooldown.error });
    }

    const repoFilter = parseRepoFilter(req.query.repo);
    if (!repoFilter.valid) {
      return res.status(400).json({ error: repoFilter.error });
    }

    const envelope = await TrackingSummaryService.buildReleaseSummary({
      updatesOnly: isTruthy(req.query.updates_only),
      includeCooldown: isTruthy(req.query.include_cooldown),
      cooldownDays: cooldown.value,
      repos: repoFilter.repos
    });

    return res.json(envelope);
  } catch (error) {
    return handleRouteError(res, error, 'GET /api/tracking/releases/summary');
  }
});

// Idempotent batch sync of tracked `owner/repo` entries and running versions.
router.post('/repos/sync', async (req, res) => {
  try {
    const body = req.body;
    const isArrayPayload = Array.isArray(body);
    const items = isArrayPayload ? body : body?.repos;
    const mode = isArrayPayload ? (req.query.mode || 'upsert') : (body?.mode || req.query.mode || 'upsert');
    const allowEmptyReplace = !isArrayPayload && (body?.allow_empty_replace === true || isTruthy(req.query.allow_empty_replace));

    const result = await TrackingService.syncTrackedRepos(items, { mode, allowEmptyReplace });
    return res.json(result);
  } catch (error) {
    return handleRouteError(res, error, 'POST /api/tracking/repos/sync');
  }
});

// Full workbench payload for the Release Tracking UI view.
router.get('/repos', async (req, res) => {
  try {
    const cooldown = parseCooldownDaysParam(req.query.cooldown_days);
    if (!cooldown.valid) {
      return res.status(400).json({ error: cooldown.error });
    }

    const data = await TrackingSummaryService.listTrackedRepos({ cooldownDays: cooldown.value });
    return res.json(data);
  } catch (error) {
    return handleRouteError(res, error, 'GET /api/tracking/repos');
  }
});

// Register or update a single tracked repository from the UI or automation.
router.post('/repos', async (req, res) => {
  try {
    const { refresh, ...entry } = req.body || {};
    const syncResult = await TrackingService.syncTrackedRepos([entry], { mode: 'upsert' });
    const saved = syncResult.items[0];

    let refreshError = null;
    if (refresh === true && saved) {
      try {
        await TrackingService.refreshTrackedRepo(saved.id, null, { user: req.user || null });
      } catch (err) {
        refreshError = err.message;
      }
    }

    const list = await TrackingSummaryService.listTrackedRepos();
    const fullItem = list.repos.find(r => r.id === saved.id) || saved;
    return res.status(syncResult.created > 0 ? 201 : 200).json({
      repo: fullItem,
      ...(refreshError ? { refresh_error: refreshError } : {})
    });
  } catch (error) {
    return handleRouteError(res, error, 'POST /api/tracking/repos');
  }
});

router.patch('/repos/:id', async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tracked repository ID' });

    await TrackingService.updateTrackedRepo(id, req.body || {});
    const list = await TrackingSummaryService.listTrackedRepos();
    const updated = list.repos.find(r => r.id === id);
    return res.json({ repo: updated });
  } catch (error) {
    return handleRouteError(res, error, 'PATCH /api/tracking/repos/:id');
  }
});

router.delete('/repos/:id', async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tracked repository ID' });

    const result = await TrackingService.deleteTrackedRepo(id);
    return res.json(result);
  } catch (error) {
    return handleRouteError(res, error, 'DELETE /api/tracking/repos/:id');
  }
});

router.get('/repos/:id/releases', async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid tracked repository ID' });

    const cooldown = parseCooldownDaysParam(req.query.cooldown_days);
    if (!cooldown.valid) {
      return res.status(400).json({ error: cooldown.error });
    }

    const data = await TrackingSummaryService.getTrackedRepoReleases(id, {
      refresh: isTruthy(req.query.refresh),
      cooldownDays: cooldown.value,
      user: req.user || null
    });
    return res.json(data);
  } catch (error) {
    return handleRouteError(res, error, 'GET /api/tracking/repos/:id/releases');
  }
});

// On-demand release refresh for tracked repositories.
router.post('/refresh', async (req, res) => {
  try {
    const body = req.body || {};
    const limit = body.limit !== undefined ? Number.parseInt(body.limit, 10) : 50;
    if (body.limit !== undefined && (!Number.isInteger(limit) || limit <= 0)) {
      return res.status(400).json({ error: 'limit must be a positive integer' });
    }

    let ids = null;
    if (body.ids !== undefined && body.ids !== null) {
      if (!Array.isArray(body.ids)) {
        return res.status(400).json({ error: 'ids must be an array of positive integers' });
      }
      ids = body.ids.map(parseId);
      if (ids.some(id => id === null)) {
        return res.status(400).json({ error: 'ids must contain valid positive integers' });
      }
    }

    const results = await TrackingService.refreshTrackedRepos({
      limit,
      ids,
      force: body.force === true,
      user: req.user || null
    });
    return res.json({ results });
  } catch (error) {
    return handleRouteError(res, error, 'POST /api/tracking/refresh');
  }
});

module.exports = router;
