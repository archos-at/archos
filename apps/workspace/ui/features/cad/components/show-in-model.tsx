'use client'

import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useShowElement, useShownStore } from '../hooks/shown-element'
import { HighlightToggle } from './highlight-toggle'

/** Shows every element of a change in the CAD program. */
export function ShowInModel({
  projectId,
  changeId,
  guids,
}: {
  projectId: string
  changeId: string
  guids: readonly string[]
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { key, state, problem } = useShownStore()
  const { show, clear } = useShowElement(projectId)
  const mine = key?.startsWith(`${changeId}:`) ?? false
  const failed = mine && state === 'failed'
  const active = mine && !failed
  if (guids.length === 0) return null
  return (
    <HighlightToggle
      active={active}
      problem={failed ? (problem ?? 'internal') : null}
      note={active ? t(`shown.${state}`) : null}
      onToggle={() => (active ? clear() : show({ key: `${changeId}:all`, guids }))}
      dataAttr="cad-change-show-all"
      state={mine ? state : 'rest'}
    />
  )
}
