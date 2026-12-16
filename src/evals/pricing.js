// Cost per answer, from the token counts the server saved. Prices are US dollars per 1 million
// tokens, from Vercel AI Gateway's public model list (checked 16 Dec 2026). Update them if prices change.
const GATEWAY = {
  'anthropic/claude-haiku-5.5': { in: 0.1, out: 0.5 },
  'anthropic/claude-haiku-4.5': { in: 1, out: 5 },
}

// Returns dollars, or null if the model's price is not known (never guessed).
export function costUsd({ provider, model, input_tokens, output_tokens }) {
  if (!Number.isFinite(input_tokens) || !Number.isFinite(output_tokens)) return null
  if (provider === 'gemini') return 0 // Google AI Studio free tier (development only)
  const p = provider === 'gateway' ? GATEWAY[model] : null
  if (!p) return null
  return (input_tokens * p.in + output_tokens * p.out) / 1e6
}

export const isFreeTier = (provider) => provider === 'gemini'
