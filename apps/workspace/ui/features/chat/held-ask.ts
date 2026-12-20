import { useEffect, useRef } from 'react'
import { askFrameOn } from './ask-frame'
import { registerCanvasFocusProvider, type CanvasFocus } from './lib/canvas-bridge'

export type AskedDocument = Pick<CanvasFocus, 'documentId' | 'fileName' | 'versionId' | 'versionState' | 'shelf'>

export function heldAskFocusOf(document: AskedDocument): CanvasFocus | null {
  const frame = askFrameOn(document.documentId)
  if (!frame || 'region' in frame) return null
  const held = 'element' in frame ? { element: frame.element } : { passage: frame.passage }
  return { ...document, region: null, ...held, replyInThread: false }
}

export function useHeldAskFocus(document: AskedDocument, chatHosted: boolean): void {
  const latest = useRef(document)
  useEffect(() => {
    latest.current = document
  })
  useEffect(() => (chatHosted ? registerCanvasFocusProvider(() => heldAskFocusOf(latest.current)) : undefined), [chatHosted])
}
