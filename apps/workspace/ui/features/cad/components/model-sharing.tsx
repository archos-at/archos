'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { isSentHere, type CadSharedModelView } from '@/lib/cad/states/state-wire'
import type { CadModelView } from '@/lib/cad/wire'
import { formatMomentNamingToday } from '@/lib/format'
import { cn } from '@/lib/utils'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useCadClient } from '../hooks/client-context'
import { useCopyStanding } from '../hooks/use-copy-standing'
import { useLiveResource } from '../hooks/use-live-resource'
import { A_NEW_MODEL, NOT_SHARED, useModelLink, type ModelLink } from '../hooks/use-model-link'
import { problemOf, type CadProblem } from '../lib/client'
import { CopySwitch } from './copy-switch'
import { MODEL_CONTENT } from '@/lib/analytics/posthog-config'

export function useOfficeCopies(): boolean | null {
  const client = useCadClient()
  const [copies, setCopies] = useState<boolean | null>(null)
  useEffect(() => {
    const left = new AbortController()
    client.sharingOn(left.signal).then(setCopies, () => undefined)
    return () => left.abort()
  }, [client])
  return copies
}

/** Before a model is linked: what comes after the project, and nothing chosen for the person. */
export function CopyingAfterLink({ model, className }: { model: string; className?: string }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const copies = useOfficeCopies()
  if (copies === null) return null
  return (
    <p className={cn('text-muted-foreground text-sm text-pretty', className)} data-testid="cad-copying-after-link">
      {t(copies ? 'link.copyingAsked' : 'link.copyingOff', { model })}
    </p>
  )
}

/** The project holds models already: is this one of them under another name, or one more? */
export function SameModelChoice({ link }: { link: ModelLink }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const wordsOf = useCopyStanding()
  if (!link.question) return null
  return (
    <div className="flex w-full flex-col gap-2" role="group" aria-label={t('sharing.sameTitle')} data-testid="cad-same-model" {...MODEL_CONTENT}>
      <p className="text-sm font-medium">{t('sharing.sameTitle')}</p>
      <p className="text-muted-foreground text-sm text-pretty">{t('sharing.sameBody')}</p>
      <ul className="flex flex-col gap-1.5">
        {link.question.models.map((model) => (
          <li key={model.id}>
            <Choice link={link} mark={model.id} onPress={() => link.answer(model.id)}>
              <span className="min-w-0 [overflow-wrap:anywhere]">{t('sharing.same', { model: model.name })}</span>
              {model.standing.newest && <span className="text-meta text-muted-foreground">{wordsOf(model.standing).version}</span>}
            </Choice>
          </li>
        ))}
        <li>
          <Choice link={link} mark={A_NEW_MODEL} onPress={() => link.answer(null)}>
            {t('sharing.another')}
          </Choice>
        </li>
      </ul>
    </div>
  )
}

function Choice({
  link,
  mark,
  onPress,
  children,
}: {
  link: ModelLink
  mark: string
  onPress: () => Promise<void>
  children: ReactNode
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const mine = link.busy === mark
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="h-auto min-h-9 w-full justify-start gap-2 whitespace-normal py-1.5 text-left"
      aria-busy={mine || undefined}
      aria-disabled={link.busy !== null || undefined}
      onClick={() => void onPress()}
      data-attr="cad-same-model-choice"
    >
      <span className="flex min-w-0 flex-1 flex-col">{children}</span>
      {mine && <Spinner size="sm" label={t('link.linking')} />}
    </Button>
  )
}

