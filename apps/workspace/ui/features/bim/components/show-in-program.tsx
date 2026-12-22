'use client'

import { useState, type JSX } from 'react'
import { Focus, X } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { useElementsInProgram, type ElementsInProgram } from '@/features/cad'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import type { AnnotationView } from '@/lib/annotations/types'
import type { BimViewerElement } from '../lib/model-index'
import { markElements, readViewpoint } from '../lib/viewpoint-client'
import { PillWord } from './model-pill'

const keyOf = (globalIds: readonly string[]): string => `ifc:${globalIds.join(',')}`

/** The pill's word for the elements it is about, and above the pill why they are not to be seen there. */
export function PillShow({ globalIds }: { globalIds: readonly string[] }): JSX.Element | null {
  const here = useElementsInProgram()(keyOf(globalIds), globalIds)
  return here && <PillWord label={here.label} data-attr="model-show-in-program" onClick={here.press} />
}

export function PillNote({ globalIds }: { globalIds: readonly string[] }): JSX.Element {
  const here = useElementsInProgram()(keyOf(globalIds), globalIds)
  return (
    <p
      role="status"
      data-testid="model-show-note"
      className="bg-foreground text-background rounded-control absolute bottom-28 left-1/2 z-30 w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 px-2.5 py-1.5 text-xs shadow-md empty:hidden"
    >
      {here?.note}
    </p>
  )
}

/** Puts the press after what the menu says of the element itself. */
export function useMenuWithShow(): (entries: ActionMenuEntry[], element: BimViewerElement | null) => ActionMenuEntry[] {
  const inProgram = useElementsInProgram()
  return (entries, element) => {
    const here = element && inProgram(keyOf([element.globalId]), [element.globalId])
    const end = entries.findIndex((entry) => entry.type === 'separator')
    if (!here || end < 1) return entries
    return entries.toSpliced(end, 0, {
      type: 'item',
      id: 'show-in-program',
      label: here.label,
      icon: here.active ? X : Focus,
      onSelect: here.press,
    })
  }
}

export function ShowLink({ globalIds, className }: { globalIds: readonly string[]; className?: string }): JSX.Element | null {
  const here = useElementsInProgram()(keyOf(globalIds), globalIds)
  if (!here) return null
  return (
    <>
      <span aria-hidden>· </span>
      <button type="button" className={className} onClick={here.press} data-attr="model-check-show-in-program">
        {here.label}
      </button>
      <span role="status" className="text-muted-foreground font-normal empty:hidden">
        {here.note}
      </span>
    </>
  )
}

/** Shows what a mark is about in the CAD program; its elements are read at the press. */
export function useMarkInProgram(
  documentId: string,
  mark: Pick<AnnotationView, 'id' | 'viewpoint'>
): (ElementsInProgram & { unread: boolean }) | null {
  const inProgram = useElementsInProgram()
  const [globalIds, setGlobalIds] = useState<string[] | null>(null)
  const [unread, setUnread] = useState(false)
  const key = `mark:${mark.id}`
  const here = inProgram(key, globalIds ?? [mark.id])
  if (!here || !mark.viewpoint?.selectionCount) return null
  const press = async (): Promise<void> => {
    if (here.active || globalIds) return here.press()
    setUnread(false)
    try {
      const found = markElements(await readViewpoint(documentId, mark.id, mark.viewpoint?.id))
      setGlobalIds(found)
      inProgram(key, found)?.press()
    } catch {
      setUnread(true)
    }
  }
  return { ...here, unread, press: () => void press() }
}

export function ShowMark({ documentId, mark }: { documentId: string; mark: AnnotationView }): JSX.Element | null {
  const t = useTranslations(bimCopy)
  const here = useMarkInProgram(documentId, mark)
  if (!here) return null
  const Icon = here.active ? X : Focus
  return (
    <>
      <Button type="button" variant="secondary" size="sm" className="ml-auto gap-1.5" data-attr="model-mark-show-in-program" onClick={here.press}>
        <Icon className="size-3.5" aria-hidden />
        {here.label}
      </Button>
      <p role="status" className="text-muted-foreground basis-full text-xs empty:hidden">
        {here.unread ? t('marks.notice.jumpFailed') : here.note}
      </p>
    </>
  )
}
