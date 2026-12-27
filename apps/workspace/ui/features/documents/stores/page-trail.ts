import { create } from 'zustand'
import type { FileItem } from '../file-types'
import { useFilePreviewStore, type FilePreviewContext, type FilePreviewMode } from './file-preview-store'

export interface TrailStep {
  readonly from: FileItem
  readonly title: string
  readonly to: string
  readonly top: number
  readonly address: string
  readonly mode: FilePreviewMode
  readonly context: FilePreviewContext
}

interface Standing {
  readonly id: string
  readonly top: () => number
}

interface PageTrail {
  readonly steps: readonly TrailStep[]
  readonly behind: number
  readonly returnTo: { readonly id: string; readonly top: number } | null
  readonly awaited: string | null
  readonly standing: Standing | null
}

type Way = Pick<PageTrail, 'steps' | 'behind' | 'returnTo'>

const NOWHERE: Way = { steps: [], behind: 0, returnTo: null }

export const usePageTrail = create<PageTrail>(() => ({ ...NOWHERE, awaited: null, standing: null }))

export function afterFollowing({ steps, behind }: Way, step: TrailStep): Way {
  const walked = steps.slice(0, behind)
  while (walked.length > 0 && walked.at(-1)?.to !== step.from.id) walked.pop()
  return { steps: [...walked, step], behind: walked.length + 1, returnTo: null }
}

export function afterArriving(way: Way, id: string): Way {
  const { steps, behind } = way
  if (steps[behind - 1]?.to === id) return way
  const back = steps.slice(0, behind).findLastIndex(({ from }) => from.id === id)
  if (back !== -1) return { steps, behind: back, returnTo: { id, top: steps[back]?.top ?? 0 } }
  if (steps[behind]?.from.id === id) return way
  const forward = steps.findIndex(({ to }, at) => at >= behind && to === id)
  return forward === -1 ? NOWHERE : { steps, behind: forward + 1, returnTo: null }
}

export const stepBefore = ({ steps, behind }: Pick<Way, 'steps' | 'behind'>, id: string | null): TrailStep | null => {
  const step = steps[behind - 1]
  return step && step.to === id ? step : null
}

export function linkFollowed(from: FileItem, title: string, to: string): void {
  const { mode, context } = useFilePreviewStore.getState()
  const address = `${window.location.pathname}${window.location.search}`
  usePageTrail.setState((trail) => {
    const top = trail.standing?.id === from.id ? trail.standing.top() : 0
    return { ...afterFollowing(trail, { from, title, to, top, address, mode, context }), awaited: to }
  })
}

export const nothingAwaited = (): void => usePageTrail.setState({ awaited: null })

export const forgetTrail = (): void => usePageTrail.setState({ ...NOWHERE, awaited: null })

export function standOn(id: string, top: () => number): () => void {
  const standing: Standing = { id, top }
  usePageTrail.setState({ standing })
  return () => usePageTrail.setState((trail) => (trail.standing === standing ? { standing: null } : trail))
}

export const followPages = (): (() => void) =>
  useFilePreviewStore.subscribe(({ file }, { file: before }) => {
    if (file && file.id !== before?.id) usePageTrail.setState((trail) => ({ ...afterArriving(trail, file.id), awaited: null }))
  })
