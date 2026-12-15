import { supabase } from './supabase'

const RETRYABLE = new Set([502, 503, 504, 546]) // 546 = server function ran out of its 2 s compute allowance
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const DELAY = import.meta.env.MODE === 'test' ? 1 : 800 // no waiting in automated tests

// Calls a Supabase server function. Retries briefly when the server is busy or
// starting up, and turns errors into plain messages.
export async function callFunction(name, body, { retries = 4, baseDelay = DELAY } = {}) {
  let lastMessage = 'Something went wrong.'
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) await sleep(baseDelay * 2 ** (attempt - 1))
    const { data, error } = await supabase.functions.invoke(name, { body })
    if (!error) return data
    const status = error.context?.status
    try {
      const j = await error.context?.json?.()
      if (j?.error) lastMessage = j.error
      else lastMessage = error.message
    } catch { lastMessage = error.message }
    const retry = status === undefined || RETRYABLE.has(status) || (status === 500 && attempt === 0)
    if (!retry) break
  }
  throw new Error(lastMessage)
}
