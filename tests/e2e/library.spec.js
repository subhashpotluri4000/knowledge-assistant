import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fakeSupabase, signIn } from './fakeSupabase.js'

const SAMPLES = new URL('../../samples/pdf/', import.meta.url).pathname

test.describe('Library in a real browser', () => {
  test('uploads a real PDF: pdf.js reads every page with the right page number', async ({ page }) => {
    const db = await fakeSupabase(page)
    await signIn(page)
    await page.locator('input[type=file]').setInputFiles(SAMPLES + 'Northwind_Employee_Handbook.pdf')

    const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Northwind Employee Handbook' }) })
    await expect(card.getByText('Ready')).toBeVisible({ timeout: 15000 })
    await expect(card.getByText(/^5 pages · 5 passages/)).toBeVisible()
    await expect(page.getByText('1 ready · 5 pages · 5 passages searchable · 1/15 used')).toBeVisible()
    expect(db.indexCalls).toBe(6) // one per page + the final "done" call

    const byPage = Object.fromEntries(db.pages.map((p) => [p.page_number, p.content.replace(/\s+/g, ' ')]))
    expect(Object.keys(byPage)).toEqual(['1', '2', '3', '4', '5'])
    expect(byPage[3]).toContain('24 days of paid annual leave')
    expect(byPage[4]).toContain('notice period is 60 days')
    expect(byPage[2]).not.toContain('24 days')
    // the repeated footer was removed before saving
    Object.values(byPage).forEach((t) => expect(t).not.toContain('FICTIONAL SAMPLE DOCUMENT'))
    expect(db.files).toHaveLength(1)
  })

  test('refuses a file that is not a PDF', async ({ page }) => {
    const db = await fakeSupabase(page)
    await signIn(page)
    await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('not a pdf') })
    await expect(page.getByText('Only PDF files can be uploaded.')).toBeVisible()
    expect(db.docs).toHaveLength(0)
  })

  test('layout fits the screen, tabs work, and there are no accessibility problems', async ({ page }, info) => {
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e)))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    await fakeSupabase(page, { docs: [{ id: 'd1', title: 'Northwind IT and Security Policy', size_bytes: 9000, page_count: 5, status: 'ready', error: null, is_sample: true, created_at: '2026-12-15T10:00:00Z', chunk_count: 6, indexed_at: '2026-12-15T10:01:00Z' }] })
    await signIn(page)
    await expect(page.getByRole('heading', { name: 'Northwind IT and Security Policy' })).toBeVisible()

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(sideways).toBeLessThanOrEqual(0)

    // Real-browser accessibility check, including colour contrast.
    await page.addScriptTag({ content: readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8') })
    const violations = await page.evaluate(async () => (await window.axe.run(document)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ") + " " + (n.any[0]?.message || "")).join(" | ")}`))
    expect(violations).toEqual([])

    await page.screenshot({ path: `test-results/library-${info.project.name}.png`, fullPage: true })

    await page.getByRole('button', { name: 'Evals' }).click()
    await expect(page).toHaveURL(/\/evals$/)
    await expect(page.getByRole('heading', { name: 'Evals' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Evals' })).toBeVisible()
    expect(errors).toEqual([])
  })

  test('wrong password shows a clear message', async ({ page }) => {
    await fakeSupabase(page)
    await page.goto('/')
    await page.getByLabel('Email').fill('a@northwind.example')
    await page.getByLabel('Password').fill('not-the-password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText('Wrong email or password.')).toBeVisible()
    await page.addScriptTag({ content: readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8') })
    const violations = await page.evaluate(async () => (await window.axe.run(document)).violations.map((v) => v.id))
    expect(violations).toEqual([])
  })
})
