import axe from 'axe-core'

// Accessibility check with axe. Colour contrast needs a real browser, so it is
// checked in the Playwright tests instead.
export async function a11yViolations(container) {
  const res = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
  return res.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)
}
