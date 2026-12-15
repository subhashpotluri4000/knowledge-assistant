// Pure text helpers for PDF pages (no pdf.js import, so they run anywhere).

// Turns pdf.js text pieces into clean page text (kept separate so it can be tested).
export function pageText(items) {
  let text = ''
  for (const item of items) {
    if (!('str' in item)) continue
    text += item.str
    text += item.hasEOL ? '\n' : ' '
  }
  return text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000)
}

// Removes headers/footers: lines that repeat on most pages (numbers ignored, so
// "Page 3" and "Page 4" count as the same line), plus bare page numbers.
// They add no meaning and would otherwise be glued onto every search passage.
const norm = (line) => line.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()
const PAGE_NO = /^(page\s*)?#+(\s*(of|\/)\s*#+)?$/
export function removeRepeatedLines(pages) {
  const counts = new Map()
  if (pages.length >= 3) {
    for (const p of pages) {
      for (const key of new Set(p.content.split('\n').map(norm))) counts.set(key, (counts.get(key) || 0) + 1)
    }
  }
  const limit = Math.max(3, Math.ceil(pages.length * 0.6))
  return pages.map((p) => ({
    ...p,
    content: p.content.split('\n')
      .filter((line) => {
        const key = norm(line)
        if (!key || PAGE_NO.test(key)) return false
        return !(key.length >= 4 && (counts.get(key) || 0) >= limit)
      })
      .join('\n').trim(),
  }))
}
