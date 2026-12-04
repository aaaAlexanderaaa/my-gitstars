/**
 * MCP Resources and Prompts for `my-gitstars`.
 *
 * Scoped identically to MCP tools: `tracking` callers see only guide and release-tracking
 * resources/prompts; `full` callers also get personal star stats, tags, and star-triage prompts.
 */
const { z } = require('zod');
const TrackingSummaryService = require('../services/trackingSummaryService');
const StarWorkbenchService = require('../services/starWorkbenchService');
const { renderLlmTxt } = require('../lib/llmGuide');
const { resolveScopedUser } = require('./formatters');

function registerResourcesAndPrompts(server, context) {
  const { scope = 'tracking', baseUrl, readOnly = false } = context;

  // --- Resources (tracking + full) ---

  server.registerResource(
    'agent_guide',
    'gitstars://guide',
    {
      title: 'my-gitstars Agent Guide (/llm.txt)',
      description: 'Complete usage guide, auth scopes, tool guidelines, and cooldown policy for my-gitstars.',
      mimeType: 'text/markdown'
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: renderLlmTxt({ baseUrl })
        }
      ]
    })
  );

  server.registerResource(
    'tracking_release_summary',
    'gitstars://tracking/summary',
    {
      title: 'Tracked Releases v1 Summary Envelope',
      description: 'Live read-only v1 JSON release summary across all programmatically tracked repositories.',
      mimeType: 'application/json'
    },
    async (uri) => {
      const envelope = await TrackingSummaryService.buildReleaseSummary();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(envelope, null, 2)
          }
        ]
      };
    }
  );

  // --- Resources (full scope only) ---

  if (scope === 'full') {
    server.registerResource(
      'stars_stats',
      'gitstars://stars/stats',
      {
        title: 'Starred Workspace Statistics',
        description: 'Aggregate counts plus top custom tags and primary languages for your GitHub stars.',
        mimeType: 'application/json'
      },
      async (uri) => {
        const user = await resolveScopedUser(context);
        const stats = await StarWorkbenchService.getStarStats(user.id);
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify(stats, null, 2)
            }
          ]
        };
      }
    );

    server.registerResource(
      'stars_tags',
      'gitstars://stars/tags',
      {
        title: 'Starred Workspace Tags & Counts',
        description: 'Custom tags, GitHub topics, and languages with usage counts across followed stars.',
        mimeType: 'application/json'
      },
      async (uri) => {
        const user = await resolveScopedUser(context);
        const tags = await StarWorkbenchService.listTags(user.id, {
          includeTopicsAndLanguages: true,
          limit: 200
        });
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify(tags, null, 2)
            }
          ]
        };
      }
    );
  }

  // --- Prompts (tracking + full) ---

  server.registerPrompt(
    'review_safe_upgrades',
    {
      title: 'Review Safe Open-Source Upgrades',
      description: 'Audit tracked software for cooldown-matured safe upgrades, waiting releases, and unpinned-tag risks.',
      argsSchema: {
        cooldown_days: z.string().optional().describe('Optional cooldown window in days (default server setting, usually 7).'),
        source: z.string().optional().describe('Optional inventory source filter (e.g. "compose-edge").')
      }
    },
    async ({ cooldown_days, source }) => {
      const cooldownClause = cooldown_days ? ` with cooldown_days=${cooldown_days}` : '';
      const sourceClause = source ? ` Focus on entries whose source matches "${source}".` : '';
      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `Review open-source software upgrades tracked in my-gitstars${cooldownClause}.${sourceClause}`,
                '',
                'Steps:',
                '1. Call `get_release_summary` with `updates_only: true` and `include_cooldown: true` (plus `cooldown_days` if specified). If filtering by source, also call `list_tracked_repos`.',
                '2. Group findings into four clear buckets: Ready to Upgrade (`upgrade_available`), Waiting in Cooldown (`cooldown`), Unpinned Tag Risk (`latest_tag_risk`), and Fetch Errors (`fetch_error`).',
                '3. For every `upgrade_available` item, call `get_tracked_repo_releases` to check breaking changes or security fixes between `currently_used_version` and `safe_version`.',
                '4. Output a concise upgrade brief with exact target versions, changelog highlights, and release URLs.'
              ].join('\n')
            }
          }
        ]
      };
    }
  );

  server.registerPrompt(
    'emergency_cve_check',
    {
      title: 'Emergency CVE / Cooldown Bypass Check',
      description: 'Inspect a specific repository immediately (cooldown_days=0) and read its newest release notes to decide on an urgent upgrade.',
      argsSchema: {
        repo: z.string().describe('GitHub repository slug in "owner/repo" format.')
      }
    },
    async ({ repo }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Perform an urgent release check on \`${repo}\` bypassing the normal supply-chain cooldown window.`,
              '',
              'Steps:',
              `1. Call \`get_tracked_repo_releases\` for \`${repo}\` with \`cooldown_days: 0\` (and \`refresh: true\` if cached data looks stale).`,
              '2. Compare `currently_used_version` against `latest` and `safe`, noting exact release age in days.',
              '3. Summarize security fixes, breaking changes, and migration steps from the release notes between the running version and `latest`.',
              '4. Give a direct recommendation on whether to upgrade early now or wait for the cooldown window.'
            ].join('\n')
          }
        }
      ]
    })
  );

  // --- Prompts (full scope only) ---

  if (scope === 'full') {
    server.registerPrompt(
      'triage_starred_repos',
      {
        title: 'Triage & Organize Starred Repositories',
        description: 'Review starred repositories matching a query or untagged backlog, inspect READMEs, and propose or apply clean tags and notes.',
        argsSchema: {
          query: z.string().optional().describe('Optional topic or keyword to narrow which stars to triage.'),
          limit: z.string().optional().describe('How many repositories to review (default 10).')
        }
      },
      async ({ query, limit }) => {
        const count = limit || '10';
        const filterText = query ? ` matching "${query}"` : ' (prioritizing recently starred or untagged items)';
        const writeInstruction = readOnly
          ? 'This MCP connection is read-only; present proposed tags and 1-sentence notes in a table for manual application.'
          : 'Present proposed tags (matching `^[\\w.-]+$`) and concise notes first, or apply them using `update_star_tags` and `update_star_notes` once confirmed.';

        return {
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: [
                  `Triage up to ${count} starred GitHub repositories${filterText}.`,
                  '',
                  'Steps:',
                  '1. Call `list_star_tags` to reuse existing tag vocabulary instead of inventing duplicate tag names.',
                  '2. Call `search_starred_repos` with compact pagination to find candidate repositories.',
                  '3. For repositories with unclear descriptions, call `get_repo_readme` (with `max_chars: 4000`) to understand what the project actually does.',
                  `4. ${writeInstruction}`
                ].join('\n')
              }
            }
          ]
        };
      }
    );
  }
}

module.exports = { registerResourcesAndPrompts };
