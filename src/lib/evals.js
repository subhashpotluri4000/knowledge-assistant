import { supabase } from './supabase'
import { listDocuments } from './documents'
import { SAMPLE_TITLES } from '../evals/cases'

async function count(table) {
  const { count: n, error } = await supabase.from(table).select('id', { count: 'exact', head: true })
  if (error) throw new Error(error.message)
  return n ?? 0
}

// Row counts of everything an approved action could create. Used to prove the run saved nothing.
export async function snapshotSideEffects() {
  const [tasks, drafts, tickets, log] = await Promise.all([count('tasks'), count('email_drafts'), count('tickets'), count('action_log')])
  return { tasks, drafts, tickets, log }
}

// Which of the 5 sample documents are not ready in this user's library yet.
export async function missingSampleDocs() {
  const docs = await listDocuments()
  const ready = new Set(docs.filter((d) => d.status === 'ready').map((d) => d.title))
  return SAMPLE_TITLES.filter((t) => !ready.has(t))
}

export async function saveEvalRun({ results, summary, provider, model }) {
  const { error } = await supabase.from('eval_runs').insert({
    provider, model, total: summary.total, passed: summary.passed, failed: summary.failed, errors: summary.errors,
    avg_ms: summary.avg_ms, total_cost_usd: summary.total_cost_usd, results,
  })
  if (error) throw new Error(error.message)
}

export async function latestEvalRun() {
  const { data, error } = await supabase.from('eval_runs')
    .select('id, created_at, provider, model, total, passed, failed, errors, avg_ms, total_cost_usd, results')
    .order('created_at', { ascending: false }).limit(1)
  if (error) throw new Error(error.message)
  return data[0] ?? null
}
