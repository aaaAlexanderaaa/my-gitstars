import { describe, expect, it } from 'vitest'
import {
  evaluateFilterNode,
  parseFilterExpression,
  validateFilterExpression,
} from '@/lib/filter-expression'

describe('boolean tag filter expression parser', () => {
  it('evaluates nested OR, AND, NOT, and quoted/dotted tags', () => {
    const node = parseFilterExpression('(node.js OR react) AND NOT deprecated')!
    expect(evaluateFilterNode(node, new Set(['node.js', 'cli']))).toBe(true)
    expect(evaluateFilterNode(node, new Set(['react', 'deprecated']))).toBe(false)
    expect(evaluateFilterNode(node, new Set(['vue']))).toBe(false)
  })

  it('supports implicit AND, symbolic operators, and hyphenated tags', () => {
    const node = parseFilterExpression('self-hosted !archive-candidate')!
    expect(evaluateFilterNode(node, new Set(['self-hosted', 'docker']))).toBe(true)
    expect(evaluateFilterNode(node, new Set(['self-hosted', 'archive-candidate']))).toBe(false)
  })

  it('rejects malformed expressions cleanly', () => {
    expect(validateFilterExpression('')).toBe('Expression is empty')
    expect(validateFilterExpression('(react OR vue')).toMatch(/closing parenthesis/i)
    expect(validateFilterExpression('"unclosed')).toMatch(/unclosed/i)
    expect(validateFilterExpression('(react OR vue) NOT old')).toBeNull()
  })
})
