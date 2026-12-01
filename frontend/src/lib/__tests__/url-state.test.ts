import { describe, expect, it } from 'vitest'
import { parseUrlState, serializeUrlState, type WorkbenchUrlState } from '@/lib/url-state'

describe('URL query state serialization', () => {
  it('round-trips non-default workspace, filters, sort, view, and detail pane state', () => {
    const state: WorkbenchUrlState = {
      tab: 'tracking',
      q: 'traefik',
      quick: ['ready', 'cooldown'],
      tags: ['infra', 'proxy'],
      expr: ['(go OR rust) NOT old'],
      sort: 'status-asc',
      view: 'compact',
      repo: 'tracked:4',
      panel: 'notes',
    }
    const qs = serializeUrlState(state)
    expect(parseUrlState(qs)).toEqual(state)
  })

  it('produces an empty query string for defaults and strips invalid enum values', () => {
    const parsed = parseUrlState('?tab=bogus&quick=ready,bad&sort=nope&panel=weird')
    expect(parsed.tab).toBe('stars')
    expect(parsed.quick).toEqual(['ready'])
    expect(parsed.sort).toBe('starredAt-desc')
    expect(parsed.panel).toBe('readme')
  })

  it('defaults panel to releases on tracking tab and preserves non-default panel in compact split view', () => {
    const tracking = parseUrlState('?tab=tracking')
    expect(tracking.panel).toBe('releases')

    const compactReleases: WorkbenchUrlState = {
      tab: 'stars',
      q: '',
      quick: [],
      tags: [],
      expr: [],
      sort: 'starredAt-desc',
      view: 'compact',
      repo: null,
      panel: 'releases',
    }
    const qs = serializeUrlState(compactReleases)
    expect(qs).toBe('?view=compact&panel=releases')
    expect(parseUrlState(qs)).toEqual(compactReleases)
  })
})
