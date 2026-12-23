'use client'

import { useId, useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { Plug } from 'lucide-react'
import { ConnectorIcon } from '@/components/ui/connector-icon'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { SearchField } from '@/components/ui/search-field'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import type { ConnectorView } from '@/lib/connectors/wire'
import { cn } from '@/lib/utils'
import { ConnectorStatus } from './connector-status'

export const ELSEWHERE = 'elsewhere'

/** Up to here every connector is in sight and a search field would only take room. */
const IN_SIGHT = 6

export interface ConnectorListProps {
  connectors: readonly ConnectorView[]
  shownId: string | null
  hrefOf: (id: string) => string
  replace: boolean
}

export function ConnectorListNav({ connectors, shownId, hrefOf, replace }: ConnectorListProps): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const [query, setQuery] = useState('')
  const words = query.trim().toLocaleLowerCase()
  const found = words ? connectors.filter((connector) => connector.name.toLocaleLowerCase().includes(words)) : connectors
  const groups = [
    { key: 'mine', items: found.filter((connector) => !connector.forOffice) },
    { key: 'office', items: found.filter((connector) => connector.forOffice) },
  ]

  return (
    <nav aria-label={t('listLabel')} className="flex flex-col gap-6" data-testid="connector-list">
      {connectors.length > IN_SIGHT && (
        <SearchField value={query} onChange={setQuery} placeholder={t('search')} label={t('search')} clearLabel={t('searchClear')} />
      )}
      {words && found.length === 0 && <p className="text-muted-foreground text-sm">{t('searchEmpty')}</p>}
      {groups.map(
        ({ key, items }) =>
          items.length > 0 && (
            <ListGroup key={key} label={t(`groups.${key}`)}>
              {items.map((connector) => (
                <Entry key={connector.id} id={connector.id} href={hrefOf(connector.id)} replace={replace} current={shownId === connector.id}>
                  <ConnectorIcon name={connector.name} src={connector.icon} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium">{connector.name}</span>
                    <ConnectorStatus connector={connector} />
                  </span>
                </Entry>
              ))}
            </ListGroup>
          ),
      )}
      {!words && (
        <ListGroup label={t('groups.elsewhere')}>
          <Entry id={ELSEWHERE} href={hrefOf(ELSEWHERE)} replace={replace} current={shownId === ELSEWHERE}>
            <span className="bg-sheet flex size-8 shrink-0 items-center justify-center rounded-control shadow-sm">
              <Plug className="text-muted-foreground size-4" aria-hidden />
            </span>
            <span className="min-w-0 text-sm font-medium">{t('elsewhere')}</span>
          </Entry>
        </ListGroup>
      )}
    </nav>
  )
}

function ListGroup({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <SectionLabel as="h2" id={id}>
        {label}
      </SectionLabel>
      <ul className="-mx-2 flex flex-col gap-0.5">{children}</ul>
    </section>
  )
}

function Entry({ id, href, replace, current, children }: { id: string; href: string; replace: boolean; current: boolean; children: ReactNode }): JSX.Element {
  return (
    <li>
      <Link
        href={href}
        replace={replace}
        scroll={false}
        aria-current={current ? 'true' : undefined}
        data-connector-id={id}
        className={cn(
          'hover:bg-hover aria-[current=true]:bg-selected flex min-h-13 items-center gap-3 rounded-control px-2 py-1.5',
          'duration-snap transition-colors ease-out motion-reduce:transition-none',
          FOCUS_RING_INSET,
        )}
      >
        {children}
      </Link>
    </li>
  )
}
