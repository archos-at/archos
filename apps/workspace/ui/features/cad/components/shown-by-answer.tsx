'use client'

import { useMemo, useState, type JSX, type ReactNode } from 'react'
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
import { sameElement } from '../lib/plan-labels'
import type { StoryPlan } from '../lib/plan-shapes'
import { HighlightButton } from './highlight-button'
import type { PlanElement } from './plan-presses'
import { StoryPicture } from './story-picture'

/** The elements an answer highlighted in the CAD program, to show again. */
export function ShownByAnswer({ projectId, answerId }: { projectId: string; answerId: string }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const client = useCadClient()
  const words = useElementWords()
  const { data, problem: unread, reload, replace } = useLiveResource(`${projectId}:${answerId}`, (signal) =>
    client.shown(projectId, answerId, signal)
  )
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
  const showAgain = async (): Promise<void> => {
    setProblem(null)
    replace({ ...data, showing: true })
    useShownStore.setState({ key: null, state: 'shown', problem: null })
    try {
      await client.show(projectId, { mode: 'highlight', zoom: true, groups: [], again: answerId })
    } catch (error) {
      setProblem(problemOf(error))
      replace(data)
    }
  }
  const { plan } = data
  const elements = t('change.elements', { count: data.elements, shown: formatCount(data.elements, locale) })
  const unseen = data.paintedNothing && plan ? t('shown.where', { elements, plan: words.plan(plan) }) : elements
  const isDrawn = plan !== null && plan !== undefined && plan.shapes.length > 0
  const toggleButton = (
    <HighlightButton
      problem={problem}
      note={standing ? t('shown.byAnswer', { elements }) : unseen}
      onShow={() => void showAgain()}
      dataAttr="cad-answer-show-again"
      state={standing ? 'shown' : 'rest'}
      quiet={isDrawn}
    />
  )
  if (!plan || !isDrawn) return toggleButton
  return (
    <div className="max-w-[26rem] min-w-0">
      <PressablePicture projectId={projectId} answerId={answerId} plan={plan} action={toggleButton} />
    </div>
  )
}

/** Pressing an element shows it alone in the CAD program; pressing it again ends that. */
function PressablePicture({
  projectId,
  answerId,
  plan,
  action,
}: {
  projectId: string
  answerId: string
  plan: StoryPlan
  action: ReactNode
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
        plan.shapes.flatMap(({ guid, name, type, role }): [string, PlanElement][] => {
          if (!guid || role === 'context') return []
          const element = sameElement(guid)
          return [[element, { guid, name: name ?? words.place(type, null), ticked: element === shown }]]
        })
      ),
    [plan, shown, words]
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
      action={() => action}
      label={words.plan(plan)}
      toneOf={({ role }) => (role === 'context' ? null : 'changes')}
      elements={elements}
      pointed={pointed}
      onRest={setResting}
      onToggle={(guid) => toggle({ key: `${answerId}:${sameElement(guid)}`, guids: [guid] })}
    >
      <span className={cn('min-w-0 text-center [overflow-wrap:anywhere]', named && 'text-foreground')}>
        {named?.name ?? (elements.size > 0 ? t('shown.pressOne') : null)}
      </span>
    </StoryPicture>
  )
}
