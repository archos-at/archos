import { useEffect, useRef } from 'react'
import { askFrameOn } from './ask-frame'
import { registerCanvasFocusProvider, type CanvasFocus } from './lib/canvas-bridge'

export type AskedDocument = Pick<CanvasFocus, 'documentId' | 'fileName' | 'versionId' | 'versionState' | 'shelf'>

export function elementFocusOf(document: AskedDocument): CanvasFocus | null {
  const frame = askFrameOn(document.documentId)
  if (!frame || !('element' in frame)) return null
  return { ...document, region: null, element: frame.element, replyInThread: false }
}

export function useElementAskFocus(document: AskedDocument, chatHosted: boolean): void {
  const latest = useRef(document)
  useEffect(() => {
    latest.current = document
  })
  useEffect(() => (chatHosted ? registerCanvasFocusProvider(() => elementFocusOf(latest.current)) : undefined), [chatHosted])
}
