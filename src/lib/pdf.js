// Reads a PDF in the browser, one page at a time, so every passage keeps its page number.
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

import { pageText, removeRepeatedLines } from './pdfText.js'
export { pageText, removeRepeatedLines }

export const MAX_BYTES = 10 * 1024 * 1024
export const MAX_PAGES = 100

export async function extractPages(file, onProgress) {
  const data = new Uint8Array(await file.arrayBuffer())
  const task = pdfjs.getDocument({ data, isEvalSupported: false })
  const doc = await task.promise
  try {
    if (doc.numPages > MAX_PAGES) {
      throw new Error(`This PDF has ${doc.numPages} pages. The limit is ${MAX_PAGES}.`)
    }
    const pages = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const tc = await page.getTextContent()
      pages.push({ page_number: n, content: pageText(tc.items) })
      page.cleanup()
      onProgress?.(n, doc.numPages)
    }
    return removeRepeatedLines(pages)
  } finally {
    await task.destroy() // frees memory (the document object itself has no destroy in pdf.js v6)
  }
}
