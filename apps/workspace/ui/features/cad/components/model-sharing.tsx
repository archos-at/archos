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
import { CopySwitch } from './copy-switch'
import { A_NEW_MODEL, NOT_SHARED, useModelLink, type ModelLink } from '../hooks/use-model-link'

export interface SharingChoiceState {
  officeCopies: boolean
  shares: boolean
  setShares: (shares: boolean) => void
}

/** Asked before a model is linked: its versions go to the project only on this person's yes. */
export function useSharingChoice(): SharingChoiceState {
  const client = useCadClient()
  const [offered, setOffered] = useState(true)
  const [shares, setShares] = useState(true)
  useEffect(() => {
    const left = new AbortController()
    client.sharingOn(left.signal).then(setOffered, () => undefined)
    return () => left.abort()
  }, [client])
  return { officeCopies: offered, shares: offered && shares, setShares }
}

export function SharingChoice({ choice, model, className }: { choice: SharingChoiceState; model: string; className?: string }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  if (!choice.officeCopies) return null
  return (
    <div className={cn('flex flex-col gap-1', className)} data-testid="cad-sharing-choice">
      <CopySwitch model={model} on={choice.shares} onChange={async (on) => choice.setShares(on)} />
      <p className="text-muted-foreground text-sm text-pretty" data-testid="cad-sharing-sentence">
        {t(choice.shares ? 'sharing.sentence' : 'sharing.sentenceOff')}
      </p>
    </div>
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

/** For a model linked before its state could reach the project: nothing is sent until its person answers. */
export function ShareOpenModel({
  model,
  onAnswered,
  declines = true,
}: {
  model: CadModelView
  onAnswered: () => unknown
  declines?: boolean
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const link = useModelLink(model, onAnswered)
  const projectId = model.linkedProjectId
  if (link.question) return <SameModelChoice link={link} />
  return (
    <div className="flex flex-wrap items-center gap-2">
      <BusyButton
        type="button"
        size="sm"
        variant={declines ? 'default' : 'secondary'}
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
  )
}
