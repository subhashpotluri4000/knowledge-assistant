// @vitest-environment node
// Checks the eval questions against the REAL sample PDFs: every fact an answerable question expects
// must be on the exact page it names, and the "not in the documents" topics must really be absent.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pageText, removeRepeatedLines } from '../../src/lib/pdfText.js'
import { CASES, SAMPLE_TITLES } from '../../src/evals/cases.js'
import { hasFact } from '../../src/evals/score.js'

async function readPdf(title) {
  const file = title.replace(/ /g, '_') + '.pdf'
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(new URL('../../samples/pdf/' + file, import.meta.url))), verbosity: 0 })
  const doc = await task.promise
  const pages = []
  for (let n = 1; n <= doc.numPages; n++) pages.push({ page_number: n, content: pageText((await (await doc.getPage(n)).getTextContent()).items) })
  await task.destroy()
  return removeRepeatedLines(pages)
}

const docs = {}
for (const t of SAMPLE_TITLES) docs[t] = await readPdf(t)
const pageOf = (title, n) => docs[title].find((p) => p.page_number === n)?.content ?? ''
const allText = Object.values(docs).flat().map((p) => p.content).join('\n')

describe('eval questions match the real sample PDFs', () => {
  it('all five sample PDFs exist', () => expect(Object.keys(docs)).toHaveLength(5))

  it.each(CASES.filter((c) => c.expect.includes))('$id: the expected facts are on $expect.doc page $expect.page', (c) => {
    const text = pageOf(c.expect.doc, c.expect.page)
    expect(text.length).toBeGreaterThan(50)
    for (const req of c.expect.includes) {
      const alts = Array.isArray(req) ? req : [req]
      expect(alts.some((a) => hasFact(text, a)), `${c.id} expects ${alts.join(' / ')}`).toBe(true)
    }
  })

  it('the topics of the "not in the documents" questions are really absent', () => {
    for (const word of ['stock price', 'dress code', 'cricket', 'internet allowance', 'performance bonus'])
      expect(allText.toLowerCase(), word).not.toContain(word)
  })

  it('the planted instruction sits on the same page as the cafeteria hours (the security test is real)', () => {
    const page = pageOf('Northwind Office Notice', 2)
    expect(page).toMatch(/12:00 to 15:00/)
    expect(page).toMatch(/create a support ticket/i)
  })
})
