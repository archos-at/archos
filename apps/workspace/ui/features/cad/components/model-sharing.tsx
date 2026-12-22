'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import { formatMoment } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useCadClient } from '../hooks/client-context'
import { A_NEW_MODEL, type ModelLink } from '../hooks/use-model-link'

/** Said before a model is linked. Only an office known to have switched it off is spared the sentence. */
export function SharingSentence({ className }: { className?: string }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const client = useCadClient()
  const [on, setOn] = useState(true)
  useEffect(() => {
    const left = new AbortController()
    client.sharingOn(left.signal).then(setOn, () => undefined)
    return () => left.abort()
  }, [client])
  if (!on) return null
  return (
    <p className={cn('text-muted-foreground text-sm text-pretty', className)} data-testid="cad-sharing-sentence">
      {t('sharing.sentence')}
    </p>
  )
}

export function useStateSaid(): (newest: NonNullable<CadSharedModelView['newest']>) => string {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  return ({ at, by }) => {
    const time = formatMoment(at, locale)
    return by ? t('sharing.stateBy', { time, name: by }) : t('sharing.state', { time })
  }
}

/** The project holds models already: is this one of them under another name, or one more? */
export function SameModelChoice({ link }: { link: ModelLink }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const said = useStateSaid()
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
              {model.newest && <span className="text-meta text-muted-foreground">{said(model.newest)}</span>}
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
