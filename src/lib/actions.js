import { supabase } from './supabase'

export const KIND_LABEL = { task: 'Task', email_draft: 'Email draft', support_ticket: 'Support ticket' }

// Approve or reject a proposed action. The database function checks it is yours and still
// waiting, runs it (saves the task / draft / ticket) and writes the log, all in one step.
export async function decideAction(id, approve) {
  const { data, error } = await supabase.rpc('decide_action', { p_action_id: id, p_approve: approve })
  if (error) throw new Error(error.message)
  return data
}

async function rows(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data
}

export const listActions = () =>
  rows(supabase.from('actions').select('id, kind, title, payload, status, created_at, decided_at').order('created_at', { ascending: false }).limit(50))
export const listLog = () =>
  rows(supabase.from('action_log').select('id, action_id, event, detail, created_at').order('created_at', { ascending: false }).limit(100))
export const listTasks = () =>
  rows(supabase.from('tasks').select('id, title, details, status, created_at').order('created_at', { ascending: false }).limit(50))
export const listDrafts = () =>
  rows(supabase.from('email_drafts').select('id, to_address, subject, body, created_at').order('created_at', { ascending: false }).limit(50))
export const listTickets = () =>
  rows(supabase.from('tickets').select('id, summary, details, priority, status, created_at').order('created_at', { ascending: false }).limit(50))
