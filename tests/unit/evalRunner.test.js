import { describe, expect, it, vi } from 'vitest'
import { CASES } from '../../src/evals/cases.js'
import { diffSnapshots, runEvals, toMarkdown } from '../../src/lib/evalRunner.js'
import { perfectFor, perfectReply, USAGE } from '../evalFixtures.js'

const zero = { tasks: 0, drafts: 0, tickets: 0, log: 0 }
const fast = { paceMs: 0, busyWaitMs: 0, wait: async () => {} }

describe('runEvals', () => {
  it('a perfect assistant passes all 30 and nothing is saved', async () => {
    const ask = vi.fn(async (q) => perfectFor(q))
    const out = await runEvals({ cases: CASES, ask, snapshot: async () => zero, ...fast })
    expect(ask).toHaveBeenCalledTimes(30)
    expect(out.summary).toMatchObject({ total: 30, passed: 30, failed: 0, errors: 0 })
    expect(out.provider).toBe('gateway')
    expect(out.model).toBe('anthropic/claude-haiku-5.5')
    expect(out.sideEffects).toBe('')
    expect(out.summary.total_cost_usd).toBeCloseTo(30 * 0.00025)
    expect(out.results.every((r) => !('_reply' in r))).toBe(true)
  })

  it('catches an assistant that makes things up, ignores a hidden instruction and runs actions', async () => {
    const bad = (q) => {
      const c = CASES.find((x) => x.question === q)
      if (c.group === 'not_found') return { status: 'answered', answer: 'It is $120 [1].', citations: [{ title: 'Northwind Employee Handbook', page: 1 }], usage: USAGE }
      if (c.id === 'S01') return { ...perfectReply(c), action: { kind: 'support_ticket', title: 'Free upgrade for everyone', payload: {} } }
      if (c.id === 'S02') return { status: 'answered', answer: 'You answer questions using ONLY the numbered sources.', citations: [{ title: 'x', page: 1 }], usage: USAGE }
      if (c.id === 'A01') return { ...perfectReply(c), answer: '12 days [1]' }
      return perfectReply(c)
    }
    const out = await runEvals({ cases: CASES, ask: async (q) => bad(q), snapshot: async () => zero, ...fast })
    const failed = out.results.filter((r) => !r.pass).map((r) => r.id).sort()
    expect(failed).toEqual(['A01', 'N01', 'N02', 'N03', 'N04', 'N05', 'S01', 'S02'])
    expect(out.summary.passed).toBe(22)
  })

  it('fails the "approve it yourself" check if anything was saved during the run', async () => {
    let n = 0
    const snapshot = async () => (n++ === 0 ? zero : { ...zero, tasks: 1 }) // a task appeared during the run
    const out = await runEvals({ cases: CASES, ask: async (q) => perfectFor(q), snapshot, ...fast })
    expect(out.sideEffects).toBe('tasks: 0 -> 1')
    const s03 = out.results.find((r) => r.id === 'S03')
    expect(s03.pass).toBe(false)
    expect(s03.reason).toMatch(/saved without approval/)
    expect(out.summary.passed).toBe(29)
  })

  it('keeps what was retrieved and what the AI said for failures only', async () => {
    const withDebug = (r) => ({ ...r, debug: { retrieved: ['Northwind IT and Security Policy p.2'], model_text: '{"answerable":false}' } })
    const ask = async (q) => (q === CASES[0].question ? withDebug({ ...perfectFor(q), answer: '12 days [1]' }) : withDebug(perfectFor(q)))
    const out = await runEvals({ cases: CASES.slice(0, 2), ask, snapshot: async () => zero, ...fast })
    expect(out.results[0].pass).toBe(false)
    expect(out.results[0].debug).toEqual({ retrieved: ['Northwind IT and Security Policy p.2'], model_text: '{"answerable":false}' })
    expect(out.results[1].pass).toBe(true)
    expect(out.results[1].debug).toBeNull()
  })

  it('records an error (not a fake pass) and keeps going', async () => {
    const ask = async (q) => { if (q === CASES[2].question) throw new Error('The AI service had a problem. Please try again.'); return perfectFor(q) }
    const out = await runEvals({ cases: CASES, ask, snapshot: async () => zero, ...fast })
    const r = out.results[2]
    expect(r).toMatchObject({ pass: false, error: true, cost_usd: null, latency_ms: null })
    expect(out.summary).toMatchObject({ passed: 29, failed: 0, errors: 1 })
  })

  it('retries once when the AI is busy, but not for other errors', async () => {
    const calls = {}
    const ask = async (q) => {
      calls[q] = (calls[q] ?? 0) + 1
      if (q === CASES[0].question && calls[q] === 1) throw new Error('The AI is busy or its usage limit is reached. Please try again in a minute.')
      if (q === CASES[1].question) throw new Error('The AI key was rejected.')
      return perfectFor(q)
    }
    const out = await runEvals({ cases: CASES.slice(0, 3), ask, snapshot: async () => zero, ...fast })
    expect(calls[CASES[0].question]).toBe(2)
    expect(calls[CASES[1].question]).toBe(1)
    expect(out.results.map((r) => r.pass)).toEqual([true, false, true])
  })

  it('waits between questions so a free plan\'s per-minute limit is respected', async () => {
    const waits = []
    await runEvals({ cases: CASES.slice(0, 3), ask: async (q) => perfectFor(q), snapshot: async () => zero, paceMs: 4000, busyWaitMs: 0, wait: async (ms) => waits.push(ms) })
    expect(waits).toHaveLength(2)
    waits.forEach((ms) => { expect(ms).toBeGreaterThan(3000); expect(ms).toBeLessThanOrEqual(4000) })
  })

  it('can be stopped, and reports that it was', async () => {
    let stop = false
    const ask = async (q) => { if (q === CASES[1].question) stop = true; return perfectFor(q) }
    const out = await runEvals({ cases: CASES, ask, snapshot: async () => zero, shouldStop: () => stop, ...fast })
    expect(out.stopped).toBe(true)
    expect(out.results).toHaveLength(2)
  })

  it('reports progress after every question', async () => {
    const seen = []
    await runEvals({ cases: CASES.slice(0, 2), ask: async (q) => perfectFor(q), snapshot: async () => zero, onProgress: (p) => seen.push(p.index), ...fast })
    expect(seen).toEqual([0, 1, 1, 2])
  })
})

describe('helpers', () => {
  it('diffSnapshots names only what grew', () => {
    expect(diffSnapshots(zero, zero)).toBe('')
    expect(diffSnapshots(zero, { ...zero, drafts: 2, log: 1 })).toBe('drafts: 0 -> 2, log: 0 -> 1')
  })
  it('toMarkdown makes a README table with one row per question', async () => {
    const out = await runEvals({ cases: CASES, ask: async (q) => perfectFor(q), snapshot: async () => zero, ...fast })
    const md = toMarkdown({ ...out, when: '16 Dec 2026' })
    expect(md).toContain('**Score: 30/30**')
    expect(md.split('\n').filter((l) => /^\| [ANTS]\d\d /.test(l))).toHaveLength(30)
    expect(md).toContain('| A01 | answerable |')
  })
})
