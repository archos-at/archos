/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { answerCounts, nextToCheck, pointedAt, answerDocumentOf, answerLetters, answerOnPlan, firstAnswerPlace, firstSpot, shownAnswer, WHOLE_PAGE } from './answer-places'
import { answerMessage, lookCard, lookItem } from './answer-places.fixtures'

const DOC = 'doc-1'
const V2 = 'version-2'
const V3 = 'version-3'
const CURRENT = { versionId: V3, from: new Date('2026-12-01T00:00:00Z'), until: null }

describe('the places an answer names on a plan', () => {
  it('reads the lettered answer places on the page, a pointer with its spot, and leaves looks, images and other documents out', () => {
    const message = answerMessage('m1', [
      lookCard(DOC, [
        lookItem({ origin: 'look', region: [0.1, 0.1, 0.2, 0.2] }),
        lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.3, 0.1, 0.05] }),
        lookItem({ origin: 'answer', letter: 'B', page: 2, scope: 'point', point: [0.5, 0.5] }),
        lookItem({ origin: 'answer', letter: 'C', frame: 'image', region: [0.1, 0.1, 0.1, 0.1] }),
        lookItem({ origin: 'answer', letter: null, region: [0.6, 0.6, 0.1, 0.1] }),
      ]),
      lookCard('doc-2', [lookItem({ origin: 'answer', letter: 'D', region: [0.1, 0.1, 0.1, 0.1] })]),
    ])

    const answer = answerOnPlan(message, DOC)

    expect(answer?.places.map((place) => place.letter)).toEqual(['A', 'B'])
    expect(answer?.places[0]).toEqual({ documentId: DOC, letter: 'A', page: 1, box: [0.2, 0.3, 0.1, 0.05], point: null })
    expect(answer?.places[1]).toMatchObject({ letter: 'B', page: 2, point: [0.5, 0.5] })
    expect(answer?.rings).toEqual([])
  })

  it('rings every place a count found, an unsure one marked, even on a card with no letter', () => {
    const message = answerMessage('m1', [
      lookCard(DOC, [lookItem({ origin: 'look', scope: 'overview' })], [
        { page: 1, rings: [{ region: [0.1, 0.1, 0.02, 0.02], unsure: false }, { region: [0.4, 0.4, 0.02, 0.02], unsure: true }] },
      ]),
    ])

    const answer = answerOnPlan(message, DOC)

    expect(answer?.places).toEqual([])
    expect(answer?.rings).toMatchObject([
      { page: 1, box: [0.1, 0.1, 0.02, 0.02], unsure: false },
      { page: 1, box: [0.4, 0.4, 0.02, 0.02], unsure: true },
    ])
    expect(firstSpot(answer!)).toMatchObject({ page: 1, box: [0.1, 0.1, 0.02, 0.02], unsure: false })
  })

  it('points at one place of a count, at all of them, and from one place to check to the next', () => {
    const ring = (x: number, unsure = false) => ({ region: [x, 0.1, 0.02, 0.02], unsure })
    const cards = [lookCard(DOC, [], [{ page: 1, what: 'Tür', total: 40, unsure: 2, rings: [ring(0.1), ring(0.2, true), ring(0.3, true)] }])]
    const answer = answerOnPlan(answerMessage('m1', cards), DOC)!
    const [count] = answerCounts(cards)

    expect(count).toMatchObject({ what: 'Tür', total: 40, every: { page: 1, documentId: DOC } })
    expect(answer.rings.map(({ position, of }) => [position, of])).toEqual([[1, 40], [1, 2], [2, 2]])
    expect(pointedAt(answer, count.every.letter)?.box).toEqual(WHOLE_PAGE)
    const [first, second] = count.toCheck.map(({ letter }) => letter)
    expect(pointedAt(answer, first)?.box).toEqual([0.2, 0.1, 0.02, 0.02])
    expect(nextToCheck(answer, first)).toBe(second)
    expect(nextToCheck(answer, second)).toBeNull()
    expect(nextToCheck(answer, answer.rings[0].key)).toBeNull()
  })

  it('draws only what was read on the Fassung on screen: by its revision, else by when the answer was given', () => {
    const cards = [
      lookCard(DOC, [
        lookItem({ origin: 'answer', letter: 'A', revision_id: V2, region: [0.1, 0.1, 0.1, 0.1] }),
        lookItem({ origin: 'answer', letter: 'B', revision_id: V3, region: [0.2, 0.2, 0.1, 0.1] }),
        lookItem({ origin: 'answer', letter: 'C', region: [0.3, 0.3, 0.1, 0.1] }),
      ]),
    ]
    const afterUpload = answerMessage('m1', cards, 'assistant', new Date('2026-12-05T00:00:00Z'))
    const beforeUpload = answerMessage('m2', cards, 'assistant', new Date('2026-11-20T00:00:00Z'))

    expect(answerOnPlan(afterUpload, DOC, CURRENT)?.places.map((place) => place.letter)).toEqual(['B', 'C'])
    expect(answerOnPlan(beforeUpload, DOC, CURRENT)?.places.map((place) => place.letter)).toEqual(['B'])
    expect(answerOnPlan(afterUpload, DOC, null)?.places.map((place) => place.letter)).toEqual(['A', 'B', 'C'])
  })

  it('reads the time of an answer a chat restored from the browser keeps as text the same as a fresh one', () => {
    const cards = [lookCard(DOC, [lookItem({ origin: 'answer', letter: 'C', region: [0.3, 0.3, 0.1, 0.1] })])]
    const restored = (at: string) => ({ ...answerMessage('m1', cards), timestamp: at as unknown as Date })

    expect(answerOnPlan(restored('2026-12-05T00:00:00.000Z'), DOC, CURRENT)?.places.map((place) => place.letter)).toEqual(['C'])
    expect(answerOnPlan(restored('2026-11-20T00:00:00.000Z'), DOC, CURRENT)).toBeNull()
  })

  it('rings a count on the Fassung it counted, whenever the answer was given', () => {
    const ring = (x: number) => ({ region: [x, 0.1, 0.02, 0.02], unsure: false })
    const cards = [
      lookCard(DOC, [lookItem({ origin: 'look', scope: 'overview' })], [
        { page: 1, revision_id: V2, rings: [ring(0.1)] },
        { page: 1, revision_id: V3, rings: [ring(0.5)] },
      ]),
    ]
    const beforeUpload = answerMessage('m3', cards, 'assistant', new Date('2026-11-20T00:00:00Z'))

    expect(answerOnPlan(beforeUpload, DOC, CURRENT)?.rings.map((drawn) => drawn.box[0])).toEqual([0.5])
  })

  it('shows the answer a letter was picked in, else the newest answer, and nothing for a question', () => {
    const older = answerMessage('m1', [lookCard(DOC, [lookItem({ origin: 'answer', letter: 'A', region: [0.1, 0.1, 0.1, 0.1] })])])
    const newer = answerMessage('m2', [lookCard(DOC, [lookItem({ origin: 'answer', letter: 'A', region: [0.5, 0.5, 0.1, 0.1] })])])
    const question = answerMessage('m3', [], 'user')

    expect(shownAnswer([older, newer, question], DOC, null)?.messageId).toBe('m2')
    expect(shownAnswer([older, newer], DOC, 'm1')?.messageId).toBe('m1')
    expect(shownAnswer([older, newer], DOC, 'gone')?.messageId).toBe('m2')
    expect(answerOnPlan(question, DOC)).toBeNull()
  })

  it('opens each letter on its own document and Fassung, and leaves a letter with no place out', () => {
    const cards = [
      lookCard(DOC, [lookItem({ origin: 'answer', letter: 'A', revision_id: V2, region: [0.1, 0.1, 0.1, 0.1] })]),
      lookCard('doc-2', [
        lookItem({ origin: 'answer', letter: 'B', page: 3, scope: 'point', point: [0.4, 0.5] }),
        lookItem({ origin: 'look', letter: 'C', region: [0.1, 0.1, 0.1, 0.1] }),
        lookItem({ origin: 'answer', letter: 'D', frame: 'image', region: [0.1, 0.1, 0.1, 0.1] }),
      ]),
    ]
    const letters = answerLetters(cards)

    expect([...letters.keys()]).toEqual(['A', 'B'])
    expect(letters.get('A')).toEqual({
      documentId: DOC,
      documentName: 'plan.pdf',
      revisionId: V2,
      letter: 'A',
      page: 1,
      box: [0.1, 0.1, 0.1, 0.1],
      point: null,
    })
    expect(letters.get('B')).toMatchObject({ documentId: 'doc-2', revisionId: null, page: 3, point: [0.4, 0.5] })
  })

  it('keeps the spots an answer showed as its lettered places when it wrote none, so „im Plan markiert“ stays true', () => {
    const shownOnly = answerMessage('m1', [
      lookCard(DOC, [
        lookItem({ origin: 'look', region: [0.22, 0.48, 0.12, 0.11] }),
        lookItem({ origin: 'reference', label: 'Türöffnung Bad 0.05', region: [0.263, 0.518, 0.017, 0.015] }),
        lookItem({ origin: 'reference', scope: 'point', point: [0.4, 0.4] }),
      ]),
    ])
    const alsoNamed = answerMessage('m2', [
      lookCard(DOC, [
        lookItem({ origin: 'answer', letter: 'A', region: [0.2, 0.2, 0.1, 0.1] }),
        lookItem({ origin: 'reference', label: 'Bad 0.05', region: [0.25, 0.56, 0.09, 0.14] }),
      ]),
    ])

    expect(answerOnPlan(shownOnly, DOC)?.places).toEqual([
      { documentId: DOC, letter: 'A', page: 1, box: [0.263, 0.518, 0.017, 0.015], point: null },
      expect.objectContaining({ letter: 'B', point: [0.4, 0.4] }),
    ])
    expect(answerOnPlan(alsoNamed, DOC)?.places.map((place) => place.letter)).toEqual(['A'])
    expect(answerDocumentOf(shownOnly.cards)).toBe(DOC)
  })

  it('letters the spots an answer showed when the only answer item is the frame the question came with', () => {
    const askedWithFrame = answerMessage('m1', [
      lookCard(DOC, [
        lookItem({ origin: 'answer', region: [0.2, 0.45, 0.15, 0.15] }),
        lookItem({ origin: 'reference', label: 'Türöffnung Bad 0.05', region: [0.263, 0.518, 0.017, 0.015] }),
      ]),
    ])

    expect(answerOnPlan(askedWithFrame, DOC)?.places).toEqual([
      { documentId: DOC, letter: 'A', page: 1, box: [0.263, 0.518, 0.017, 0.015], point: null },
    ])
  })

  it('knows the document an answer names a place on, for „As annotation"', () => {
    expect(answerDocumentOf([lookCard(DOC, [lookItem({ origin: 'answer', region: [0.1, 0.1, 0.1, 0.1] })])])).toBe(DOC)
    expect(answerDocumentOf([lookCard(DOC, [lookItem({ origin: 'look' })])])).toBeNull()
    expect(answerDocumentOf(undefined)).toBeNull()
  })

  it('sets an Anmerkung at the first letter, else at the place the question framed', () => {
    const scope = { documentId: DOC, answeredAt: new Date('2026-12-05T00:00:00Z'), revision: null }
    const framed = lookItem({ origin: 'answer', letter: null, region: [0.6, 0.6, 0.1, 0.1] })
    const lettered = [lookItem({ origin: 'answer', letter: 'B', point: [0.2, 0.2] }), lookItem({ origin: 'answer', letter: 'A', point: [0.3, 0.3] })]
    expect(firstAnswerPlace([lookCard(DOC, [framed, ...lettered])], scope)).toMatchObject({ letter: 'A', point: [0.3, 0.3] })
    expect(firstAnswerPlace([lookCard(DOC, [framed])], scope)).toMatchObject({ letter: null, box: [0.6, 0.6, 0.1, 0.1] })
  })
})
