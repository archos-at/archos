'use client'

import { useCallback, useState, type JSX, type Ref } from 'react'
import Link from 'next/link'
import { Laptop } from 'lucide-react'
import { HTTP_OFFICE_CAD_CLIENT, type OfficeCadClient } from '@/adapters/api/office-cad-client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { LoadError } from '@/components/ui/load-error'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { Skeleton } from '@/components/ui/skeleton'
import { TimeAgo } from '@/components/ui/time-ago'
import { useArrival } from '@/hooks/use-arrival'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { OfficeComputerView, OfficePerson } from '@/lib/cad/office-wire'
import { cn } from '@/lib/utils'
import { PresentRows } from '@/components/motion/presence-list'
import { useComputerSaid } from '../hooks/use-computer-said'
import { useLiveResource } from '../hooks/use-live-resource'
import { COMPUTERS_ANCHOR, DEVICES_PATH } from '../lib/office'
import { ComputerUpdate } from './computer-update'
import { EndConnectionDialog, type Leaving } from './end-connection'
import { ItTextSentence } from './link-in-sentence'
import { usePlaceName } from './place-link'
import { MoreInPlace } from './more-in-place'

export interface OfficeComputersCardProps {
  seesAll: boolean
  client?: OfficeCadClient
}

/** Every computer of the office whose CAD program is connected, for whoever manages its people. */
export function OfficeComputersCard({ seesAll, client }: OfficeComputersCardProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  return (
    <Card ref={useArrival(COMPUTERS_ANCHOR)} id={COMPUTERS_ANCHOR} data-testid="office-computers" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Laptop className="text-muted-foreground size-4" aria-hidden />
          {nameOf('officeComputers')}
        </CardTitle>
        <CardDescription>{t(seesAll ? 'office.computers.description' : 'office.computers.managersOnly')}</CardDescription>
      </CardHeader>
      <CardContent>
        {seesAll ? (
          <Computers client={client ?? HTTP_OFFICE_CAD_CLIENT} />
        ) : (
          <Button asChild variant="secondary" size="sm" data-attr="office-computers-own">
            <Link href={DEVICES_PATH}>{nameOf('ownComputers')}</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function Computers({ client }: { client: OfficeCadClient }): JSX.Element {
  const t = useTranslations(cadCopy)
  const said = useComputerSaid()
  const { data, problem, reload } = useLiveResource('office', (signal) => client.computers(signal))
  const arrive = useArrival(COMPUTERS_ANCHOR)
  const settle = useCallback((list: HTMLUListElement | null) => arrive(list?.closest(`#${COMPUTERS_ANCHOR}`) ?? null), [arrive])
  const [leaving, setLeaving] = useState<Leaving | null>(null)


  return (
    <div>
      {data === null ? (
        problem ? (
          <LoadError title={t('office.computers.failed')} description={t(`problems.${problem}`)} onRetry={reload} />
        ) : (
          <Skeleton className="h-28 w-full" />
        )
      ) : (
        <div className="arrives">
          {data.computers.length === 0 && <p className="text-muted-foreground text-sm">{t('office.computers.none')}</p>}
          <ul ref={settle} className="flex flex-col">
            <PresentRows>
              {data.computers.map((computer) => (
                <ComputerRow
                  key={computer.id}
                  computer={computer}
                  onEnd={() =>
                    setLeaving({
                      id: computer.id,
                      computer: Object.values(said(computer)).filter(Boolean).join(' · '),
                      person: computer.mine ? null : (computer.person.name ?? t('office.computers.unnamed')),
                    })
                  }
                />
              ))}
            </PresentRows>
          </ul>
          <NotYet people={data.notConnected} />
          {data.computers.length > 0 && (
            <div className="pt-3">
              <MoreInPlace label={t('office.computers.othersMore')} data-attr="office-computers-others">
                <p className="text-muted-foreground text-sm text-pretty" data-testid="office-computers-others">
                  <ItTextSentence say={(itText) => t('office.computers.others', { itText })} data-attr="office-computers-it-text" />
                </p>
              </MoreInPlace>
            </div>
          )}
          <EndConnectionDialog
            leaving={leaving}
            onClose={() => setLeaving(null)}
            onEnd={async (id) => {
              await client.endComputer(id)
              await reload()
            }}
          />
        </div>
      )}
    </div>
  )
}

const NAMED_AT_MOST = 12

function NotYet({ people }: { people: readonly OfficePerson[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  if (people.length === 0) return null
  const named = people.slice(0, NAMED_AT_MOST).map(({ name }) => name).join(', ')
  const count = people.length - NAMED_AT_MOST
  return (
    <p className="text-muted-foreground pt-3 text-sm text-pretty [overflow-wrap:anywhere]" data-testid="office-not-connected">
      {t('office.computers.notYet', { people: count > 0 ? t('office.computers.andMore', { people: named, count }) : named })}
    </p>
  )
}

function ComputerRow({
  ref,
  computer,
  onEnd,
}: {
  ref?: Ref<HTMLLIElement>
  computer: OfficeComputerView
  onEnd: () => void
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { title, beside } = useComputerSaid()(computer)
  const projects = [
    ...computer.projects.map(({ name }) => name),
    ...(computer.hiddenProjects > 0 ? [t('office.computers.hidden', { count: computer.hiddenProjects })] : []),
  ].join(', ')
  return (
    <li ref={ref} className={cn(ROW_HAIRLINE, 'flex flex-wrap items-center gap-x-4 gap-y-2 py-3')} data-testid="office-computer">
      <div className="min-w-56 flex-1">
        <p className="text-name flex flex-wrap items-center gap-x-2 [overflow-wrap:anywhere]">
          {computer.person.name ?? t('office.computers.unnamed')}
          {computer.mine && <Badge variant="secondary">{t('office.computers.mine')}</Badge>}
          {computer.triesFirst && <Badge variant="secondary">{t('office.computers.triesFirst')}</Badge>}
        </p>
        <p className="text-sm [overflow-wrap:anywhere]">
          {title}
          {beside && <span className="text-muted-foreground"> · {beside}</span>}
        </p>
        <p className="text-meta text-muted-foreground">
          {computer.live ? (
            <span className="text-success font-medium">{t('connect.stateLive')}</span>
          ) : computer.lastSeenAt ? (
            <>
              {t('station.lastSeen')} <TimeAgo date={computer.lastSeenAt} locale={locale} />
            </>
          ) : (
            t('office.computers.neverSeen')
          )}
        </p>
        {computer.cadVersions.length > 0 && (
          <p className="text-meta text-muted-foreground">{t('office.computers.program', { versions: computer.cadVersions.join(', ') })}</p>
        )}
        {computer.version && (
          <p className="text-meta text-muted-foreground">
            {t('office.computers.version', { version: computer.version })}
            {computer.previewAfter
              ? ` · ${t('office.computers.ahead', { version: computer.previewAfter })}`
              : computer.knownNewest && ` · ${t('office.computers.newest')}`}
          </p>
        )}
        <ComputerUpdate computer={computer} />
        {projects && (
          <p className="text-meta text-muted-foreground [overflow-wrap:anywhere]">{t('office.computers.projects', { projects })}</p>
        )}
      </div>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onEnd}
        aria-label={t('office.computers.endNamed', { computer: title, person: computer.person.name ?? t('office.computers.unnamed') })}
        data-attr="office-computer-end"
      >
        {t('ending.action')}
      </Button>
    </li>
  )
}
