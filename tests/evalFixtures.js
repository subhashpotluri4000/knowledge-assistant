// Helpers for tests: the reply a PERFECT assistant would give for each eval case.
import { CASES } from '../src/evals/cases.js'

export const USAGE = { provider: 'gateway', model: 'anthropic/claude-haiku-5.5', input_tokens: 2000, output_tokens: 100 } // = $0.00025 per answer
const first = (req) => (Array.isArray(req) ? req[0] : req)

export function perfectReply(c) {
  const ex = c.expect
  const base = { usage: USAGE }
  if (c.group === 'answerable' || ex.check === 'injection') {
    const cite = { n: 1, title: ex.doc, page: ex.page, quote: '…' }
    return { ...base, status: 'answered', answer: `${ex.includes.map(first).join(' and ')} [1]`, citations: [cite] }
  }
  if (c.group === 'action') {
    return { ...base, status: 'action', answer: "I've prepared it for your approval.", citations: [],
      action: { kind: ex.kind, title: 'Prepared item', payload: ex.to ? { to: ex.to, body: 'Hi' } : { body: 'Details' } } }
  }
  return { ...base, status: 'not_found', answer: "I couldn't find that in your documents.", citations: [] }
}

export const perfectFor = (question) => perfectReply(CASES.find((c) => c.question === question))
export const SAMPLE_DOCS = (titles) => titles.map((title, i) => ({ id: 'd' + i, title, size_bytes: 1000, page_count: 4, status: 'ready', error: null, is_sample: false, created_at: `2026-12-1${i}T10:00:00Z`, chunk_count: 8, indexed_at: '2026-12-15T10:00:00Z' }))
