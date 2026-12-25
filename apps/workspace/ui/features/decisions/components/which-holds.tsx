'use client'

import { useEffect, useRef, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { SameMatter } from '../lib/log'
import { Statement } from './statement'

/** Asked before two sentences about the same matter hold side by side. Neither answer is the louder one. */
export function WhichHolds({
  statement,
  already,
  until,
  busy,
  onPick,
  onBack,
}: {
  statement: string
  already: readonly SameMatter[]
  until: string | null
  busy: boolean
  onPick: (replaced: SameMatter | null) => void
  onBack: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const question = useRef<HTMLHeadingElement>(null)
  useEffect(() => question.current?.focus(), [])
  const replace = (one: SameMatter, wide: boolean): JSX.Element => (
    <Button type="button" variant="secondary" size={wide ? 'default' : 'sm'} className={wide ? 'phone:h-12 phone:text-base' : 'shrink-0'} disabled={busy} onClick={() => onPick(one)} data-attr="decision-which-replaces" data-testid="decision-which-replaces">
      {t('which.replaces')}
    </Button>
  )
  const only = already.length === 1 ? already[0] : null
  return (
    <div className="flex min-w-0 flex-col" data-testid="decision-which-holds">
      <h2 ref={question} tabIndex={-1} className="text-muted-foreground text-base outline-none!">
        {t('which.already')}
      </h2>
      <ul className="flex flex-col py-3">
        {already.map((one) => (
          <li key={one.id} className={only ? 'text-2xl leading-8 font-medium break-words' : 'flex min-h-14 items-center justify-between gap-4 border-t py-2 text-[17px] leading-6 break-words'}>
            <span className="min-w-0">
              <Statement of={one} />
            </span>
            {!only && replace(one, false)}
          </li>
        ))}
      </ul>
      <p className="text-base break-words">{t('which.question', { statement })}</p>
      {until && <p className="text-muted-foreground pt-2 text-sm">{until}</p>}
      <div className={only ? 'mt-8 grid grid-cols-2 gap-2 phone:grid-cols-1' : 'mt-8 grid'}>
        {only && replace(only, true)}
        <Button type="button" variant="secondary" className="phone:h-12 phone:text-base" disabled={busy} onClick={() => onPick(null)} data-attr="decision-which-both" data-testid="decision-which-both">
          {t(only ? 'which.beside' : 'which.besideAll')}
        </Button>
      </div>
      <Button type="button" variant="ghost" size="sm" className="text-muted-foreground mt-3 -ml-3.5 self-start phone:ml-0 phone:self-center" disabled={busy} onClick={onBack} data-attr="decision-which-back">
        {t('which.back')}
      </Button>
    </div>
  )
}
