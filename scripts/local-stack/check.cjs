'use strict'

const fs = require('node:fs')
const path = require('node:path')

const need = (name) => {
  const value = process.env[name]
  if (!value) throw new Error(`run through \`local-stack.sh check\`: ${name} is missing`)
  return value
}
const origin = need('LOCAL_STACK_UI_ORIGIN')
const uiDir = need('LOCAL_STACK_UI_DIR')
const out = need('LOCAL_STACK_CHECK_DIR')
const readsPdfs = need('LOCAL_STACK_FILES_KIND') !== 'fake'
const sampleProject = need('LOCAL_STACK_SAMPLE_PROJECT')
const standInModel = need('LOCAL_STACK_LLM') === 'fake'
const onlyFlags = process.argv[2]

const TABS = 4
const QUIET_MS = 400
const SETTLE_MS = 10_000
const STEP_MS = 30_000
const READ_MS = 60_000
const BROKEN_PAGE = /^\[(route|global) error\]/
const FIXED_ANSWER = 'The local stand-in model answers'
const PHRASE = 'Stiegenhauswand REI 90'
const PAPER = `<h1>Brandschutzkonzept</h1><p style="page-break-after: always">Das Gebäude hat drei Geschosse.</p><h1>Wände</h1><p>Die ${PHRASE} trennt zwei Brandabschnitte.</p>`

function pagesThatNeedOnlyAProject(projectId) {
  const shell = path.join(uiDir, 'app/app/(shell)')
  const routes = fs
    .readdirSync(shell, { recursive: true })
    .filter((file) => path.basename(file) === 'page.tsx' && !file.includes('@'))
    .map((file) => path.dirname(file).split(path.sep).filter((part) => part !== '.' && !part.startsWith('(')).join('/'))
    .map((route) => `/app/${route.replace(/^projects\/\[id\]/, `projects/${projectId}`)}`)
  return routes.filter((route) => !route.includes('[')).sort()
}

const problems = []
const step = (text) => console.log(`check: ${text}`)

function watch(page, report) {
  page.on('pageerror', (error) => report(String(error).slice(0, 300)))
  page.on('console', (message) => {
    if (BROKEN_PAGE.test(message.text())) report(`shows the error page: ${message.text().slice(0, 300)}`)
  })
  page.on('response', (response) => {
    if (response.status() >= 500 && response.url().startsWith(origin)) report(`${response.status()} from ${new URL(response.url()).pathname}`)
  })
}

async function signIn(browser, preset) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  watch(page, (problem) => problems.push(`signing in: ${problem}`))
  await page.goto(`${origin}/app/projects`, { waitUntil: 'load', timeout: STEP_MS })
  await page.getByRole('heading', { name: 'Local sign-in' }).waitFor({ timeout: STEP_MS })
  if (preset) await page.getByRole('button', { name: preset, exact: true }).click()
  await page.getByRole('button', { name: /^Anna/ }).click()
  await page.waitForURL(`${origin}/app/projects`, { timeout: STEP_MS })
  await page.close()
  return context
}

async function call(context, method, route, body) {
  const response = await context.request.fetch(`${origin}${route}`, { method, headers: { origin }, timeout: STEP_MS, ...body })
  if (!response.ok()) throw new Error(`${method} ${route} answered ${response.status()}: ${(await response.text()).slice(0, 300)}`)
  return response.json()
}

