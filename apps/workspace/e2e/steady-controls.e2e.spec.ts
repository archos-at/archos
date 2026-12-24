import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { chromium, type Browser, type Locator, type Page } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import { openHarness, servedHarness, type Served } from './served-harness'

const SETTLED_MS = 700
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

const boxOf = async (control: Locator): Promise<{ x: number; y: number }> => {
  const box = await control.boundingBox()
  if (!box) throw new Error(`${control} is not on the page`)
  return { x: Math.round(box.x), y: Math.round(box.y) }
}

async function whereTheyStand(controls: Record<string, Locator>): Promise<Record<string, { x: number; y: number }>> {
  return Object.fromEntries(await Promise.all(Object.entries(controls).map(async ([name, control]) => [name, await boxOf(control)] as const)))
}

const heldStill = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((motion) => motion.playState !== 'running' || motion.effect?.getTiming().iterations === Infinity))

async function keepsInPlace(page: Page, controls: Record<string, Locator>, press: () => Promise<void>): Promise<void> {
  await page.waitForTimeout(SETTLED_MS)
  const before = await whereTheyStand(controls)
  await press()
  await page.waitForTimeout(SETTLED_MS)
  expect(await whereTheyStand(controls)).toEqual(before)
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
      await keepsInPlace(page, { copy: page.getByRole('button', { name: 'Copy answer' }), up: page.getByRole('button', { name: 'Mark this answer as helpful' }), down }, () => down.click())
      await page.close()
    })

    it(`the bar with Next, on ${on}, through every step of the project questions`, async () => {
      const page = await openHarness(browser, files, options, '#intake', officeApi())
      const bar = page.getByTestId('intake-bar')
      const heading = page.locator('form h2')
      const next = page.locator('[data-attr=intake-next]')
      await heading.waitFor()
      const walked: { step: string; at: { x: number; y: number } }[] = []
      const arrived = async (): Promise<void> => {
        await heldStill(page)
        walked.push({ step: await heading.innerText(), at: await boxOf(bar) })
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
      for (const name of ['Bert Two', 'Clara Three']) await keepsInPlace(page, still, () => inviteOf(name).getByRole('button').click())
      await page.close()
    })
  }

  it('the menu beside the title of a chat, when the title turns into a field', async () => {
    const page = await openHarness(browser, files, DESK, '', officeApi())
    const menu = page.getByTestId('thread-menu')
    await menu.waitFor()
    await keepsInPlace(page, { menu }, () => page.getByRole('button', { name: /^Rename/ }).click())
    await page.close()
  })
})
