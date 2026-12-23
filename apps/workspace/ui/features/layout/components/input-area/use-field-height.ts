import { useLayoutEffect, type RefObject } from 'react'
import { FIELD_SIZING_CONTENT, TEXTAREA_MAX_HEIGHT_PX } from './composer-helpers'

export function useFieldHeight(fieldRef: RefObject<HTMLTextAreaElement | null>, text: string, visible: boolean): void {
  useLayoutEffect(() => {
    const field = fieldRef.current
    if (FIELD_SIZING_CONTENT || !field || !visible) return
    field.style.height = 'auto'
    field.style.height = `${Math.min(field.scrollHeight, TEXTAREA_MAX_HEIGHT_PX)}px`
  }, [fieldRef, text, visible])
}
