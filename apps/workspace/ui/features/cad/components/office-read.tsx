'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { Building2, Laptop, Sparkles, type LucideIcon } from 'lucide-react'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { organizationCopy } from '@/i18n/namespaces/organization'
import type { OfficeFacts } from '@/lib/cad/setup-wire'
import { countryName } from '@/lib/format'
import type { OfficeModels } from '@/lib/model-config/model-makers'
import type { ProviderKeeping } from '@/lib/model-config/provider-keeping'
import { usePublicSiteUrl } from '@/shared/context'
import { publicSiteLink } from '@/shared/public-site'
import { MODELS_PATH, OFFICE_COMPUTERS_PATH, OFFICE_COPIES_PATH, PEOPLE_PATH } from '../lib/office'
import { PlaceLink } from './place-link'

/** One question of the person who has to decide, with its answer below. */
export const OfficeQuestion = ({ title, children }: { title: string; children: ReactNode }): JSX.Element => (
  <section className="flex min-w-0 flex-col gap-3">
    <h3 className="text-sm font-medium">{title}</h3>
    {children}
  </section>
)

export const More = ({ href, 'data-attr': dataAttr, children }: { href: string; 'data-attr': string; children: ReactNode }): JSX.Element => {
  const outside = href.startsWith('https:') ? { target: '_blank', rel: 'noopener' } : {}
  return (
    <Link href={href} className="text-foreground underline underline-offset-4" data-attr={dataAttr} {...outside}>
      {children}
    </Link>
  )
}

/** Three places, in the order the data travels: what stays, what is copied and what is asked. */
export function WhatHappensWhere({ facts }: { facts: OfficeFacts }): JSX.Element {
  const t = useTranslations(cadCopy, 'install.office.where')
  const tOrganization = useTranslations(organizationCopy)
  const { locale } = useLocale()
  const security = publicSiteLink(usePublicSiteUrl(), 'security', locale)
  const madeBy = madeByLines(facts.models, t, locale)
  return (
    <OfficeQuestion title={t('title')}>
      <ol className="grid gap-2 @xl:grid-cols-3" data-testid="cad-rollout-where">
        <Place icon={Laptop} name={t('computer.name')} lines={[t('computer.stays'), t('computer.changes')]} />
        <Place icon={Building2} name={t('workspace.name', { place: facts.storedIn })} lines={[t('workspace.copy'), t('workspace.without')]}>
          <PlaceLink place="officeCopies" data-attr="cad-rollout-copies" />
          {security && (
            <More href={security} data-attr="cad-rollout-security">
              {t('workspace.security')}
            </More>
          )}
        </Place>
        <Place icon={Sparkles} name={t('models.name')} lines={[t('models.asked'), ...madeBy, ...keepingLines(facts.keeping, t, tOrganization)]}>
          <More href={MODELS_PATH} data-attr="cad-rollout-models">
            {t('models.more')}
          </More>
        </Place>
      </ol>
    </OfficeQuestion>
  )
}

function madeByLines(models: OfficeModels | null, t: (key: string, vars?: Record<string, string>) => string, locale: string): string[] {
  if (!models) return []
  const list = (items: string[]): string => new Intl.ListFormat(locale, { type: 'conjunction' }).format(items)
  const makers = models.makers.map(({ company, seatCountryId }) => (seatCountryId ? t('models.maker', { company, country: countryName(seatCountryId, locale) }) : company))
  return [
    ...(makers.length > 0 ? [t(models.throughPlatformProvider ? 'models.madeByThrough' : 'models.madeBy', { makers: list(makers) })] : []),
    ...(models.modelsWithoutMaker.length > 0 ? [t('models.unnamed', { models: list(models.modelsWithoutMaker) })] : []),
  ]
}

const Place = ({ icon: Icon, name, lines, children }: { icon: LucideIcon; name: string; lines: string[]; children?: ReactNode }): JSX.Element => (
  <li className="bg-desk rounded-surface flex min-w-0 flex-col gap-2 p-4 text-sm">
    <p className="flex gap-2 font-medium text-pretty @xl:flex-col">
      <Icon className="text-muted-foreground size-5 shrink-0" aria-hidden />
      {name}
    </p>
    {lines.map((line) => (
      <p key={line} className="text-pretty">
        {line}
      </p>
    ))}
    {children && <p className="mt-auto flex flex-col items-start gap-1 pt-1">{children}</p>}
  </li>
)

/** A way back for one person, one computer, the copies and everything. */
export function HowToStop(): JSX.Element {
  const stop = useTranslations(cadCopy, 'install.office.stop')
  return (
    <OfficeQuestion title={stop('title')}>
      <ul className="flex flex-col gap-2 text-sm" data-testid="cad-rollout-stop">
        <li className="text-pretty">
          {stop('person.text')}{' '}
          <More href={PEOPLE_PATH} data-attr="cad-rollout-leaver">
            {stop('person.more')}
          </More>
        </li>
        <li className="text-pretty">
          {stop('computer.text')}{' '}
          <More href={OFFICE_COMPUTERS_PATH} data-attr="cad-rollout-computers">
            {stop('computer.more')}
          </More>
        </li>
        <li className="text-pretty">
          {stop('copies.text')}{' '}
          <More href={OFFICE_COPIES_PATH} data-attr="cad-rollout-copies-off">
            {stop('copies.more')}
          </More>
        </li>
        <li className="text-pretty">{stop('all')}</li>
      </ul>
    </OfficeQuestion>
  )
}

function keepingLines(keeping: ProviderKeeping, t: Translator, tOrganization: Translator): string[] {
  switch (keeping.kind) {
    case 'may-keep':
      return [t('models.kept')]
    case 'keeps-nothing':
      return [t('models.keptNot'), ...(keeping.refusedFunctions > 0 ? [t('models.refused', { count: keeping.refusedFunctions })] : [])]
    case 'unchecked':
      return [t('models.keptAsked'), tOrganization('models.zdrCoverageUnknown')]
  }
}
