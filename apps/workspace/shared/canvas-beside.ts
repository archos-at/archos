export interface CanvasBeside {
  documentId: string
  fileName: string
  stepBack: () => boolean
}

let beside: CanvasBeside | null = null

export const registerCanvasBeside = (next: CanvasBeside): (() => void) => {
  beside = next
  return () => {
    if (beside === next) beside = null
  }
}

export const canvasBeside = (): CanvasBeside | null => beside

export const canvasStepBack = (): boolean => beside?.stepBack() ?? false
