import { create } from 'zustand'

/** Which sources of an answer someone points at, in its text or among its sources. */
interface SourceLightState {
  lit: { answer: string; numbers: readonly number[] } | null
}

const useSourceLight = create<SourceLightState>(() => ({ lit: null }))

export const lightSources = (answer: string, numbers: readonly number[], on: boolean): void =>
  useSourceLight.setState(({ lit }) => {
    if (on) return { lit: { answer, numbers } }
    return lit?.answer === answer && lit.numbers.join() === numbers.join() ? { lit: null } : {}
  })

export const useIsSourceLit = (answer: string | undefined, numbers: readonly number[]): boolean =>
  useSourceLight(({ lit }) => lit !== null && lit.answer === answer && numbers.some((number) => lit.numbers.includes(number)))

/** The same quiet ring on a number and on the source it names. */
export const LIT_RING = 'data-lit:shadow-[0_0_0_1px_color-mix(in_oklch,var(--foreground)_40%,transparent)]'
