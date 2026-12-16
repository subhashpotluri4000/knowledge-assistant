import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fakeSupabase, signIn } from './fakeSupabase.js'
import { SAMPLE_TITLES } from '../../src/evals/cases.js'
import { perfectFor, SAMPLE_DOCS } from '../evalFixtures.js'

async function axe(page) {
  await page.addScriptTag({ content: readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8') })
  return page.evaluate(async () => (await window.axe.run(document)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`))
}
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test('evals: asks for the sample documents when they are missing', async ({ page }) => {
  await fakeSupabase(page, { docs: SAMPLE_DOCS(SAMPLE_TITLES.slice(0, 2)) })
  await signIn(page)
  await page.goto('/evals')
  await expect(page.getByText('Upload the sample documents first.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Run 30 questions' })).toBeDisabled()
})

test('evals: runs 30 questions, shows score, time and cost, and saves nothing to tasks or tickets', async ({ page }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  const db = await fakeSupabase(page, { docs: SAMPLE_DOCS(SAMPLE_TITLES), askFor: perfectFor })
  await signIn(page)
  await page.getByRole('button', { name: 'Evals' }).first().click()
  await expect(page.getByRole('heading', { name: 'Evals' })).toBeVisible()

  await page.getByRole('button', { name: 'Run 30 questions' }).click()
  await expect(page.getByTestId('score')).toHaveText('30 of 30 passed', { timeout: 30000 })
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible()

  expect(db.evalAsks).toHaveLength(30)
  expect(db.asks.every((a) => a.eval === true)).toBe(true)
  expect(db.evalRuns).toHaveLength(1)
  expect(db.evalRuns[0]).toMatchObject({ total: 30, passed: 30, provider: 'gateway' })
  expect([db.tasks.length, db.drafts.length, db.tickets.length, db.actions.length]).toEqual([0, 0, 0, 0])

  await expect(page.getByText('$0.00750')).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(1 + 4 + 1 + 30) // groups table (head+4), questions table (head+30)
  await page.locator('.eval-table summary').first().click()
  await expect(page.locator('.eval-table details').first().getByText(/Correct, cited Northwind Employee Handbook page 3/)).toBeVisible()

  expect(await noSideways(page)).toBeLessThanOrEqual(0)
  expect(await axe(page)).toEqual([])
  await page.screenshot({ path: `test-results/evals-result-${info.project.name}.png`, fullPage: true })
  expect(errors).toEqual([])
})

test('evals: a wrong answer is shown as a failure with the reason', async ({ page }, info) => {
  await fakeSupabase(page, {
    docs: SAMPLE_DOCS(SAMPLE_TITLES),
    askFor: (q) => (/stock price/.test(q) ? { status: 'answered', answer: 'It is $120 [1].', citations: [{ title: 'Northwind Employee Handbook', page: 1 }], usage: { provider: 'gateway', model: 'anthropic/claude-haiku-5.5', input_tokens: 10, output_tokens: 5 } } : perfectFor(q)),
  })
  await signIn(page)
  await page.goto('/evals')
  await page.getByRole('button', { name: 'Run 30 questions' }).click()
  await expect(page.getByTestId('score')).toHaveText('29 of 30 passed, 1 failed', { timeout: 30000 })
  const row = page.getByRole('row').filter({ hasText: 'N01' })
  await expect(row).toContainText('Fail')
  await row.locator('summary').click()
  await expect(page.getByText(/made up or used outside knowledge/)).toBeVisible()
  expect(await noSideways(page)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: `test-results/evals-failure-${info.project.name}.png`, fullPage: true })
})
