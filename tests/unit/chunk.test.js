// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { chunkPage, embedText, CHUNK_SIZE } from '../../supabase/functions/index-document/chunk.js'
import { pageText, removeRepeatedLines } from '../../src/lib/pdfText.js'

const sentence = (n) => `Sentence number ${n} talks about policy item ${n} in some detail here.`

describe('chunkPage', () => {
  it('returns nothing for an empty page', () => {
    expect(chunkPage('')).toEqual([])
    expect(chunkPage('   \n  ')).toEqual([])
  })

  it('keeps a short page as one passage', () => {
    expect(chunkPage('Annual leave is 24 days. Sick leave is 12 days.')).toEqual(['Annual leave is 24 days. Sick leave is 12 days.'])
  })

  it('never makes a passage longer than the limit and never loses a sentence', () => {
    const text = Array.from({ length: 40 }, (_, i) => sentence(i + 1)).join(' ')
    const chunks = chunkPage(text)
    expect(chunks.length).toBeGreaterThan(1)
    chunks.forEach((c) => expect(c.length).toBeLessThanOrEqual(CHUNK_SIZE))
    for (let i = 1; i <= 40; i++) expect(chunks.some((c) => c.includes(sentence(i)))).toBe(true)
  })

  it('repeats the end of one passage at the start of the next (overlap)', () => {
    const chunks = chunkPage(Array.from({ length: 30 }, (_, i) => sentence(i + 1)).join(' '))
    const lastOfFirst = chunks[0].split('. ').pop()
    expect(chunks[1]).toContain(lastOfFirst.replace(/\.$/, ''))
  })

  it('splits a giant sentence and a giant word safely', () => {
    const long = 'word '.repeat(400) + 'x'.repeat(1500)
    const chunks = chunkPage(long)
    chunks.forEach((c) => expect(c.length).toBeLessThanOrEqual(CHUNK_SIZE))
    expect(chunks.join('').replace(/\s/g, '').length).toBeGreaterThanOrEqual(400 * 4 + 1500)
  })

  it('adds the document title to the text that gets embedded', () => {
    expect(embedText('IT Policy', 'Passwords need 14 characters.')).toBe('IT Policy\nPasswords need 14 characters.')
  })
})

describe('removeRepeatedLines (headers and footers)', () => {
  const page = (n, body) => ({ page_number: n, content: `ACME CONFIDENTIAL Page ${n}\n${body}\n${n}` })
  it('drops a footer that appears on most pages, and bare page numbers', () => {
    const out = removeRepeatedLines([page(1, 'Leave is 24 days.'), page(2, 'Passwords need 14 characters.'), page(3, 'Per diem is Rs 2,000.')])
    expect(out.map((p) => p.content)).toEqual(['Leave is 24 days.', 'Passwords need 14 characters.', 'Per diem is Rs 2,000.'])
  })
  it('keeps everything in short documents (too few pages to be sure)', () => {
    const out = removeRepeatedLines([page(1, 'A'), page(2, 'B')])
    expect(out[0].content).toContain('ACME CONFIDENTIAL')
  })
  it('keeps a line that repeats on only a few pages', () => {
    const pages = [1, 2, 3, 4, 5].map((n) => ({ page_number: n, content: n <= 2 ? 'Important note\nBody ' + n : 'Body ' + n }))
    expect(removeRepeatedLines(pages)[0].content).toContain('Important note')
  })
})

// The sample PDFs, read and cut exactly as the app does: each key fact must sit whole
// inside one passage (otherwise search could only ever find half of it).
async function samplePassages(file) {
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(new URL('../../samples/pdf/' + file, import.meta.url))), verbosity: 0 })
  const doc = await task.promise
  const pages = []
  for (let n = 1; n <= doc.numPages; n++) pages.push({ page_number: n, content: pageText((await (await doc.getPage(n)).getTextContent()).items) })
  await task.destroy()
  return removeRepeatedLines(pages).flatMap((p) => chunkPage(p.content).map((c) => ({ page: p.page_number, c })))
}

describe('sample PDFs after cleaning and cutting', () => {
  it.each([
    ['Northwind_Employee_Handbook.pdf', 3, 'Every permanent employee receives 24 days of paid annual leave per calendar year.'],
    ['Northwind_Employee_Handbook.pdf', 4, 'After confirmation the notice period is 60 days for all roles, and 90 days for Director-level roles and above.'],
    ['Northwind_IT_and_Security_Policy.pdf', 4, 'must be reported to the IT helpdesk within 1 hour of discovery.'],
    ['Northwind_Travel_and_Expense_Policy.pdf', 3, 'The daily allowance (per diem) is Rs 2,000 per day for domestic travel and USD 60 per day for international travel.'],
    ['Northwind_Customer_Support_and_SLA_Guide.pdf', 2, 'Priority: first response within 4 hours.'],
  ])('%s page %i keeps "%s" whole in one passage', async (file, page, fact) => {
    const passages = await samplePassages(file)
    expect(passages.some((p) => p.page === page && p.c.includes(fact))).toBe(true)
  })

  it('removes the repeated "FICTIONAL SAMPLE DOCUMENT … Page N" footer from every passage', async () => {
    const passages = await samplePassages('Northwind_IT_and_Security_Policy.pdf')
    expect(passages.length).toBeGreaterThanOrEqual(5)
    passages.forEach((p) => expect(p.c).not.toMatch(/FICTIONAL SAMPLE DOCUMENT/))
  })
})
