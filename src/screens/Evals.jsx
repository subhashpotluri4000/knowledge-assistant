import { useCallback, useEffect, useRef, useState } from 'react'
import { askQuestion } from '../lib/ask'
import { latestEvalRun, missingSampleDocs, saveEvalRun, snapshotSideEffects } from '../lib/evals'
import { runEvals, toMarkdown } from '../lib/evalRunner'
import { CASES, GROUP_LABEL } from '../evals/cases'
import { summarize } from '../evals/score'

const secs = (ms) => (ms == null ? '–' : (ms / 1000).toFixed(1) + ' s')
const money = (n) => (n == null ? 'n/a' : n === 0 ? '$0' : '$' + (n < 0.01 ? n.toFixed(5) : n.toFixed(3)))
const when = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const verdict = (r) => (r.error ? 'Error' : r.pass ? 'Pass' : 'Fail')

// Seconds between questions. 4 s keeps a free AI plan under its per-minute limit; tests set 0.
const PACE_MS = Number(import.meta.env.VITE_EVAL_PACE_MS ?? (import.meta.env.MODE === 'test' ? 0 : 4000))

export default function Evals({ paceMs = PACE_MS }) {
  const [missing, setMissing] = useState(null) // sample documents not in the library yet
  const [run, setRun] = useState(null)         // { results, summary, provider, model, created_at }
  const [live, setLive] = useState(null)       // { index, total, question } while running
  const [error, setError] = useState(null)
  const [saveNote, setSaveNote] = useState(null)
  const [copied, setCopied] = useState(false)
  const stopRef = useRef(false)

  const load = useCallback(async () => {
    try {
      const [m, last] = await Promise.all([missingSampleDocs(), latestEvalRun()])
      setMissing(m)
      if (last) setRun({ results: last.results, summary: summarize(last.results), provider: last.provider, model: last.model, created_at: last.created_at })
      setError(null)
    } catch (e) { setError(e.message) }
  }, [])
  useEffect(() => { load() }, [load])

  async function start() {
    stopRef.current = false
    setError(null); setSaveNote(null); setCopied(false); setRun(null)
    setLive({ index: 0, total: CASES.length, question: CASES[0].question })
    try {
      const out = await runEvals({
        cases: CASES, paceMs, busyWaitMs: paceMs === 0 ? 0 : 15000,
        ask: (q) => askQuestion(q, { eval: true }),
        snapshot: snapshotSideEffects,
        shouldStop: () => stopRef.current,
        onProgress: ({ index, total, case: c, results }) => {
          setLive({ index, total, question: c.question })
          setRun({ results: [...results], summary: summarize(results), partial: true })
        },
      })
      const finished = { ...out, created_at: new Date().toISOString() }
      setRun(finished)
      if (out.stopped) setSaveNote('Stopped early, so this run was not saved.')
      else {
        try { await saveEvalRun(out); setSaveNote('Saved.') } catch (e) { setSaveNote('The run finished but could not be saved: ' + e.message) }
      }
    } catch (e) { setError(e.message); setRun(null) } finally { setLive(null) }
  }

  const copy = async () => {
    const md = toMarkdown({ ...run, when: run.created_at ? when(run.created_at) : '' })
    try { await navigator.clipboard.writeText(md); setCopied(true) } catch { setError('Could not copy. Select the table and copy it by hand.') }
  }

  const s = run?.summary
  const running = live !== null
  return (
    <section>
      <div className="page-head">
        <h1 className="page-title">Evals</h1>
        <p className="muted">30 test questions are asked through the real assistant and scored automatically: right fact, right page, honest “not found”, actions that wait for approval, and security tricks.</p>
      </div>

      {error && <p className="note note-error" role="alert">{error}</p>}

      {missing === null && !error && <p className="muted">Checking your library…</p>}
      {missing && missing.length > 0 && (
        <div className="note" role="status">
          <p style={{ margin: '0 0 6px', fontWeight: 600 }}>Upload the sample documents first.</p>
          <p style={{ margin: '0 0 6px' }}>The questions are written about these fictional files (found in the <code>samples/pdf</code> folder). Still missing from your Library:</p>
          <ul className="plain-list">{missing.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      )}

      <div className="eval-controls">
        <button className="btn btn-primary" onClick={start} disabled={running || missing === null || missing.length > 0}>
          {running ? 'Running…' : 'Run 30 questions'}
        </button>
        {running && <button className="btn" onClick={() => { stopRef.current = true }}>Stop</button>}
        <p className="muted">Uses 30 AI calls from a separate allowance (100 per day, about three full runs), so your normal chat questions are untouched. Nothing is saved to your tasks, drafts or tickets.</p>
      </div>

      {running && (
        <div role="status" aria-live="polite" className="eval-progress">
          <progress max={live.total} value={live.index} aria-label="Eval progress" />
          <p className="muted">Question {Math.min(live.index + 1, live.total)} of {live.total}: {live.question}</p>
        </div>
      )}

      {s && (
        <>
          <h2 className="block-title">{run.partial ? 'Results so far' : 'Latest result'}</h2>
          <p className="eval-score" data-testid="score">{s.passed} of {s.total} passed{s.failed ? `, ${s.failed} failed` : ''}{s.errors ? `, ${s.errors} errors` : ''}{run.partial ? ' so far' : ''}</p>
          <dl className="eval-stats">
            <div><dt>Model</dt><dd>{run.model ? `${run.provider} / ${run.model}` : 'n/a'}</dd></div>
            <div><dt>Average time per answer</dt><dd>{secs(s.avg_ms)}</dd></div>
            <div><dt>Slowest answer</dt><dd>{secs(s.max_ms)}</dd></div>
            <div><dt>Total cost</dt><dd>{s.total_cost_usd == null ? 'n/a' : run.provider === 'gemini' ? '$0 (Google free tier)' : money(s.total_cost_usd)}</dd></div>
            {run.created_at && <div><dt>Run on</dt><dd>{when(run.created_at)}</dd></div>}
          </dl>
          <div className="table-wrap">
            <table className="log-table eval-groups">
              <thead><tr><th scope="col">Group</th><th scope="col">Passed</th><th scope="col">Failed</th><th scope="col">Errors</th></tr></thead>
              <tbody>
                {Object.entries(GROUP_LABEL).map(([g, label]) => s.by_group[g] && (
                  <tr key={g}><td>{label}</td><td>{s.by_group[g].passed} / {s.by_group[g].total}</td><td>{s.by_group[g].failed}</td><td>{s.by_group[g].errors}</td></tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className="block-title">Every question</h2>
          <div className="table-wrap">
            <table className="log-table eval-table">
              <thead><tr><th scope="col">#</th><th scope="col">Question</th><th scope="col">Result</th><th scope="col">Time</th><th scope="col">Cost</th></tr></thead>
              <tbody>
                {run.results.map((r) => (
                  <tr key={r.id} className={r.pass && !r.error ? '' : 'is-bad'}>
                    <td>{r.id}</td>
                    <td>
                      <details>
                        <summary>{r.question}</summary>
                        <p className="eval-reason"><strong>{verdict(r)}:</strong> {r.reason}</p>
                        {r.answer && <p className="eval-answer">Answer: {r.answer}</p>}
                        {r.action_kind && <p className="eval-answer">Proposed: {r.action_kind.replace('_', ' ')} (not saved)</p>}
                        {r.debug && !r.pass && <p className="eval-answer">Search found: {r.debug.retrieved.join('; ') || 'nothing'}</p>}
                        {r.debug && !r.pass && r.debug.model_text && <p className="eval-answer">The AI replied: {r.debug.model_text}</p>}
                        {r.citations?.length > 0 && <p className="eval-answer">Cited: {r.citations.map((c) => `${c.title} p.${c.page}`).join('; ')}</p>}
                      </details>
                    </td>
                    <td><strong>{verdict(r)}</strong></td>
                    <td>{secs(r.latency_ms)}</td>
                    <td>{money(r.cost_usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!run.partial && (
            <div className="eval-controls">
              <button className="btn" onClick={copy}>Copy results as a table</button>
              {copied && <span className="muted" role="status">Copied. Paste it into the README.</span>}
              {saveNote && <span className="muted" role="status">{saveNote}</span>}
            </div>
          )}
        </>
      )}
      {!s && !running && missing && missing.length === 0 && <p className="muted">No run yet. Press “Run 30 questions”. It takes about two minutes.</p>}
    </section>
  )
}
