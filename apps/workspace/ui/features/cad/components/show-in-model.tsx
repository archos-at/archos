'use client'

import { useEffect, useRef, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useShowElement, useShownStore } from '../hooks/shown-element'
import { HighlightToggle } from './highlight-toggle'

/** Shows every element of a change in the CAD program. */
export function ShowInModel({
  projectId,
  changeId,
  guids,
  inSpace = false,
}: {
  projectId: string
  changeId: string
  guids: readonly string[]
  /** Opens the 3D window, where an element is seen whatever story the person has open. */
  inSpace?: boolean
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { key, state, problem } = useShownStore()
  const { show, clear } = useShowElement(projectId)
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
    else clear()
  }, [all, clear, guids, show])
  if (guids.length === 0) return null
  return (
    <HighlightToggle
      active={active}
      problem={failed ? (problem ?? 'internal') : null}
      note={active ? t(`shown.${state}`) : null}
      onToggle={() =>
        active ? clear() : show({ key: all, guids }, { zoom: true, window: inSpace ? '3d' : undefined })
      }
      label={inSpace ? t('shown.inSpace') : undefined}
      dataAttr="cad-change-show-all"
      state={mine ? state : 'rest'}
    />
  )
}
