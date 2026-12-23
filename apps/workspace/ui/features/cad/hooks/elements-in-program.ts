'use client'

import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useOpenModel } from './open-model'
import { useShowElement, useShownStore } from './shown-element'

export interface ElementsInProgram {
  active: boolean
  /** What the press does now: show, or end it. */
  label: string
  /** Why nothing is to be seen there; null while all is well. */
  note: string | null
  press: () => void
}

/** Shows elements of a filed model in the open one, by their IFC ids. Null while this project's model is not open. */
export function useElementsInProgram(): (key: string, ifcGlobalIds: readonly string[]) => ElementsInProgram | null {
  const t = useTranslations(cadCopy)
  const open = useOpenModel()
  const model = open?.model ?? null
  const shown = useShownStore()
  const { show, clear } = useShowElement(open?.projectId ?? '', model?.projectKey)
  return (key, ifcGlobalIds) => {
    if (!model || ifcGlobalIds.length === 0) return null
    const mine = shown.key === key
    const active = mine && (shown.state === 'showing' || shown.state === 'shown')
    const note = !mine || active ? null : shown.state === 'failed' ? t(`problems.${shown.problem ?? 'internal'}`) : t(`shown.${shown.state}`)
    return {
      active,
      label: active ? t('shown.end') : t('shown.inProgram'),
      note,
      press: () => (active ? clear() : show({ key, ifcGlobalIds }, { zoom: true, window: '3d' })),
    }
  }
}
