'use client'

import { useRef, useState, type JSX } from 'react'
import Link from 'next/link'
import { Check, Copy, Download, Laptop } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { CAD_SYSTEMS, type CadInstaller, type CadSystem, type OfficeFacts } from '@/lib/cad/setup-wire'
import { usePublicSiteUrl } from '@/shared/context'
import { publicSiteLink } from '@/shared/public-site'
import { MODELS_PATH, OFFICE_CAD_PATH, PEOPLE_PATH, ROLLOUT_ANCHOR } from '../lib/office'
import { fileAddress, rolloutText } from '../lib/office-rollout'
import { Fact } from './fact'

interface OfficeRolloutProps {
  installers: readonly CadInstaller[]
  facts: OfficeFacts
}

/** For the person who looks after the office: the file, and one text their IT can work from. */
function OfficeRollout({ installers, facts }: OfficeRolloutProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const text = useRef<HTMLPreElement>(null)
  const [taken, setTaken] = useState<readonly CadSystem[]>([])
  const [copied, setCopied] = useState<'yes' | 'refused' | null>(null)
  const written = rolloutText(installers, typeof window === 'undefined' ? '' : window.location.origin, t)

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(written)
      setCopied('yes')
    } catch {
      if (text.current) window.getSelection()?.selectAllChildren(text.current)
      setCopied('refused')
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="cad-rollout">
      <BeforeAllowing installers={installers} facts={facts} />
      <p className="text-muted-foreground text-sm text-pretty">{t('install.office.body')}</p>
      <div className="flex flex-wrap gap-2">
        {installers.map(({ system }) => (
          <Button key={system} asChild variant="secondary" size="sm" data-attr="cad-rollout-file">
            <a href={fileAddress(system)} download onClick={() => setTaken((before) => [...before, system])} data-attr="cad-rollout-file">
              {taken.includes(system) ? <Check aria-hidden /> : <Download aria-hidden />}
              {t('install.office.file', { system: t(`install.system.${system}`) })}
            </a>
          </Button>
        ))}
        <Button type="button" variant="secondary" size="sm" onClick={() => void copy()} data-attr="cad-rollout-copy">
          {copied === 'yes' ? <Check aria-hidden /> : <Copy aria-hidden />}
          {t('install.office.copy')}
        </Button>
      </div>
      <div role="status" className="flex min-h-5 flex-col gap-1 text-sm">
        {taken.length > 0 && <p>{t('install.taken')}</p>}
        {copied && <p>{t(copied === 'yes' ? 'install.office.copied' : 'install.office.notCopied')}</p>}
      </div>
      <pre
        ref={text}
        tabIndex={0}
        aria-label={t('install.office.text.title')}
        className="bg-desk rounded-surface text-meta scroll-fade-bottom max-h-64 overflow-y-auto p-3 font-sans whitespace-pre-wrap [overflow-wrap:anywhere]"
        data-testid="cad-rollout-text"
        suppressHydrationWarning
      >
        {written}
      </pre>
    </div>
  )
}

const LINK = 'text-foreground underline underline-offset-4'

/** What the person who has to say yes for the office wants answered first. */
function BeforeAllowing({ installers, facts }: OfficeRolloutProps): JSX.Element {
  const before = useTranslations(cadCopy, 'install.office.before')
  const say = useTranslations(cadCopy, 'install')
  const { locale } = useLocale()
  const security = publicSiteLink(usePublicSiteUrl(), 'security', locale)
  const missing = CAD_SYSTEMS.filter((system) => installers.every((installer) => installer.system !== system))
  return (
    <div className="flex flex-col gap-2 text-sm" data-testid="cad-rollout-before">
      <p className="font-medium">{before('title')}</p>
      <dl className="flex flex-col gap-3 sm:gap-2">
        <Fact label={before('changing.label')}>{before('changing.text')}</Fact>
        <Fact label={before('copying.label')}>
          {before('copying.text')}{' '}
          <Link href={OFFICE_CAD_PATH} className={LINK} data-attr="cad-rollout-copies">
            {before('copying.more')}
          </Link>
        </Fact>
        <Fact label={before('place.label')}>
          {before('place.text', { place: facts.storedIn })}{' '}
          {security && (
            <a href={security} target="_blank" rel="noopener" className={LINK} data-attr="cad-rollout-security">
              {before('place.more')}
            </a>
          )}
        </Fact>
        <Fact label={before('models.label')}>
          {before('models.text')} {before(facts.providersKeepNothing ? 'models.keptNot' : 'models.kept')}{' '}
          <Link href={MODELS_PATH} className={LINK} data-attr="cad-rollout-models">
            {before('models.more')}
          </Link>
        </Fact>
        <Fact label={before('contract.label')}>
          {before('contract.text')}{' '}
          <Link href="/legal/subprocessors" className={LINK} data-attr="cad-rollout-providers">
            {before('contract.more')}
          </Link>
        </Fact>
        <Fact label={before('people.label')}>
          {before('people.text')}{' '}
          <Link href={PEOPLE_PATH} className={LINK} data-attr="cad-rollout-people">
            {before('people.more')}
          </Link>
        </Fact>
        {missing.map((system) => (
          <Fact key={system} label={say(`system.${system}`)}>
            {say(`notYet.${system}`)}
          </Fact>
        ))}
      </dl>
    </div>
  )
}

/** Where the person who looks after the office looks for it first: among the office's own settings. */
export function OfficeRolloutCard({ installers, facts }: OfficeRolloutProps): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <Card id={ROLLOUT_ANCHOR} data-testid="cad-rollout-card" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Laptop className="text-muted-foreground size-4" aria-hidden />
          {t('setup.title')}
        </CardTitle>
        <CardDescription>{t('install.office.card')}</CardDescription>
      </CardHeader>
      <CardContent>
        <OfficeRollout installers={installers} facts={facts} />
      </CardContent>
    </Card>
  )
}