async function until(what, limit, look) {
  const end = Date.now() + limit
  while (Date.now() < end) {
    const found = await look()
    if (found) return found
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error(`${what} did not happen within ${limit / 1000} s`)
}

async function paper(browser) {
  if (!readsPdfs) return { name: 'brandschutz.txt', mimeType: 'text/plain', buffer: Buffer.from(PHRASE) }
  const page = await browser.newPage()
  await page.setContent(PAPER)
  const buffer = await page.pdf({ format: 'A4' })
  await page.close()
  return { name: 'brandschutz.pdf', mimeType: 'application/pdf', buffer }
}

async function leaveTheTour(page) {
  const welcomeTour = page.locator('[role=dialog]:not([data-testid=file-preview-host])').filter({ hasText: /\d+ of \d+/ })
  await page.addLocatorHandler(welcomeTour, () => welcomeTour.getByRole('button').first().click())
}

async function documentOpensBesideTheChat(context, projectId, documentId) {
  const page = await context.newPage()
  watch(page, (problem) => problems.push(`a document beside the chat: ${problem}`))
  await leaveTheTour(page)
  const shown = page.getByTestId('document-view')
  await page.goto(`${origin}/app/projects/${projectId}/files?doc=${documentId}`, { waitUntil: 'load', timeout: STEP_MS })
  await shown.waitFor({ timeout: STEP_MS })
  await page.getByTestId('document-view-ask').click()
  const chatTookItOver = (url) => url.pathname.includes('/chat') && !url.searchParams.has('doc')
  await page.waitForURL(chatTookItOver, { timeout: STEP_MS })
  await page.locator('[data-testid=file-preview-host][data-mode=peek]').waitFor({ timeout: STEP_MS })
  await page.getByTestId('composer-subject-bar').waitFor({ timeout: STEP_MS })
  await shown.waitFor({ timeout: STEP_MS })
  await page.getByTestId('document-view-close').click()
  await shown.waitFor({ state: 'hidden', timeout: STEP_MS })
  await page.getByTestId('composer-show-file').click()
  await shown.waitFor({ timeout: STEP_MS })
  await page.close()
  step('a document opens from its address, goes along into the chat, and opens again from there')
}

async function documentIsReadAndFound(browser, context, projectId) {
  const file = await paper(browser)
  const { documentId } = await call(context, 'POST', '/api/documents/upload', { multipart: { scope: 'project', projectId, file } })
  await until(`reading ${file.name}`, READ_MS, async () => {
    const { status } = await call(context, 'GET', `/api/documents/${documentId}/status`)
    if (status === 'failed') throw new Error(`${file.name} could not be read`)
    return status === 'completed'
  })
  await documentOpensBesideTheChat(context, projectId, documentId)
  if (!readsPdfs) return step('a text file is stored and read. Not checked: PDFs and search, which the fake file service lacks (task local:files)')
  const hit = await until(`finding "${PHRASE}"`, READ_MS, async () => {
    const { sections } = await call(context, 'POST', `/api/search?projectId=${projectId}`, { data: { text: PHRASE, kinds: ['document'] } })
    return sections.document?.hits.find(({ id, passage }) => id === documentId && passage)
  })
  if (hit.passage.page !== 2) throw new Error(`the passage was found on page ${hit.passage.page}, and it stands on page 2`)
  step('a PDF is uploaded, read, and its passage found on the right page')
}

/** Until nothing on the page has changed for a moment: a page streams its „not found“ and its errors in after it loaded. */
async function settled(page) {
  const quiet = ([quietMs, limitMs]) =>
    new Promise((resolve) => {
      const done = () => {
        observer.disconnect()
        resolve()
      }
      let timer = setTimeout(done, quietMs)
      const observer = new MutationObserver(() => {
        clearTimeout(timer)
        timer = setTimeout(done, quietMs)
      })
      observer.observe(document, { subtree: true, childList: true, characterData: true })
      setTimeout(done, limitMs)
    })
  for (const end = Date.now() + STEP_MS; ; ) {
    try {
      await page.waitForLoadState('load', { timeout: STEP_MS })
      return await page.evaluate(quiet, [QUIET_MS, SETTLE_MS])
    } catch (error) {
      const sentOn = /context was destroyed/.test(error.message)
      if (!sentOn || Date.now() > end) throw error
    }
  }
}

async function openInItsOwnTab(context, route) {
  const page = await context.newPage()
  let broken = false
  const report = (problem) => {
    broken = true
    problems.push(`${route}: ${problem}`)
  }
  watch(page, report)
  try {
    const response = await page.goto(`${origin}${route}`, { waitUntil: 'commit', timeout: STEP_MS })
    if (response.status() >= 400 && response.status() !== 404) report(`answers ${response.status()}`)
    await response.finished()
    await settled(page)
    if (new URL(page.url()).origin !== origin) report(`left the app for ${page.url()}`)
    if (broken) return 'broken'
    return (await page.getByTestId('status-drawing').count()) === 0 ? 'open' : 'not found'
  } catch (error) {
    report(error.message.split('\n')[0])
    return 'broken'
  } finally {
    await page.close()
  }
}

async function walk(context, projectId, everyPageExists = false) {
  const waiting = pagesThatNeedOnlyAProject(projectId)
  const seen = { open: [], 'not found': [], broken: [] }
  await Promise.all(
    Array.from({ length: TABS }, async () => {
      for (let route = waiting.shift(); route; route = waiting.shift()) seen[await openInItsOwnTab(context, route)].push(route.replace(projectId, '[id]'))
    })
  )
  if (everyPageExists) problems.push(...seen['not found'].map((route) => `${route}: not found with every flag on`))
  return Object.entries(seen).map(([state, routes]) => `${routes.length} ${state}${state !== 'open' && routes.length > 0 ? ` (${routes.sort().join(', ')})` : ''}`).join(', ')
}

async function chatIsAnswered(context) {
  const page = await context.newPage()
  watch(page, (problem) => problems.push(`chat: ${problem}`))
  await leaveTheTour(page)
  await page.goto(`${origin}/app/personal/chat?new=1`, { waitUntil: 'load', timeout: STEP_MS })
  await page.waitForURL((url) => !url.searchParams.has('new'), { timeout: STEP_MS })
  await page.getByRole('textbox', { name: 'Chat message input' }).fill('Welche Abstandsflächen gelten in Wien?')
  await page.getByRole('button', { name: 'Send message' }).click()
  await page.getByText(FIXED_ANSWER).first().waitFor({ timeout: READ_MS })
  await page.close()
  step('a question typed in the chat is answered there')
}

async function languageCanBeSwitched(context) {
  const page = await context.newPage()
  watch(page, (problem) => problems.push(`switching the language: ${problem}`))
  await leaveTheTour(page)
  const speaks = async (lang, title) => {
    await page.locator(`html[lang=${lang}]`).waitFor({ state: 'attached', timeout: STEP_MS })
    await page.getByText(title, { exact: true }).first().waitFor({ timeout: STEP_MS })
  }
  const choose = async (label, language) => {
    const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().includes('/preferences'), { timeout: STEP_MS })
    await page.getByRole('combobox', { name: label }).click()
    await page.getByRole('option', { name: language }).click()
    await saved
  }
  await page.goto(`${origin}/app/profile`, { waitUntil: 'load', timeout: STEP_MS })
  await choose('Interface language', 'Deutsch')
  await speaks('de', 'Herleitung')
  await page.reload({ waitUntil: 'load', timeout: STEP_MS })
  await speaks('de', 'Herleitung')
  await settled(page)
  await choose('Sprache der Oberfläche', 'English')
  await speaks('en', 'Reasoning trace')
  await page.close()
  step('the language switches at once, both ways, and stays after a reload')
}

