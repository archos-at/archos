import { create } from 'zustand'

export interface FramedRegion {
  page: number
  x: number
  y: number
  w: number
  h: number
}

export interface DrawnFrame {
  region: FramedRegion
  drawnOn: string | null
}

export interface AskFrame extends DrawnFrame {
  documentId: string
  key: number
}

interface AskFrameState {
  frame: AskFrame | null
}

export const useAskFrame = create<AskFrameState>(() => ({ frame: null }))

let issued = 0

export function holdAskFrame(documentId: string, { region, drawnOn }: DrawnFrame): AskFrame {
  issued += 1
  const frame = { documentId, region, drawnOn, key: issued }
  useAskFrame.setState({ frame })
  return frame
}

export function dropAskFrame(documentId?: string): void {
  const { frame } = useAskFrame.getState()
  if (!frame || (documentId !== undefined && frame.documentId !== documentId)) return
  useAskFrame.setState({ frame: null })
}

export function askFrameOn(documentId: string): AskFrame | null {
  const { frame } = useAskFrame.getState()
  return frame?.documentId === documentId ? frame : null
}

export function takeAskFrame(documentId: string): AskFrame | null {
  const frame = askFrameOn(documentId)
  if (frame) useAskFrame.setState({ frame: null })
  return frame
}
