'use client'

import { useState, type JSX } from 'react'
import Link from 'next/link'
import { Laptop, X } from 'lucide-react'
import { menuCadPlace } from '@/components/shell/cad-places'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import { useCadOffered, useEndOffer } from '../hooks/cad-offer'
import { DOORWAY_PATH } from '../lib/office'
import { usePlaceName } from './place-link'

/** One quiet line where a person thinks of a model. A no in one place is a no everywhere. */
export function CadOffer({
  place,
  className,
}: {
  place: 'viewer' | 'files' | 'chat' | 'news'
  className?: string
}): JSX.Element | null {
  const t = useTranslations(cadCopy, 'offer')
  const nameOf = usePlaceName()
  const offered = useCadOffered()
  const end = useEndOffer()
  const [declined, setDeclined] = useState(false)
  const short = place === 'viewer'
  if (declined)
    return (
      <p
        role="status"
        className={cn('text-muted-foreground text-sm text-pretty', short && 'bg-sheet rounded-surface max-w-72 px-3 py-2 shadow-sm', className)}
        data-testid="cad-offer-later"
      >
        {t('later', { place: nameOf(menuCadPlace()) })}
      </p>
    )
  if (!offered) return null
  return (
    <aside
      className={cn(
        'arrives text-muted-foreground flex min-w-0 items-center gap-1 text-sm',
        short && 'bg-sheet rounded-surface pl-1 shadow-sm',
        className
      )}
      data-testid="cad-offer"
      data-place={place}
    >
      {!short && (
        <>
          <Laptop className="mr-1 size-4 shrink-0" aria-hidden />
          <p className="min-w-0 text-pretty">{t('line')}</p>
        </>
      )}
      <Button asChild variant="ghost" size="sm" className="text-foreground px-2" data-attr="cad-offer-open">
        <Link href={DOORWAY_PATH}>
          {short && <Laptop aria-hidden />}
          {t(short ? 'short' : 'action')}
        </Link>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 shrink-0"
        aria-label={t('dismiss')}
        title={t('dismiss')}
        onClick={() => {
          setDeclined(true)
          end()
        }}
        data-attr="cad-offer-dismiss"
      >
        <X aria-hidden />
      </Button>
    </aside>
  )
}
