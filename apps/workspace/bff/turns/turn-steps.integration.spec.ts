// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
/**
 * @vitest-environment node
 *
 * A turn nobody watched keeps its Herleitung, against a REAL Postgres through
 * the restricted runtime role:
 *
 *   bash scripts/rls-test-db.sh --only bff/turns/turn-steps.integration.spec.ts
 *
 * `task db:test:rls` (scripts/rls-test-db.sh) builds that database and runs it.
 *
 * The question is written as the agent door writes it (`askAgent`: a user row
 * under the turn's id, `agentConsult` in its metadata), and no browser ever
 * stores steps. The agent tier's hand-over (`recordTurnSteps`, what
 * `PUT …/messages/{turnId}/steps` runs) then leaves the question with the rows
 * the asker's browser would have stored, and a reload of the thread
 * (`include=steps`, the page `conversation-message-list` reads) returns them.
 * A browser that stored them too leaves one copy, and another organization
 * writes nothing.
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { replyTurnId } from '@/lib/turns/reply-turn'
import { wireFixtureLines } from '@/test-utils/wire-v2-fixtures'


const url = process.env.TEST_DATABASE_URL
const STAMP = Date.now()
const ORG = `org_steps_${STAMP}`
const OTHER_ORG = `${ORG}_other`
const ANNA = `user_steps_anna_${STAMP}`
const THREAD = `s_${randomUUID().replace(/-/g, '_')}`
const QUESTION = randomUUID()
const ANSWER = randomUUID()
const ASKED = randomUUID()
const APPROVAL = randomUUID()
const MIDWAY = randomUUID()

const FRAMES = wireFixtureLines<Record<string, unknown>>('turn-subagents.jsonl').map((frame) => ({
  ...frame,
  conversation_id: THREAD,
  turn_id: QUESTION,
}))

describe.skipIf(!url)('a turn’s Herleitung, stored by the server', () => {
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let as: <T>(organizationId: string, run: () => Promise<T>) => Promise<T>
  let asAnna: <T>(run: () => Promise<T>) => Promise<T>
  let asNobody: <T>(run: () => Promise<T>) => Promise<T>
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess
  let repo: typeof import('@/lib/conversations/repository')
  let steps: typeof import('./turn-steps')
  let view: typeof import('@/lib/conversations/message-view')

  const reloadedQuestion = async (id = QUESTION): Promise<StoredThinkingStep[] | undefined> => {
    const page = await asAnna(() => repo.listMessagePage(THREAD, { limit: 50 }))
    const row = page.rows.find((message) => message.id === id)!
    const shown = view.toMessageView(row, new Map(), view.parseMessageIncludes('steps'))
    const provenance = shown.metadata?.provenance as { thinkingSteps?: StoredThinkingStep[] } | undefined
    return provenance?.thinkingSteps
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const context = await import('@/lib/db/tenant-context')
    as = (organizationId, run) => context.withSystemReader(organizationId, 'agent-host', run)
    asAnna = (run) => context.withTenant({ organizationId: ORG, userId: ANNA }, run)
    asNobody = (run) => context.withTenant({ organizationId: ORG, userId: null }, run)
    withPlatformAccess = context.withPlatformAccess
    db = (await import('@/lib/db')).getDb()
    repo = await import('@/lib/conversations/repository')
    steps = await import('./turn-steps')
    view = await import('@/lib/conversations/message-view')
    await as(ORG, async () => {
      await db.execute(sql`INSERT INTO conversations (id, organization_id, created_by) VALUES (${THREAD}, ${ORG}, ${ANNA})`)
      await repo.insertMessages([
        {
          id: QUESTION,
          conversationId: THREAD,
          role: 'user',
          authorUserId: ANNA,
          content: 'Wie hoch muss das Geländer sein?',
          metadata: { messageType: 'user', agentConsult: { askId: QUESTION } },
        },
        { id: ANSWER, conversationId: THREAD, role: 'assistant', content: 'Mindestens 1,00 m.', metadata: {} },
        ...[
          { id: ASKED, prompt: { promptId: 'int-asked', promptQuestions: [{ question: 'Welches Bundesland?', options: [{ label: 'Wien' }] }] } },
          { id: APPROVAL, prompt: { promptId: 'int-approval', promptProposalId: 'prop-1' } },
          { id: MIDWAY, prompt: { promptId: 'int-midway', promptParentId: QUESTION } },
        ].map(({ id, prompt }) => ({
          id,
          conversationId: THREAD,
          role: 'assistant' as const,
          content: 'Welches Bundesland?',
          metadata: { messageType: 'prompt', prompt },
        })),
      ])
    })
  })

  afterAll(async () => {
    await withPlatformAccess('turn steps spec cleanup', () =>
      db.execute(sql`DELETE FROM conversations WHERE organization_id IN (${ORG}, ${OTHER_ORG})`)
    )
  })

  it('reloads a door-asked question with the steps the asker’s browser would have stored', async () => {
    expect(await reloadedQuestion()).toBeUndefined()
    const browser = steps.foldedTurnSteps(THREAD, QUESTION, FRAMES)
    expect(browser.length).toBeGreaterThan(0)

    const written = await as(ORG, () => steps.recordTurnSteps(ORG, THREAD, QUESTION, FRAMES))

    expect(written.stored).toBe(browser.length)
    expect(await reloadedQuestion()).toEqual(browser)
    const [row] = await as(ORG, () => repo.listMessagePage(THREAD, { limit: 50 })).then((page) =>
      page.rows.filter((message) => message.id === QUESTION)
    )
    expect(row!.metadata).toMatchObject({ agentConsult: { askId: QUESTION } })
  })

  it('leaves one copy when the browser stored the steps too, in either order', async () => {
    const browser = steps.foldedTurnSteps(THREAD, QUESTION, FRAMES)
    await as(ORG, () => repo.mergeMessageMetadata(THREAD, QUESTION, { provenance: { thinkingSteps: browser } }))
    await as(ORG, () => steps.recordTurnSteps(ORG, THREAD, QUESTION, FRAMES))
    await as(ORG, () => steps.recordTurnSteps(ORG, THREAD, QUESTION, FRAMES))

    expect(await reloadedQuestion()).toEqual(browser)
  })

  it('keeps the question’s steps and adds those of the reply to a prompt asked midway, once, for this organization only', async () => {
    const asked = steps.foldedTurnSteps(THREAD, QUESTION, FRAMES)
    const reply = replyTurnId(THREAD, { turnId: QUESTION, interactionId: 'int-1' })
    const replied = FRAMES.map((frame) => ({ ...frame, turn_id: reply }))
    await as(ORG, () => steps.recordTurnSteps(ORG, THREAD, QUESTION, FRAMES))
    await as(ORG, () =>
      repo.insertMessages([
        {
          id: randomUUID(),
          conversationId: THREAD,
          role: 'assistant',
          content: 'Welche?',
          metadata: { messageType: 'prompt', prompt: { promptId: 'int-1', promptParentId: QUESTION } },
        },
      ])
    )

    await expect(as(OTHER_ORG, () => steps.recordTurnSteps(OTHER_ORG, THREAD, reply, replied))).rejects.toThrow()
    await as(ORG, () => steps.recordTurnSteps(ORG, THREAD, reply, replied))
    await as(ORG, () => steps.recordTurnSteps(ORG, THREAD, reply, replied))

    const shown = (await reloadedQuestion())!
    expect(shown.slice(0, asked.length)).toEqual(asked)
    expect(shown.slice(asked.length).map((step) => step.userMessageId)).toEqual(asked.map(() => reply))
    expect(new Set(shown.map((step) => step.id)).size).toBe(shown.length)
  })

  it.each([
    ['question', ASKED, 'int-asked'],
    ['approval', APPROVAL, 'int-approval'],
  ])('reloads the %s a turn ended on with the steps its reply took', async (_kind, messageId, interactionId) => {
    const reply = replyTurnId(THREAD, { turnId: messageId, interactionId })
    const frames = FRAMES.map((frame) => ({ ...frame, turn_id: reply }))

    const written = await as(ORG, () => steps.recordTurnSteps(ORG, THREAD, reply, frames))

    expect(written.stored).toBeGreaterThan(0)
    expect(await reloadedQuestion(messageId)).toEqual(steps.foldedTurnSteps(THREAD, reply, frames))
  })

  it('starts no turn on a prompt asked while its turn went on', async () => {
    const reply = replyTurnId(THREAD, { turnId: MIDWAY, interactionId: 'int-midway' })
    const frames = FRAMES.map((frame) => ({ ...frame, turn_id: reply }))
    await expect(as(ORG, () => steps.recordTurnSteps(ORG, THREAD, reply, frames))).rejects.toThrow()
  })

  it('writes nothing for a context with no person that names no system reader: Anna’s chat is hidden from it (0269)', async () => {
    await expect(asNobody(() => steps.recordTurnSteps(ORG, THREAD, QUESTION, FRAMES))).rejects.toThrow()
  })

  it('writes nothing for another organization, nor onto an answer', async () => {
    await expect(as(OTHER_ORG, () => steps.recordTurnSteps(OTHER_ORG, THREAD, QUESTION, FRAMES))).rejects.toThrow()
    await expect(as(ORG, () => steps.recordTurnSteps(ORG, THREAD, ANSWER, FRAMES))).rejects.toThrow()
  })
})
