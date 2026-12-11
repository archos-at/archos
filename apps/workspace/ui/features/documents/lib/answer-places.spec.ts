/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { answerDocumentOf, answerOnPlan, firstSpot, shownAnswer } from './answer-places'
import { answerMessage, lookCard, lookItem } from './answer-places.fixtures'

const DOC = 'doc-1'

describe('the places an answer names on a plan', () => {
  it('reads the lettered answer places on the page, a pointer as a small box, and leaves looks and other documents out', () => {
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
    expect(answer?.places[0]).toEqual({ letter: 'A', page: 1, box: [0.2, 0.3, 0.1, 0.05], point: false })
    expect(answer?.places[1]).toMatchObject({ letter: 'B', page: 2, point: true })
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
    expect(answer?.rings).toEqual([
      { page: 1, box: [0.1, 0.1, 0.02, 0.02], unsure: false },
      { page: 1, box: [0.4, 0.4, 0.02, 0.02], unsure: true },
    ])
    expect(firstSpot(answer!)).toEqual({ page: 1, box: [0.1, 0.1, 0.02, 0.02], unsure: false })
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

  it('knows the document an answer names a place on, for „As annotation"', () => {
    expect(answerDocumentOf({ cards: [lookCard(DOC, [lookItem({ origin: 'answer', region: [0.1, 0.1, 0.1, 0.1] })])] })).toBe(DOC)
    expect(answerDocumentOf({ cards: [lookCard(DOC, [lookItem({ origin: 'look' })])] })).toBeNull()
    expect(answerDocumentOf({ cards: undefined })).toBeNull()
  })
})
