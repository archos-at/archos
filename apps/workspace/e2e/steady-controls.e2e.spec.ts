import { isDeepStrictEqual } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { chromium, type Browser, type Locator, type Page } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import { openHarness, servedHarness, type Served } from './served-harness'

const DESK = { viewport: { width: 1360, height: 900 } }
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }

const COLLEAGUES = ['Bert Two', 'Clara Three', 'Dora Four', 'Emil Five']
const personOf = (name: string) => ({ userId: name, name, email: `${name.split(' ')[0].toLowerCase()}@office.test`, profilePictureUrl: null })

/** The sharing API of one chat: a grant adds its person to who has access and takes them from who can be invited. */
function officeApi(): (path: string, method: string, body: unknown) => unknown {
  const invited: string[] = []
  const sharing = () => ({
    resourceType: 'conversation',
    resourceId: 'c1',
    visibility: 'private',
    allowedVisibilities: ['private', 'project'],
    myRole: 'owner',
    canManage: true,
    canEscalate: false,
    shared: invited.length > 0,
    entries: [
      { person: personOf('Anna One'), role: 'owner', reason: 'creator', grantedBy: null },
      ...invited.map((name) => ({ person: personOf(name), role: 'collaborator', reason: 'grant', grantedBy: 'Anna One' })),
    ],
  })
  return (path, method, body) => {
    if (path === '/api/sharing/conversation/c1/candidates')
      return COLLEAGUES.map((name) => ({ person: personOf(name), alreadyHasAccess: invited.includes(name), needsProjectAccess: false }))
    if (path === '/api/sharing/conversation/c1/grants' && method === 'POST') invited.push((body as { subjectUserId: string }).subjectUserId)
    if (path.startsWith('/api/sharing/conversation/c1')) return sharing()
    if (path === '/api/feedback/answers') return { feedback: [] }
    return undefined
  }
}

type Place = { x: number; y: number }

const boxOf = async (control: Locator): Promise<Place> => {
  const box = await control.boundingBox()
  if (!box) throw new Error(`${control} is not on the page`)
  return { x: box.x, y: box.y }
}

const boxesOf = async (controls: Record<string, Locator>): Promise<Record<string, Place>> =>
  Object.fromEntries(await Promise.all(Object.entries(controls).map(async ([name, control]) => [name, await boxOf(control)] as const)))

/** A scroll-driven animation runs for as long as its page is open, so only the clock's animations can end. */
const animationsEnded = (page: Page) =>
  page.waitForFunction(() =>
    document.getAnimations().every((motion) => !(motion.timeline instanceof DocumentTimeline) || motion.playState !== 'running' || motion.effect?.getTiming().iterations === Infinity)
  )

const frameDrawn = (page: Page) => page.evaluate(() => new Promise((drawn) => requestAnimationFrame(drawn)))

/** Where the controls are once nothing carries them further: a busy machine draws few frames, so time passed says nothing about how far an animation got. */
async function whereTheyComeToRest(page: Page, controls: Record<string, Locator>): Promise<Record<string, Place>> {
  let seen = await boxesOf(controls)
  for (;;) {
    await animationsEnded(page)
    await frameDrawn(page)
    const now = await boxesOf(controls)
    if (isDeepStrictEqual(now, seen)) return Object.fromEntries(Object.entries(now).map(([name, { x, y }]) => [name, { x: Math.round(x), y: Math.round(y) }]))
    seen = now
  }
}

async function keepsInPlace(page: Page, controls: Record<string, Locator>, press: Locator, shownOncePressed: Locator): Promise<void> {
  const before = await whereTheyComeToRest(page, controls)
  await press.click()
  await shownOncePressed.waitFor()
  expect(await whereTheyComeToRest(page, controls)).toEqual(before)
}

describe('what is pressed next stays where it is', () => {
  let browser: Browser
  let files: Served

  beforeAll(async () => {
    files = await servedHarness('steady-controls')
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
  })
  afterAll(() => browser?.close())

  for (const [on, options] of [['a desk', DESK], ['a phone', PHONE]] as const) {
    it(`the row under an answer, on ${on}, when the answer is voted down`, async () => {
      const page = await openHarness(browser, files, options, '', officeApi())
      const down = page.getByRole('button', { name: 'Mark this answer as not helpful' })
      await down.waitFor()
      const row = { copy: page.getByRole('button', { name: 'Copy answer' }), up: page.getByRole('button', { name: 'Mark this answer as helpful' }), down }
      await keepsInPlace(page, row, down, page.getByText('What was the problem?'))
      await page.close()
    })

    it(`the bar with Next, on ${on}, through every step of the project questions`, async () => {
      const page = await openHarness(browser, files, options, '#intake', officeApi())
      const bar = page.getByTestId('intake-bar')
      const heading = page.locator('form h2')
      const next = page.locator('[data-attr=intake-next]')
      await heading.waitFor()
      const walked: { step: string; at: Place }[] = []
      const arrived = async (): Promise<void> => {
        const { bar: at } = await whereTheyComeToRest(page, { bar })
        walked.push({ step: await heading.innerText(), at })
      }
      await arrived()
      while ((await next.count()) > 0) {
        await next.click()
        await page.waitForFunction((before) => document.querySelector<HTMLElement>('form h2')?.innerText !== before, walked.at(-1)?.step)
        await arrived()
      }
      expect(new Set(walked.map(({ step }) => step)).size).toBe(projectIntakeDefinitionV1.stages.length)
      expect(walked.map(({ at }) => at)).toEqual(walked.map(() => walked[0].at))
      await page.close()
    })

    it(`the invite buttons, on ${on}, when one person after the other is invited`, async () => {
      const page = await openHarness(browser, files, options, '', officeApi())
      const inviteOf = (name: string): Locator => page.getByTestId('share-candidate').filter({ hasText: name })
      if (options === PHONE) await page.getByTestId('thread-menu').click()
      await page.locator('[data-attr=share-open]').filter({ visible: true }).click()
      await inviteOf('Dora Four').waitFor()
      const still = { field: page.getByRole('dialog').getByRole('textbox'), dora: inviteOf('Dora Four'), emil: inviteOf('Emil Five') }
      for (const name of ['Bert Two', 'Clara Three']) await keepsInPlace(page, still, inviteOf(name).getByRole('button'), inviteOf(name).and(page.locator('[data-invited]')))
      await page.close()
    })
  }

  it('the menu beside the title of a chat, when the title turns into a field', async () => {
    const page = await openHarness(browser, files, DESK, '', officeApi())
    const menu = page.getByTestId('thread-menu')
    await menu.waitFor()
    await keepsInPlace(page, { menu }, page.getByRole('button', { name: /^Rename/ }), page.getByRole('textbox'))
    await page.close()
  })
})
