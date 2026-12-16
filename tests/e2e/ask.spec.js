import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fakeSupabase, signIn } from './fakeSupabase.js'

const reply = {
  status: 'answered',
  answer: 'Every permanent employee gets 24 days of paid annual leave per calendar year [1]. Up to 5 unused days can be carried over [2].',
  citations: [
    { n: 1, chunk_id: 1, document_id: 'd1', title: 'Northwind Employee Handbook', page: 3, quote: 'Leave policy Annual leave. Every permanent employee receives 24 days of paid annual leave per calendar year.' },
    { n: 2, chunk_id: 2, document_id: 'd1', title: 'Northwind Employee Handbook', page: 3, quote: 'Up to 5 unused days of annual leave may be carried into the next year.' },
  ],
}

async function axe(page) {
  await page.addScriptTag({ content: readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8') })
  return page.evaluate(async () => (await window.axe.run(document)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`))
}

test('ask shows an answer with numbered citations, on phone and laptop', async ({ page }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  const db = await fakeSupabase(page, { askReply: reply })
  await signIn(page)
  await page.getByRole('button', { name: 'Ask' }).click()
  await page.getByLabel('Your question').fill('How many days of annual leave?')
  await page.locator('.ask-form').getByRole('button', { name: 'Ask' }).click()

  await expect(page.getByText('Reading your documents…')).toBeVisible()
  await expect(page.getByText(/24 days of paid annual leave per calendar year/).first()).toBeVisible()
  const summaries = page.locator('.cite summary')
  await expect(summaries).toHaveCount(2)
  await expect(summaries.first()).toContainText('Northwind Employee Handbook · page 3')
  await summaries.first().click()
  await expect(page.getByText(/Leave policy Annual leave/)).toBeVisible()
  expect(db.asks).toEqual([{ question: 'How many days of annual leave?' }])

  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  expect(await axe(page)).toEqual([])
  await page.screenshot({ path: `test-results/ask-answer-${info.project.name}.png`, fullPage: true })
  expect(errors).toEqual([])
})

test('ask says "not found" instead of guessing', async ({ page }, info) => {
  const db = await fakeSupabase(page)
  await signIn(page)
  await page.getByRole('button', { name: 'Ask' }).click()
  await page.getByLabel('Your question').fill('What is the capital of France?')
  await page.locator('.ask-form').getByRole('button', { name: 'Ask' }).click()
  await expect(page.getByText("I couldn't find that in your documents.")).toBeVisible()
  await expect(page.locator('.cite')).toHaveCount(0)
  expect(await axe(page)).toEqual([])
  await page.screenshot({ path: `test-results/ask-notfound-${info.project.name}.png`, fullPage: true })
  expect(db.asks).toHaveLength(1)
})
