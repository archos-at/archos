import { afterAll, beforeAll, expect, it } from 'bun:test'
import { chromium, type Browser } from 'playwright-core'
import { PRODUCT_NAME } from '../bff/brand'
import { serverWithTheWorker } from './unreachable-page.harness'

const TIMEOUT_MS = 40_000
const workspace = serverWithTheWorker()
let browser: Browser

beforeAll(async () => {
  await workspace.start()
  browser = await chromium.launch()
}, TIMEOUT_MS)

afterAll(async () => {
  await browser?.close()
  await workspace.stop()
})

it('opens on a page of ours while the server is away, in the reader’s language, and on the asked page once it is back', async () => {
  const origin = `http://127.0.0.1:${workspace.port()}`
  const context = await browser.newContext({ locale: 'en-GB' })
  await context.addCookies([{ name: 'locale', value: 'de', url: origin }])
  const page = await context.newPage()
  await page.goto(`${origin}/app`)
  await page.evaluate(async () => {
    const controlled = new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }))
    await navigator.serviceWorker.register('/sw.js')
    await controlled
  })

  await workspace.stop()
  await page.goto(`${origin}/app/projects`)
  expect(await page.getByRole('heading').textContent()).toBe(`${PRODUCT_NAME} ist gerade nicht erreichbar`)

  await workspace.start()
  await page.getByRole('heading', { name: 'Workspace /app/projects' }).waitFor({ timeout: 15_000 })
  await context.close()
}, TIMEOUT_MS)
