import { create } from 'zustand'

export interface PointedChange {
  comparison: string
  /** Null steps back to the whole sheet. */
  number: number | null
  stamp: number
}

interface ComparedOnPlanState {
  picked: string | null
  /** The comparison a reader took off the plan. */
  dismissed: string | null
  pointed: PointedChange | null
  hovered: { comparison: string; number: number } | null
  /** Documents on screen, by the comparison each of them draws. */
  drawnOn: Readonly<Record<string, string>>
}

export const useComparedOnPlan = create<ComparedOnPlanState>(() => ({
  picked: null,
  dismissed: null,
  pointed: null,
  hovered: null,
  drawnOn: {},
}))

let issued = 0

export function pointChange(comparison: string, number: number | null): void {
  issued += 1
  useComparedOnPlan.setState({ picked: comparison, dismissed: null, pointed: { comparison, number, stamp: issued } })
}

export const hoverChange = (comparison: string, number: number, on: boolean): void =>
  useComparedOnPlan.setState((state) => {
    if (on) return { hovered: { comparison, number } }
    return state.hovered?.comparison === comparison && state.hovered.number === number ? { hovered: null } : state
  })

export const takeComparisonOff = (comparison: string): void =>
  useComparedOnPlan.setState({ picked: null, dismissed: comparison, pointed: null, hovered: null })

export function drawComparisonOn(documentId: string, comparison: string): () => void {
  useComparedOnPlan.setState((state) => ({ drawnOn: { ...state.drawnOn, [documentId]: comparison } }))
  return () =>
    useComparedOnPlan.setState((state) => {
      if (state.drawnOn[documentId] !== comparison) return state
      const drawnOn = { ...state.drawnOn }
      delete drawnOn[documentId]
      return { drawnOn, pointed: null, hovered: null }
    })
}

/** Whether the chat sent its reader to this document to see a comparison there. */
export const useIsComparisonSentTo = (documentId: string): boolean =>
  useComparedOnPlan(({ pointed, picked }) => pointed !== null && picked !== null && picked.split(':')[1] === documentId)

export interface LookedAtChange {
  /** The change someone opened; it stays until another is opened. */
  pressed: number | null
  /** The change the pointer or the keys are on. */
  hovered: number | null
}

export function useLookedAtChange(comparison: string): LookedAtChange {
  const pressed = useComparedOnPlan(({ pointed }) => (pointed?.comparison === comparison ? pointed.number : null))
  const hovered = useComparedOnPlan((state) => (state.hovered?.comparison === comparison ? state.hovered.number : null))
  return { pressed, hovered }
}
