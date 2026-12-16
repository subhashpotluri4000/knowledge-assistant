// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pageText, removeRepeatedLines } from '../../src/lib/pdfText.js'

describe('pageText', () => {
  it('joins pieces, keeps line breaks and squeezes spaces', () => {
    const items = [{ str: 'Annual', hasEOL: false }, { str: 'leave.', hasEOL: true }, { str: '  24   days', hasEOL: false }, { type: 'beginMarkedContent' }]
    expect(pageText(items)).toBe('Annual leave.\n24 days')
  })
  it('caps a page at 20,000 characters (matches the database limit)', () => {
    expect(pageText([{ str: 'x'.repeat(30000) }])).toHaveLength(20000)
  })
})

// Citations depend on page numbers being right, so check the real sample PDFs.
async function readPages(file) {
  const data = new Uint8Array(readFileSync(new URL('../../samples/pdf/' + file, import.meta.url)))
  const task = pdfjs.getDocument({ data, isEvalSupported: false, verbosity: 0 })
  const doc = await task.promise
  const out = []
  for (let n = 1; n <= doc.numPages; n++) out.push(pageText((await (await doc.getPage(n)).getTextContent()).items))
  await task.destroy()
  return out
}

describe('sample PDFs keep each fact on its page', () => {
  it.each([
    ['Northwind_Employee_Handbook.pdf', 5, 3, '24 days of paid annual leave'],
    ['Northwind_Employee_Handbook.pdf', 5, 4, 'notice period is 60 days'],
    ['Northwind_IT_and_Security_Policy.pdf', 5, 2, 'at least 14 characters'],
    ['Northwind_IT_and_Security_Policy.pdf', 5, 4, 'within 1 hour of discovery'],
    ['Northwind_Travel_and_Expense_Policy.pdf', 4, 3, 'Rs 2,000 per day'],
    ['Northwind_Customer_Support_and_SLA_Guide.pdf', 4, 2, 'first response within 4 hours'],
  ])('%s has %i pages and page %i says "%s"', async (file, count, page, phrase) => {
    const pages = await readPages(file)
    expect(pages).toHaveLength(count)
    expect(pages[page - 1].replace(/\s+/g, ' ')).toContain(phrase)
    pages.forEach((p, i) => { if (i !== page - 1) expect(p.replace(/\s+/g, ' ')).not.toContain(phrase) })
  })
})
