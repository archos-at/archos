'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadModelView } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useCadClient } from '../hooks/client-context'
import { useCopyStanding } from '../hooks/use-copy-standing'
import { useLiveResource } from '../hooks/use-live-resource'
import { A_NEW_MODEL, NOT_SHARED, useModelLink, type ModelLink } from '../hooks/use-model-link'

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
    <div className="flex w-full flex-col gap-2" role="group" aria-label={t('sharing.sameTitle')} data-testid="cad-same-model">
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

/** For a linked model without its person's answer: nothing is sent until they give one, and nobody is asked where the project has switched it off. */
export function ShareOpenModel({
  model,
  onAnswered,
  question,
  declines = true,
}: {
  model: CadModelView
  onAnswered: () => unknown
  question?: string
  declines?: boolean
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const client = useCadClient()
  const link = useModelLink(model, onAnswered, true)
  const projectId = model.linkedProjectId
  const { data, problem, reload } = useLiveResource(projectId, (signal) => client.models(projectId as string, signal))
  useEffect(() => void reload(), [reload])
  if (link.question) return <SameModelChoice link={link} />
  if (data === null && problem === null) return null
  const copying = data?.find((one) => one.id === model.linkedModelId)?.standing.copying
  const name = model.projectName || t('connect.untitled')
  if (copying?.kind === 'paused') {
    return (
      <p className="min-w-40 flex-1 text-pretty [overflow-wrap:anywhere]" data-testid="cad-copying-paused-there">
        {copying.by ? t('sharing.pausedThereBy', { model: name, person: copying.by }) : t('sharing.pausedThere', { model: name })}
      </p>
    )
  }
  return (
    <>
    {question && <p className="min-w-40 flex-1 text-pretty [overflow-wrap:anywhere]">{question}</p>}
    <div className="flex flex-wrap items-center gap-2">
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
      {declines && (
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
      )}
      {link.problem && <p className="text-destructive w-full text-sm">{t(`problems.${link.problem}`)}</p>}
    </div>
    </>
  )
}
