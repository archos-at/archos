'use client'

import { useMemo, useState, type JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import { problemOf, type CadProblem } from '../lib/client'
import { useCadClient } from '../hooks/client-context'
import { useElementWords } from '../hooks/use-element-words'
import { useShowElement, useShownStore } from '../hooks/shown-element'
import { useCadEvents } from '../hooks/use-cad-events'
import { useLiveResource } from '../hooks/use-live-resource'
import { highlightMovedOn, useMarkMovedOn } from '../hooks/moved-on'
import { sameElement } from '../lib/plan-labels'
import type { StoryPlan } from '../lib/plan-shapes'
import { HighlightToggle } from './highlight-toggle'
import type { PlanElement } from './plan-presses'
import { StoryPicture } from './story-picture'

/** The elements an answer highlighted in the CAD program: end the highlight, or show it again. */
export function ShownByAnswer({ projectId, answerId }: { projectId: string; answerId: string }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const client = useCadClient()
  const { data, problem: unread, reload, replace } = useLiveResource(`${projectId}:${answerId}`, (signal) =>
    client.shown(projectId, answerId, signal)
  )
  useMarkMovedOn('highlights', answerId, data !== null && highlightMovedOn(data))
  const [problem, setProblem] = useState<CadProblem | null>(null)
  const oneAlone = useShownStore(({ key }) => key?.startsWith(`${answerId}:`) ?? false)
  useCadEvents(
    (event) => {
      if (event.kind === 'cad.shown' || event.kind === 'cad.connection') void reload()
    },
    () => void reload()
  )

  if (!data) return unread ? null : <div className="min-h-8" aria-hidden />
  if (data.elements === 0) return null

  const standing = data.showing && !oneAlone
  const toggle = async (): Promise<void> => {
    const showing = !standing
    setProblem(null)
    replace({ ...data, showing })
    useShownStore.setState({ key: null, state: 'shown', problem: null })
    try {
      await client.show(
        projectId,
        showing
          ? { mode: 'highlight', zoom: true, groups: [], again: answerId }
          : { mode: 'clear', zoom: false, groups: [] }
      )
    } catch (error) {
      setProblem(problemOf(error))
      replace(data)
    }
  }
  const { plan } = data
  const elements = t('change.elements', { count: data.elements, shown: formatCount(data.elements, locale) })
  const toggleButton = (
    <HighlightToggle
      active={standing}
      problem={problem}
      note={standing ? t('shown.byAnswer', { elements }) : elements}
      onToggle={() => void toggle()}
      dataAttr="cad-answer-show-again"
      state={standing ? 'shown' : 'rest'}
    />
  )
  if (!plan || plan.shapes.length === 0) return toggleButton
  return (
    <div className="flex max-w-[26rem] min-w-0 flex-col gap-2">
      <PressablePicture projectId={projectId} answerId={answerId} plan={plan} />
      {toggleButton}
    </div>
  )
}

/** Pressing an element shows it alone in the CAD program; pressing it again ends that. */
function PressablePicture({
  projectId,
  answerId,
  plan,
}: {
  projectId: string
  answerId: string
  plan: StoryPlan
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { toggle } = useShowElement(projectId)
  const { key, state } = useShownStore()
  const [resting, setResting] = useState<string | null>(null)
  const shown = key?.startsWith(`${answerId}:`) && state !== 'failed' ? key.slice(answerId.length + 1) : null
  const elements = useMemo(
    () =>
      new Map(
        plan.shapes.flatMap(({ guid, name, role }): [string, PlanElement][] => {
          if (!guid || !name || role === 'context') return []
          const element = sameElement(guid)
          return [[element, { guid, name, ticked: element === shown }]]
        })
      ),
    [plan, shown]
  )
  const pointed = useMemo(
    () => new Set([resting && sameElement(resting), shown].filter((guid) => guid !== null)),
    [resting, shown]
  )
  const named = elements.get(sameElement(resting ?? shown ?? ''))
  return (
    <StoryPicture
      belongsTo={answerId}
      plan={plan}
      label={words.plan(plan)}
      toneOf={({ role }) => (role === 'context' ? null : 'changes')}
      elements={elements}
      pointed={pointed}
      onRest={setResting}
      onToggle={(guid) => toggle({ key: `${answerId}:${sameElement(guid)}`, guids: [guid] })}
    >
      <span className={cn('min-w-0 text-center [overflow-wrap:anywhere]', named && 'text-foreground')}>
        {named?.name ?? t('shown.pressOne')}
      </span>
    </StoryPicture>
  )
}
