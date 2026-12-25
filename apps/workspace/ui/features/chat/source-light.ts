import { useEffect } from 'react'
import { create } from 'zustand'

/** Which sources of an answer someone points at, in its text or on their cards, and which answers show their cards. */
interface SourceLightState {
  lit: { answer: string; numbers: readonly number[] } | null
  shown: Readonly<Record<string, number>>
}

const useSourceLight = create<SourceLightState>(() => ({ lit: null, shown: {} }))

export const lightSources = (answer: string, numbers: readonly number[], on: boolean): void =>
  useSourceLight.setState(({ lit }) => {
    if (on) return { lit: { answer, numbers } }
    return lit?.answer === answer && lit.numbers.join() === numbers.join() ? { lit: null } : {}
  })

export const useIsSourceLit = (answer: string | undefined, numbers: readonly number[]): boolean =>
  useSourceLight(({ lit }) => lit !== null && lit.answer === answer && numbers.some((number) => lit.numbers.includes(number)))

const countShown = (answer: string, by: 1 | -1): void =>
  useSourceLight.setState(({ shown }) => {
    const { [answer]: held = 0, ...others } = shown
    const count = held + by
    return { shown: count > 0 ? { ...others, [answer]: count } : others }
  })

export function useShowsSourceCards(answer: string, shows: boolean): void {
  useEffect(() => {
    if (!shows) return
    countShown(answer, 1)
    return () => countShown(answer, -1)
  }, [answer, shows])
}

export const useSourceCardsShown = (answer: string | undefined): boolean =>
  useSourceLight(({ shown }) => answer !== undefined && (shown[answer] ?? 0) > 0)