/** For a linked model without its person's answer: nothing is sent from here until they give one, the question says where another computer copies it already, and nobody is asked where the project has switched it off. */
export function ShareOpenModel({
  model,
  onAnswered,
  asks = false,
  asSwitch = false,
}: {
  model: CadModelView
  onAnswered: () => unknown
  asks?: boolean
  asSwitch?: boolean
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const client = useCadClient()
  const link = useModelLink(model, onAnswered, true)
  const projectId = model.linkedProjectId
  const { data, problem, reload } = useLiveResource(projectId, (signal) => client.models(projectId as string, signal))
  useEffect(() => void reload(), [reload])
  if (link.question) return <SameModelChoice link={link} />
  if (data === null && problem === null) return null
  const copying = data?.find((one) => one.id === model.linkedModelId)?.standing.copying
  const name = model.projectName || t('connect.untitled')
  const question = !asks
    ? null
    : copying?.kind === 'on'
      ? t('sharing.asksCopied', { model: name, project: model.linkedProjectName ?? '', time: formatMomentNamingToday(copying.since, locale) })
      : t('sharing.asks', { model: name })
  if (copying?.kind === 'paused') {
    return (
      <p className="min-w-40 flex-1 text-pretty [overflow-wrap:anywhere]" data-testid="cad-copying-paused-there">
        {copying.by ? t('sharing.pausedThereBy', { model: name, person: copying.by }) : t('sharing.pausedThere', { model: name })}
      </p>
    )
  }
  const problemLine = link.problem && <p className="text-destructive w-full text-sm">{t(`problems.${link.problem}`)}</p>
  if (asSwitch) {
    const copy = async (on: boolean): Promise<void> => {
      if (on && projectId) await link.linkTo(projectId, () => Promise.resolve(projectId))
    }
    return (
      <div className="flex flex-col gap-1">
        <CopySwitch model={name} project={model.linkedProjectName ?? undefined} on={false} onChange={copy} />
        {problemLine}
      </div>
    )
  }
  return (
    <>
    {question && <p className="arrives min-w-40 flex-1 text-pretty [overflow-wrap:anywhere]">{question}</p>}
    <div className="arrives flex flex-wrap items-center gap-2">
      <BusyButton
        type="button"
        size="sm"
        variant="secondary"
        busy={link.busy !== null && link.busy !== NOT_SHARED}
        blocked={link.busy === NOT_SHARED}
        busyLabel={t('sharing.share')}
        onClick={() => void (projectId && link.linkTo(projectId, () => Promise.resolve(projectId)))}
        data-attr="cad-model-share"
      >
        {t('sharing.share')}
      </BusyButton>
      <BusyButton
        type="button"
        size="sm"
        variant="secondary"
        busy={link.busy === NOT_SHARED}
        blocked={link.busy !== null && link.busy !== NOT_SHARED}
        busyLabel={t('sharing.decline')}
        onClick={() => void link.keepToMyself()}
        data-attr="cad-model-share-decline"
      >
        {t('sharing.decline')}
      </BusyButton>
      {problemLine}
    </div>
    </>
  )
}

export interface CopiedHere {
  projectId: string
  shared: CadSharedModelView
  replace: (models: CadSharedModelView[]) => void
}

export function useCopiedHere(model: CadModelView | null): CopiedHere | null {
  const client = useCadClient()
  const projectId = model?.linkedProjectId ?? null
  const { data, replace } = useLiveResource(projectId, (signal) => client.models(projectId as string, signal))
  const shared = data?.find((one) => one.id === model?.linkedModelId)
  return projectId && shared && isSentHere(shared.standing.copying) ? { projectId, shared, replace } : null
}

export function CopiedOpenModel({ model, copied, onRead }: { model: CadModelView; copied: CopiedHere; onRead: () => void }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const client = useCadClient()
  const wordsOf = useCopyStanding()
  const [problem, setProblem] = useState<CadProblem | null>(null)
  const { projectId, shared, replace } = copied
  const { copying } = shared.standing
  const name = model.projectName || t('connect.untitled')
  const words = wordsOf(shared.standing)
  const lead =
    copying.kind === 'on'
      ? t('sharing.copiedThere', { model: name, project: model.linkedProjectName ?? '', time: formatMomentNamingToday(copying.since, locale) })
      : words.since

  const copy = async (on: boolean): Promise<void> => {
    setProblem(null)
    try {
      replace(await client.pause(projectId, shared.id, !on))
    } catch (error) {
      setProblem(problemOf(error))
    }
  }

  return (
    <>
      <p className="min-w-40 flex-1 text-pretty [overflow-wrap:anywhere]" data-testid="cad-copied-there" data-copying={copying.kind}>
        {lead} {words.version}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <CopySwitch model={name} project={model.linkedProjectName ?? undefined} on={copying.kind === 'on'} onChange={copy} />
        <Button type="button" size="sm" variant="secondary" onClick={onRead} data-attr="cad-copied-read">
          {t('sharing.read')}
        </Button>
      </div>
      {problem && <p className="text-destructive w-full text-sm">{t(`problems.${problem}`)}</p>}
    </>
  )
}
