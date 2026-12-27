// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import type { PlanRevision } from '@/shared/cards/answer-places'
import { dropAskFrame, holdAskFrame, takeAskFrame } from './ask-frame'
import { askedAreaShown, dropAskedArea, keepAskedArea, useAskedArea, wordsAnswered, type AskedArea, type PlanTurn } from './asked-area'

const REGION = { page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.1 }
const C: PlanRevision = { versionId: 'v3', from: new Date('2026-12-01T00:00:00Z'), until: null }
const B: PlanRevision = { versionId: 'v2', from: new Date('2026-11-01T00:00:00Z'), until: new Date('2026-12-01T00:00:00Z') }

const area = (over: Partial<AskedArea> = {}): AskedArea => ({
  documentId: 'doc-1',
  region: REGION,
  drawnOn: 'v3',
  questionId: 'q-1',
  askedAt: new Date('2026-12-11T09:00:00Z'),
  ...over,
})
const said = (...ids: string[]) => ids.map((id) => ({ id, role: id.startsWith('a-') ? 'assistant' : 'user' }))
const turn = (over: Partial<PlanTurn> = {}): PlanTurn => ({ messages: said('q-1'), answer: null, picked: null, revision: C, ...over })

beforeEach(() => {
  dropAskFrame()
  useAskedArea.setState({ area: null })
})

describe('the area a sent question asked about', () => {
  it('keeps the frame the send took, with the Fassung it was drawn on, its question and when it was asked', () => {
    const at = new Date('2026-12-11T09:00:00Z')
    holdAskFrame('doc-1', { region: REGION, drawnOn: 'v3' })
    keepAskedArea('q-1', takeAskFrame('doc-1'), at)
    expect(useAskedArea.getState().area).toEqual({ documentId: 'doc-1', region: REGION, drawnOn: 'v3', questionId: 'q-1', askedAt: at })

    keepAskedArea('q-2', null)
    expect(useAskedArea.getState().area).toBeNull()
  })

  it('keeps the words each question asked about, for the answer that follows it', () => {
    holdAskFrame('doc-1', { passage: { text: 'EI 30' } })
    keepAskedArea('q-1', takeAskFrame('doc-1'))
    keepAskedArea('q-2', null)
    const { area: shown, words } = useAskedArea.getState()
    expect(shown).toBeNull()
    const messages = said('q-1', 'a-1', 'q-2', 'a-2')
    expect(wordsAnswered(messages, 'a-1', words)).toEqual({ documentId: 'doc-1', text: 'EI 30' })
    expect(wordsAnswered(messages, 'a-2', words)).toBeNull()
    expect(wordsAnswered(messages, 'a-9', words)).toBeNull()
  })

  it('goes for a new frame on any document, and for Escape only on its own', () => {
    useAskedArea.setState({ area: area() })
    expect(dropAskedArea('doc-2')).toBe(false)
    expect(useAskedArea.getState().area).not.toBeNull()
    expect(dropAskedArea('doc-1')).toBe(true)

    useAskedArea.setState({ area: area() })
    expect(dropAskedArea()).toBe(true)
    expect(useAskedArea.getState().area).toBeNull()
    expect(dropAskedArea()).toBe(false)
  })
})

describe('where the asked area is drawn', () => {
  it('only on the Fassung it was drawn on: not on B, again on C', () => {
    expect(askedAreaShown(area(), turn({ revision: C }))).toEqual(REGION)
    expect(askedAreaShown(area(), turn({ revision: B }))).toBeNull()
    expect(askedAreaShown(area(), turn({ revision: C }))).toEqual(REGION)
  })

  it('by when it was asked where the view knew no Fassung, as the letters of an answer are', () => {
    const unknown = area({ drawnOn: null })
    expect(askedAreaShown(unknown, turn({ revision: C }))).toEqual(REGION)
    expect(askedAreaShown(unknown, turn({ revision: B }))).toBeNull()
    expect(askedAreaShown(unknown, turn({ revision: null }))).toEqual(REGION)
  })

  it("beside its own answer's letters, also once someone wrote below them", () => {
    expect(askedAreaShown(area(), turn({ messages: said('q-1', 'a-1'), answer: 'a-1' }))).toEqual(REGION)
    expect(askedAreaShown(area(), turn({ messages: said('q-1', 'a-1', 'note-1'), answer: 'a-1' }))).toEqual(REGION)
  })

  it("while its answer streams, beside no letters or the previous answer's still on the plan", () => {
    expect(askedAreaShown(area(), turn({ messages: said('q-1') }))).toEqual(REGION)
    expect(askedAreaShown(area(), turn({ messages: said('q-0', 'a-0', 'q-1'), answer: 'a-0' }))).toEqual(REGION)
  })

  it("never beside the answer to a colleague's later question in a shared conversation, nor while that one streams", () => {
    expect(askedAreaShown(area(), turn({ messages: said('q-1', 'a-1', 'q-2', 'a-2'), answer: 'a-2' }))).toBeNull()
    expect(askedAreaShown(area(), turn({ messages: said('q-1', 'a-1', 'q-2', 'a-2'), answer: null }))).toBeNull()
    expect(askedAreaShown(area(), turn({ messages: said('q-1', 'a-1', 'q-2'), answer: null }))).toBeNull()
    expect(askedAreaShown(area(), turn({ messages: said('q-1', 'a-1', 'q-2'), answer: 'a-1' }))).toEqual(REGION)
  })

  it('not beside an older answer picked, but beside its own when the picked one has no places on this plan', () => {
    const asked = said('q-0', 'a-0', 'q-1', 'a-1')
    expect(askedAreaShown(area(), turn({ messages: asked, answer: 'a-0', picked: 'a-0' }))).toBeNull()
    expect(askedAreaShown(area(), turn({ messages: asked, answer: 'a-1', picked: 'a-0' }))).toEqual(REGION)
    expect(askedAreaShown(area(), turn({ messages: asked, answer: null, picked: 'a-0' }))).toEqual(REGION)
  })

  it('not in a conversation that does not hold its question', () => {
    expect(askedAreaShown(area(), turn({ messages: said('q-9', 'a-9'), answer: 'a-9' }))).toBeNull()
    expect(askedAreaShown(area(), turn({ messages: said('q-9') }))).toBeNull()
  })
})
