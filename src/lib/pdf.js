// Reads a PDF in the browser, one page at a time, so every passage keeps its page number.
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export const MAX_BYTES = 10 * 1024 * 1024
export const MAX_PAGES = 100

export async function extractPages(file, onProgress) {
  const data = new Uint8Array(await file.arrayBuffer())
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise
  try {
    if (doc.numPages > MAX_PAGES) {
      throw new Error(`This PDF has ${doc.numPages} pages. The limit is ${MAX_PAGES}.`)
    }
    const pages = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const tc = await page.getTextContent()
      let text = ''
      for (const item of tc.items) {
        if (!('str' in item)) continue
        text += item.str
        text += item.hasEOL ? '\n' : ' '
      }
      text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000)
      pages.push({ page_number: n, content: text })
      page.cleanup()
      onProgress?.(n, doc.numPages)
    }
    return pages
  } finally {
    doc.destroy()
  }
}
