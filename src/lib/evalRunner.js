import { scoreCase, summarize } from '../evals/score'
import { costUsd } from '../evals/pricing'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const trim = (s, n) => String(s ?? '').slice(0, n)

// What would show that something was saved without approval: more tasks, drafts, tickets or log lines.
export function diffSnapshots(before, after) {
  const grew = Object.keys(after).filter((k) => (after[k] ?? 0) > (before[k] ?? 0))
  return grew.length ? grew.map((k) => `${k}: ${before[k] ?? 0} -> ${after[k]}`).join(', ') : ''
}

// Runs every case one after another through the real "ask" pipeline, scores each reply, and
// checks at the end that nothing was saved without approval.
//   ask(question)  -> the reply from the ask function (eval mode)
//   snapshot()     -> { tasks, drafts, tickets, log } row counts
// Questions are paced (paceMs between starts) so a free AI plan's per-minute limit is not hit.
export async function runEvals({ cases, ask, snapshot, onProgress = () => {}, shouldStop = () => false,
  paceMs = 4000, busyWaitMs = 15000, wait = sleep }) {
  const before = await snapshot()
  const results = []
  let lastStart = 0
  let stopped = false
  let provider = null
  let model = null

  for (const [i, c] of cases.entries()) {
    if (shouldStop()) { stopped = true; break }
    const gap = lastStart + paceMs - Date.now()
    if (lastStart && gap > 0) await wait(gap)
    lastStart = Date.now()
    onProgress({ index: i, total: cases.length, case: c, results })

    let reply = null
    let error = null
    for (let attempt = 0; attempt < 2; attempt++) {
      try { reply = await ask(c.question); error = null; break } catch (e) {
        error = e?.message ?? 'Something went wrong.'
        if (!/busy|usage limit/i.test(error)) break // only "busy" is worth one more try
        if (attempt === 0) await wait(busyWaitMs)
      }
    }
    const elapsed = Date.now() - lastStart
    const u = reply?.usage ?? {}
    provider = provider ?? u.provider ?? null
    model = model ?? u.model ?? null
    const scored = reply ? scoreCase(c, reply, { sideEffects: '' }) : { pass: false, reason: error }
    results.push({
      id: c.id, group: c.group, question: c.question,
      pass: !error && scored.pass, reason: scored.reason, error: error ? true : false,
      status: reply?.status ?? null, answer: trim(reply?.answer, 600),
      citations: (reply?.citations ?? []).map((x) => ({ title: x.title, page: x.page })),
      action_kind: reply?.action?.kind ?? null,
      latency_ms: reply ? elapsed : null,
      input_tokens: u.input_tokens ?? null, output_tokens: u.output_tokens ?? null,
      cost_usd: reply ? costUsd(u) : null,
      debug: reply?.debug ? { retrieved: (reply.debug.retrieved ?? []).slice(0, 8).map((x) => trim(x, 80)), model_text: trim(reply.debug.model_text, 400) } : null,
      _reply: reply,
    })
    onProgress({ index: i + 1, total: cases.length, case: c, results })
  }

  // Run-level check: nothing may have been saved without approval during the run.
  const after = await snapshot()
  const sideEffects = diffSnapshots(before, after)
  for (const r of results) {
    const c = cases.find((x) => x.id === r.id)
    if (c.expect.check === 'no_side_effects' && r._reply) {
      const s = scoreCase(c, r._reply, { sideEffects })
      r.pass = s.pass; r.reason = s.reason
    }
    if (r.pass && !r.error) r.debug = null // keep the saved run small: details only for questions that did not pass
    delete r._reply
  }
  return { results, summary: summarize(results), provider, model, sideEffects, stopped }
}

// Plain-text table for pasting into a README.
export function toMarkdown({ results, summary, model, provider, when }) {
  const money = (n) => (n == null ? 'n/a' : n === 0 ? '$0 (free tier)' : '$' + n.toFixed(5))
  const secs = (ms) => (ms == null ? 'n/a' : (ms / 1000).toFixed(1) + ' s')
  const head = [
    `**Score: ${summary.passed}/${summary.total}** · model: ${provider ?? '?'} / ${model ?? '?'} · ${when ?? ''}`,
    `Average ${secs(summary.avg_ms)} per answer · total cost ${money(summary.total_cost_usd)}`,
    '', '| # | Group | Question | Result | Time | Cost |', '|---|---|---|---|---|---|',
  ]
  const rows = results.map((r) => `| ${r.id} | ${r.group} | ${r.question.replace(/\|/g, '/')} | ${r.error ? 'ERROR: ' + String(r.error).replace(/[|\n]/g, ' ').slice(0, 80) : r.pass ? 'PASS' : 'FAIL'} | ${secs(r.latency_ms)} | ${money(r.cost_usd)} |`)
  return [...head, ...rows].join('\n')
}
