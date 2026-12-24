'use client'

import { useEffect, useRef, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useShowElement, useShownStore } from '../hooks/shown-element'
import { HighlightToggle } from './highlight-toggle'
import type { StoryView } from './story-picture'

const WINDOWS = { plan: 'plan', space: '3d' } as const

/** Shows every element of a change in the CAD program. */
export function ShowInModel({
  projectId,
  changeId,
  guids,
  view,
}: {
  projectId: string
  changeId: string
  guids: readonly string[]
  /** The picture the person looks at: the CAD program opens the same view. */
  view?: StoryView
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { key, state, problem } = useShownStore()
  const { show, clear, removeColors } = useShowElement(projectId)
  const mine = key?.startsWith(`${changeId}:`) ?? false
  const failed = mine && state === 'failed'
  const active = mine && !failed
  const all = `${changeId}:all`
  const painted = useRef(guids)
  useEffect(() => {
    if (painted.current === guids) return
    painted.current = guids
    if (useShownStore.getState().key !== all) return
    if (guids.length > 0) show({ key: all, guids }, { zoom: false })
    else removeColors()
  }, [all, removeColors, guids, show])
  if (guids.length === 0) return null
  return (
    <HighlightToggle
      active={active}
      problem={failed ? (problem ?? 'internal') : null}
      note={active ? t(`shown.${state}`) : null}
      onToggle={() =>
        active ? clear() : show({ key: all, guids }, { zoom: true, window: view && WINDOWS[view] })
      }
      label={view ? t('shown.inProgram') : undefined}
      dataAttr="cad-change-show-all"
      state={mine ? state : 'rest'}
    />
  )
}
