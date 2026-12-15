import { callFunction } from './functions'
import { supabase } from './supabase'

// Sends a question to the "ask" server function. It finds passages in the signed-in
// user's own documents and writes an answer with citations (or says it was not found).
export async function askQuestion(question) {
  const q = question.trim()
  if (q.length < 2) throw new Error('Type a question first.')
  return callFunction('ask', { question: q.slice(0, 500) }, { retries: 1 })
}

// The signed-in user's earlier questions, oldest first (row-level security keeps it to their own).
export async function listAnswers(limit = 30) {
  const { data, error } = await supabase
    .from('answers')
    .select('id, question, answer, status, citations, created_at, actions(id, kind, title, payload, status)')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  // Each answer can have one proposed action attached.
  return data.reverse().map(({ actions, ...a }) => ({ ...a, action: actions?.[0] ?? null }))
}