async function captureWhatIsOnTheScreen(browser) {
  fs.mkdirSync(out, { recursive: true })
  const pages = browser.contexts().flatMap((context) => context.pages())
  for (const [index, page] of pages.entries()) {
    const file = path.join(out, `failed-${index + 1}.png`)
    await page.screenshot({ path: file }).then(() => step(`at the failure ${page.url()} looked like ${file}`), () => {})
  }
}

async function theUsualOfficeWorks(browser) {
  const usual = await signIn(browser)
  step('a person signs in by picking a name')
  const name = `Check ${new Date().toISOString()}`
  const { id } = await call(usual, 'POST', '/api/projects', { data: { name, setup: 'self' } })
  await documentIsReadAndFound(browser, usual, id)
  await call(usual, 'DELETE', `/api/projects/${id}`, { data: { confirmName: name } })
  if (standInModel) await chatIsAnswered(usual)
  else step('not checked: the text of an answer, since a real model writes it')
  await languageCanBeSwitched(usual)
  step(`pages with the flags every office has: ${await walk(usual, sampleProject)}`)
}

async function main() {
  const { chromium } = require('./playwright.cjs')
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
  try {
    if (onlyFlags !== 'all') await theUsualOfficeWorks(browser)
    if (onlyFlags !== 'usual') {
      const everything = await signIn(browser, 'all')
      step(`pages with every flag on: ${await walk(everything, sampleProject, true)}`)
    }
  } catch (error) {
    await captureWhatIsOnTheScreen(browser)
    throw error
  } finally {
    await browser.close()
  }
  if (problems.length > 0) throw new Error(`${problems.length} problem(s):\n  ${[...new Set(problems)].join('\n  ')}`)
}

main().then(
  () => step('passed'),
  (error) => {
    console.error(`check: FAILED: ${error.message}`)
    process.exit(1)
  }
)
