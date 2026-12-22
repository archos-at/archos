import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core'
import { nextConfig } from '../next.config'

const APP = fileURLToPath(new URL('./offline-app', import.meta.url))
const NEXT = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url))
const BUILD_TIMEOUT_MS = 240_000
const OFFLINE_THEN_ONLINE_TIMEOUT_MS = 30_000

const builtWithTheWorkspaceOfflineSettings: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_ENV: 'production' as const,
  NEXT_TELEMETRY_DISABLED: '1',
  WORKSPACE_OFFLINE_CONFIG: JSON.stringify({
    cacheComponents: nextConfig.cacheComponents,
    partialPrefetching: nextConfig.partialPrefetching,
    useOffline: nextConfig.experimental?.useOffline,
  }),
  WORKOS_API_KEY: 'sk_test_offline_app',
  WORKOS_CLIENT_ID: 'client_offline_app',
  WORKOS_COOKIE_PASSWORD: 'a-cookie-password-of-at-least-thirty-two-characters',
  NEXT_PUBLIC_WORKOS_REDIRECT_URI: 'http://localhost/callback',
}

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  await new Promise((resolve) => server.close(resolve))
  return port
}

async function answering(origin: string, server: ChildProcess): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`next start ended with ${server.exitCode}`)
    const answered = await fetch(origin).then((response) => response.ok, () => false)
    if (answered) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`${origin} did not answer`)
}

interface OpenPage {
  page: Page
  context: BrowserContext
  documentsLoaded: string[]
  stillTheSameDocument(): Promise<boolean>
}

describe('a page open while the connection is gone', () => {
  let browser: Browser
  let server: ChildProcess
  let origin: string

  beforeAll(async () => {
    await promisify(execFile)('node', [NEXT, 'build'], { cwd: APP, env: builtWithTheWorkspaceOfflineSettings, maxBuffer: 16 * 1024 * 1024 })
    const port = await freePort()
    origin = `http://127.0.0.1:${port}`
    server = spawn('node', [NEXT, 'start', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: APP, env: builtWithTheWorkspaceOfflineSettings, stdio: 'ignore' })
    await answering(origin, server)
    browser = await chromium.launch()
  }, BUILD_TIMEOUT_MS)

  afterAll(async () => {
    await browser?.close()
    server?.kill()
  })

  async function openChatThenGoOffline(): Promise<OpenPage> {
    const context = await browser.newContext()
    const page = await context.newPage()
    const documentsLoaded: string[] = []
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentsLoaded.push(new URL(request.url()).pathname)
    })
    await page.goto(`${origin}/`)
    await page.getByRole('heading', { name: 'Chat' }).waitFor()
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => Object.assign(window, { openedBeforeTheConnectionWent: true }))
    documentsLoaded.length = 0
    await context.setOffline(true)
    return {
      page,
      context,
      documentsLoaded,
      stillTheSameDocument: () =>
        page.evaluate(() => (window as { openedBeforeTheConnectionWent?: boolean }).openedBeforeTheConnectionWent === true).catch(() => false),
    }
  }

  it('stays when the person comes back to the window, the way a click into it after the browser tools focuses it', async () => {
    const open = await openChatThenGoOffline()
    await open.page.evaluate(() => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await open.page.waitForTimeout(1500)

    expect(open.documentsLoaded).toEqual([])
    expect(await open.stillTheSameDocument()).toBe(true)
    expect(open.page.url()).toBe(`${origin}/`)
    await open.context.close()
  }, OFFLINE_THEN_ONLINE_TIMEOUT_MS)

  it('stays when a link in the navigation is clicked, and opens that link once the connection is back', async () => {
    const open = await openChatThenGoOffline()
    await open.page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await open.page.getByRole('link', { name: 'Documents' }).click()
    await open.page.waitForTimeout(1500)

    expect(open.documentsLoaded).toEqual([])
    expect(await open.stillTheSameDocument()).toBe(true)

    await open.context.setOffline(false)
    await open.page.getByText('Files of the project').waitFor({ timeout: 15_000 })
    expect(new URL(open.page.url()).pathname).toBe('/files')
    expect(open.documentsLoaded).toEqual([])
    expect(await open.stillTheSameDocument()).toBe(true)
    await open.context.close()
  }, OFFLINE_THEN_ONLINE_TIMEOUT_MS)
})
