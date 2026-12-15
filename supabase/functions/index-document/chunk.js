// Cuts one page of text into overlapping passages ("chunks").
// Plain JavaScript so it runs in the Supabase server (Deno) and in the tests (Node).
// Passages never cross a page boundary, so every passage has exactly one page number.

export const CHUNK_SIZE = 700 // characters per passage (about 120 words)
export const CHUNK_OVERLAP = 120 // characters repeated from the end of the previous passage

function sentences(text) {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  // Split after . ! ? when followed by a space and a capital/number/quote, and keep the punctuation.
  return clean.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
}

function splitLong(sentence, size) {
  const words = sentence.split(' ')
  const out = []
  let cur = ''
  for (const w of words) {
    if (w.length > size) {
      if (cur) { out.push(cur); cur = '' }
      for (let i = 0; i < w.length; i += size) out.push(w.slice(i, i + size))
      continue
    }
    if (cur && cur.length + 1 + w.length > size) { out.push(cur); cur = w } else cur = cur ? cur + ' ' + w : w
  }
  if (cur) out.push(cur)
  return out
}

export function chunkPage(text, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP) {
  const parts = sentences(text || '').flatMap((s) => (s.length > size ? splitLong(s, size) : [s]))
  const chunks = []
  let cur = []
  let len = 0
  for (const s of parts) {
    const add = (len ? 1 : 0) + s.length
    if (len && len + add > size) {
      chunks.push(cur.join(' '))
      // carry the last sentences (up to `overlap` characters) into the next passage
      const carry = []
      let carryLen = 0
      for (let i = cur.length - 1; i >= 0; i--) {
        const l = cur[i].length + (carry.length ? 1 : 0)
        if (carryLen + l > overlap) break
        carry.unshift(cur[i])
        carryLen += l
      }
      cur = carry
      len = carryLen
      if (len && len + 1 + s.length > size) { cur = []; len = 0 }
    }
    cur.push(s)
    len += (len ? 1 : 0) + s.length
  }
  if (cur.length) chunks.push(cur.join(' '))
  return chunks
}

// The text that gets turned into a meaning vector: the document title helps the
// model know what the passage is about ("leave" in an HR handbook).
export function embedText(title, chunk) {
  return `${title}\n${chunk}`
}
