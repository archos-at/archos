'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { CAD_PLACES, type CadPlace } from '@/components/shell/cad-places'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'

/** The name a place goes by: its title there, and the words of every way to it. */
export function usePlaceName(): (place: CadPlace) => string {
  const t = useTranslations(cadCopy)
  return (place) => t(CAD_PLACES[place].title)
}

/** A way to a place, called by the place's own name. */
export function PlaceLink({ place, className, 'data-attr': dataAttr }: { place: CadPlace; className?: string; 'data-attr': string }): JSX.Element {
  const nameOf = usePlaceName()
  return (
    <Link href={CAD_PLACES[place].path} className={cn('text-foreground underline underline-offset-4', className)} data-attr={dataAttr}>
      {nameOf(place)}
    </Link>
  )
}
