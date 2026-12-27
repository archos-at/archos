'use client'

import { create } from 'zustand'

export interface KeptOnPage {
  readonly id: string
  readonly title: string
  readonly href: string
}

interface KeptAnswer {
  /** The page made of this answer. */
  readonly saved: KeptOnPage | null
  /** The other pages it was added to. */
  readonly addedTo: readonly KeptOnPage[]
}

interface KeptAnswersState {
  readonly byAnswer: Readonly<Record<string, KeptAnswer>>
  readonly underway: Readonly<Record<string, true>>
}

const NOWHERE: KeptAnswer = { saved: null, addedTo: [] }

const useKeptAnswers = create<KeptAnswersState>()(() => ({ byAnswer: {}, underway: {} }))

const change = (messageId: string, next: (kept: KeptAnswer) => KeptAnswer): void =>
  useKeptAnswers.setState(({ byAnswer }) => ({ byAnswer: { ...byAnswer, [messageId]: next(byAnswer[messageId] ?? NOWHERE) } }))

export const noteSavedAsPage = (messageId: string, page: KeptOnPage): void => change(messageId, (kept) => ({ ...kept, saved: page }))

export const noteAddedToPage = (messageId: string, page: KeptOnPage): void => change(messageId, (kept) => ({ ...kept, addedTo: [...kept.addedTo, page] }))

export const forgetPageOfAnswer = (messageId: string, pageId: string): void =>
  change(messageId, ({ saved, addedTo }) => ({ saved: saved?.id === pageId ? null : saved, addedTo: addedTo.filter(({ id }) => id !== pageId) }))

export const keptOnPages = (messageId: string): KeptAnswer => useKeptAnswers.getState().byAnswer[messageId] ?? NOWHERE

export const useKeptOnPages = (messageId: string | undefined): KeptAnswer => useKeptAnswers(({ byAnswer }) => (messageId ? byAnswer[messageId] : undefined) ?? NOWHERE)

export const useIsBeingKept = (messageId: string | undefined): boolean => useKeptAnswers(({ underway }) => Boolean(messageId && underway[messageId]))

/** Runs one write of an answer at a time: a second press while the first is on its way does nothing. */
export async function keepOnce(messageId: string, write: () => Promise<void>): Promise<void> {
  if (useKeptAnswers.getState().underway[messageId]) return
  useKeptAnswers.setState(({ underway }) => ({ underway: { ...underway, [messageId]: true } }))
  try {
    await write()
  } finally {
    useKeptAnswers.setState(({ underway: { [messageId]: _done, ...underway } }) => ({ underway }))
  }
}

export const resetKeptAnswers = (): void => useKeptAnswers.setState({ byAnswer: {}, underway: {} })
