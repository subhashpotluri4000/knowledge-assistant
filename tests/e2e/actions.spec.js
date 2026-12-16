import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fakeSupabase, signIn } from './fakeSupabase.js'

const proposal = {
  status: 'action',
  answer: "I've prepared an email draft for your approval. Nothing is ever sent: approving only saves the draft.",
  citations: [],
  action: { kind: 'email_draft', title: 'Question about annual leave carry-over',
    payload: { to: 'hr@northwind.example', body: 'Hi HR,\n\nCould you confirm how many unused annual leave days can be carried over into next year?\n\nThanks' } },
}

async function axe(page) {
  await page.addScriptTag({ content: readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8') })
  return page.evaluate(async () => (await window.axe.run(document)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`))
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test('an email request waits for approval, then is saved as a draft and logged', async ({ page }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  const db = await fakeSupabase(page, { askReply: proposal })
  await signIn(page)
  await page.getByRole('button', { name: 'Ask' }).click()
  await page.getByLabel('Your question').fill('Draft an email to hr@northwind.example about leave carry-over')
  await page.locator('.ask-form').getByRole('button', { name: 'Ask' }).click()

  const card = page.getByRole('region', { name: /Proposed Email draft/ })
  await expect(card).toBeVisible()
  await expect(card).toContainText('hr@northwind.example')
  await expect(card).toContainText('Nothing happens until you approve.')
  expect(db.drafts).toHaveLength(0) // nothing has run yet
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0)
  expect(await axe(page)).toEqual([])
  await page.screenshot({ path: `test-results/action-proposed-${info.project.name}.png`, fullPage: true })

  await card.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByText('Approved. Saved as a draft. Nothing was sent.')).toBeVisible()
  expect(db.drafts).toHaveLength(1)

  // Actions tab: saved item + log
  await page.getByRole('button', { name: 'Actions' }).first().click()
  await expect(page.getByRole('heading', { name: 'Action log' })).toBeVisible()
  await expect(page.getByText(/Question about annual leave carry-over/).first()).toBeVisible()
  await expect(page.getByText('Email drafts (1)')).toBeVisible()
  await expect(page.getByRole('table')).toContainText('Saved as a draft. Nothing was sent.')
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0)
  expect(await axe(page)).toEqual([])
  await page.screenshot({ path: `test-results/actions-tab-${info.project.name}.png`, fullPage: true })
  expect(errors).toEqual([])
})

test('rejecting a task saves nothing', async ({ page }) => {
  const db = await fakeSupabase(page, { askReply: { status: 'action', answer: "I've prepared a task for your approval. Nothing is created until you approve it.", citations: [],
    action: { kind: 'task', title: 'Renew office insurance', payload: { body: 'Before 31 March' } } } })
  await signIn(page)
  await page.getByRole('button', { name: 'Ask' }).click()
  await page.getByLabel('Your question').fill('Create a task to renew the office insurance')
  await page.locator('.ask-form').getByRole('button', { name: 'Ask' }).click()
  await page.getByRole('button', { name: 'Reject' }).click()
  await expect(page.getByText('Rejected. Nothing was saved.')).toBeVisible()
  expect(db.tasks).toHaveLength(0)
})
