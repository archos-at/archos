'use client'

import { useState, type JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatCount } from '@/lib/format'
import { problemOf, type CadProblem } from '../lib/client'
import { useCadClient } from '../hooks/client-context'
import { useElementWords } from '../hooks/use-element-words'
import { useShownStore } from '../hooks/shown-element'
import { useCadEvents } from '../hooks/use-cad-events'
import { useLiveResource } from '../hooks/use-live-resource'
import type { CadShownView } from '@/lib/cad/wire'
import type { StoryPlan as Plan } from '../lib/plan-shapes'
import { HighlightToggle } from './highlight-toggle'
import { StoryPlan } from './story-plan'

type ShownWithPlan = CadShownView & { plan?: Plan | null }

/** The elements an answer highlighted in the CAD program: end the highlight, or show it again. */
export function ShownByAnswer({ projectId, answerId }: { projectId: string; answerId: string }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const words = useElementWords()
  const client = useCadClient()
  const { data, problem: unread, reload, replace } = useLiveResource(`${projectId}:${answerId}`, (signal) =>
    client.shown(projectId, answerId, signal)
  )
  const [problem, setProblem] = useState<CadProblem | null>(null)
  useCadEvents(
    (event) => {
      if (event.kind === 'cad.shown' || event.kind === 'cad.connection') void reload()
    },
    () => void reload()
  )

  if (!data) return unread ? null : <div className="min-h-8" aria-hidden />
  if (data.elements === 0) return null

  const toggle = async (): Promise<void> => {
    const showing = !data.showing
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
  const { plan } = data as ShownWithPlan
  const elements = t('change.elements', { count: data.elements, shown: formatCount(data.elements, locale) })
  const toggleButton = (
    <HighlightToggle
      active={data.showing}
      problem={problem}
      note={data.showing ? t('shown.byAnswer', { elements }) : elements}
      onToggle={() => void toggle()}
      dataAttr="cad-answer-show-again"
      state={data.showing ? 'shown' : 'rest'}
    />
  )
  if (!plan || plan.shapes.length === 0) return toggleButton
  return (
    <div className="flex max-w-[26rem] min-w-0 flex-col gap-2">
      <StoryPlan
        plan={plan}
        label={words.plan(plan)}
        toneOf={({ role }) => (role === 'context' ? null : 'changes')}
      />
      {toggleButton}
    </div>
  )
}
