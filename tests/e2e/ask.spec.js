import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fakeSupabase, signIn } from './fakeSupabase.js'

const results = [
  { chunk_id: 1, document_id: 'd1', title: 'Lumora Employee Handbook', page_number: 3, chunk_index: 0,
    content: 'Leave policy Annual leave. Every permanent employee receives 24 days of paid annual leave per calendar year.',
    keyword_rank: 1, semantic_rank: 1, similarity: 0.86, score: 0.026 },
  { chunk_id: 2, document_id: 'd1', title: 'Lumora Employee Handbook', page_number: 2, chunk_index: 0,
    content: 'Hybrid work. Office-based teams may work remotely up to 2 days per week.',
    keyword_rank: null, semantic_rank: 2, similarity: 0.52, score: 0.019 },
]

test('search preview shows passages with document and page, on phone and laptop', async ({ page }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  const db = await fakeSupabase(page, { searchResults: results })
  await signIn(page)
  await page.getByRole('button', { name: 'Ask' }).click()
  await page.getByLabel('Search your documents').fill('How many days of annual leave?')
  await page.getByRole('button', { name: 'Search' }).click()

  await expect(page.getByText(/2 passages for/)).toBeVisible()
  const first = page.getByRole('listitem').first()
  await expect(first).toContainText('Lumora Employee Handbook · page 3')
  await expect(first).toContainText('Meaning match 86%')
  expect(db.searches).toEqual([{ query: 'How many days of annual leave?', k: 8 }])

  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.addScriptTag({ content: readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8') })
  const violations = await page.evaluate(async () => (await window.axe.run(document)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`))
  expect(violations).toEqual([])
  await page.screenshot({ path: `test-results/ask-${info.project.name}.png`, fullPage: true })
  expect(errors).toEqual([])
})
