'use client'

import type { JSX } from 'react'
import { HTTP_OFFICE_CAD_CLIENT, type OfficeCadClient } from '@/adapters/api/office-cad-client'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cadUpdatesCopy } from '@/i18n/namespaces/cad-updates'
import { CAD_FIRST_COMPUTERS_MAX } from '@/lib/cad/update-wire'
import { useComputerSaid } from '../hooks/use-computer-said'
import { useLiveResource } from '../hooks/use-live-resource'

export type FirstComputersClient = Pick<OfficeCadClient, 'computers'>

export interface FirstComputersProps {
  chosen: readonly string[]
  onChange: (chosen: string[]) => void
  disabled: boolean
  client?: FirstComputersClient
}

/** The computers that take each new version first, so the office tries it there before the others get it. */
export function FirstComputers({ chosen, onChange, disabled, client = HTTP_OFFICE_CAD_CLIENT }: FirstComputersProps): JSX.Element {
  const t = useTranslations(cadUpdatesCopy)
  const tCad = useTranslations(cadCopy)
  const said = useComputerSaid()
  const { data, problem } = useLiveResource('first-computers', (signal) => client.computers(signal))
  if (data === null) return problem ? <p className="text-muted-foreground text-sm">{t('card.firstFailed')}</p> : <Skeleton className="h-12 w-full" />
  if (data.computers.length === 0) return <p className="text-muted-foreground text-sm">{t('card.firstNone')}</p>
  const full = chosen.length >= CAD_FIRST_COMPUTERS_MAX
  return (
    <ul className="arrives flex flex-col gap-2" data-testid="office-updates-first">
      {data.computers.map((computer) => {
        const ticked = chosen.includes(computer.id)
        const id = `office-updates-first-${computer.id}`
        const { title, beside } = said(computer)
        return (
          <li key={computer.id} className="flex items-start gap-3">
            <Checkbox
              id={id}
              checked={ticked}
              disabled={disabled || (full && !ticked)}
              onCheckedChange={(on) => onChange(on === true ? [...chosen, computer.id] : chosen.filter((one) => one !== computer.id))}
              className="mt-0.5"
              data-attr="office-updates-first-computer"
            />
            <Label htmlFor={id} className="leading-5 font-normal [overflow-wrap:anywhere]">
              {[computer.person.name ?? tCad('office.computers.unnamed'), title, beside].filter(Boolean).join(' · ')}
            </Label>
          </li>
        )
      })}
    </ul>
  )
}
