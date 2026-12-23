'use client'

import { useState, type JSX } from 'react'
import { Check, Copy, Download, Laptop } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useArrival } from '@/hooks/use-arrival'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { CONTACT_EMAIL } from '@/lib/brand'
import type { CadInstaller, CadSystem, OfficeFacts } from '@/lib/cad/setup-wire'
import { PEOPLE_PATH, ROLLOUT_ANCHOR } from '../lib/office'
import { contractRequestHref, fileAddress, rolloutText, systemsWithoutFile } from '../lib/office-rollout'
import { InstallerWarning } from './installer-warning'
import { MoreInPlace } from './more-in-place'
import { HowToStop, More, OfficeQuestion, WhatHappensWhere } from './office-read'
import { Step } from './step'

const markWhole = (text: HTMLPreElement | null): void => {
  if (text) window.getSelection()?.selectAllChildren(text)
}

/** What the office manager does, and the one text their IT can work from. */
function MyPart({ installers }: { installers: readonly CadInstaller[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  const [copied, setCopied] = useState<'yes' | 'refused' | null>(null)
  const [reads, setReads] = useState(false)
  const written = (): string => rolloutText(installers, window.location.origin, t)

  const copy = async (): Promise<void> => {
    setCopied(null)
    try {
      await navigator.clipboard.writeText(written())
      setCopied('yes')
    } catch {
      setReads(true)
      setCopied('refused')
    }
  }

  return (
    <OfficeQuestion title={t('install.office.mine.title')}>
      <ol className="flex flex-col gap-3">
        <Step number={1}>
          {t('install.office.mine.contract')}
          <span className="mt-1 flex flex-col items-start gap-1">
            <More href={contractRequestHref(t)} data-attr="cad-rollout-contract">
              {t('install.office.mine.askContract', { email: CONTACT_EMAIL })}
            </More>
            <More href="/legal/subprocessors" data-attr="cad-rollout-providers">
              {t('install.office.mine.providers')}
            </More>
          </span>
        </Step>
        <Step number={2}>
          {t('install.office.mine.people')}{' '}
          <More href={PEOPLE_PATH} data-attr="cad-rollout-people">
            {t('install.office.mine.invite')}
          </More>
        </Step>
        <Step number={3}>
          {t('install.office.mine.send')}
          <Button type="button" size="sm" className="mt-2 flex" onClick={() => void copy()} data-attr="cad-rollout-copy">
            {copied === 'yes' ? <Check aria-hidden /> : <Copy aria-hidden />}
            {t('install.office.copy')}
          </Button>
          <p role="status" className="mt-2 empty:hidden">
            {copied && t(copied === 'yes' ? 'install.office.copied' : 'install.office.notCopied')}
          </p>
        </Step>
      </ol>
      <MoreInPlace label={t('install.office.read')} open={reads} onOpenChange={setReads} data-attr="cad-rollout-read">
        <pre
          ref={copied === 'refused' ? markWhole : undefined}
          className="bg-desk rounded-surface text-meta p-3 font-sans whitespace-pre-wrap [overflow-wrap:anywhere]"
          data-testid="cad-rollout-text"
        >
          {reads && written()}
        </pre>
      </MoreInPlace>
    </OfficeQuestion>
  )
}

function ItsPart({ installers }: { installers: readonly CadInstaller[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  const [taken, setTaken] = useState<readonly CadSystem[]>([])
  return (
    <OfficeQuestion title={t('install.office.its.title')}>
      <ol className="flex flex-col gap-3">
        <Step number={1}>
          {t('install.office.its.install')}
          <span className="mt-1 block">{t('install.office.its.tapir')}</span>
          <div className="mt-3 flex flex-col gap-3">
            {installers.map((installer) => (
              <InstallerWarning key={installer.system} installer={installer} checked={installer.sha256 !== null} />
            ))}
            <div className="flex flex-wrap gap-2">
              {installers.map(({ system }) => (
                <Button key={system} asChild variant="secondary" size="sm" data-attr="cad-rollout-file">
                  <a href={fileAddress(system)} download onClick={() => setTaken((before) => [...before, system])} data-attr="cad-rollout-file">
                    {taken.includes(system) ? <Check aria-hidden /> : <Download aria-hidden />}
                    {t('install.office.file', { system: t(`install.system.${system}`) })}
                  </a>
                </Button>
              ))}
            </div>
            {taken.length > 0 && <p role="status">{t('install.taken')}</p>}
          </div>
        </Step>
        <Step number={2}>{t('install.office.its.start')}</Step>
      </ol>
      {systemsWithoutFile(installers).map((system) => (
        <p key={system} className="text-muted-foreground text-sm text-pretty">
          {t(`install.notYet.${system}`)}
        </p>
      ))}
    </OfficeQuestion>
  )
}

/** For the person who decides for the office: what it is, what happens where, who does what, and the way back. */
export function OfficeRolloutCard({ installers, facts }: { installers: readonly CadInstaller[]; facts: OfficeFacts }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <Card ref={useArrival(ROLLOUT_ANCHOR)} id={ROLLOUT_ANCHOR} data-testid="cad-rollout-card" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Laptop className="text-muted-foreground size-4" aria-hidden />
          {t('setup.title')}
        </CardTitle>
        <CardDescription>{t('install.office.card')}</CardDescription>
      </CardHeader>
      <CardContent className="@container flex flex-col gap-8" data-testid="cad-rollout">
        <WhatHappensWhere facts={facts} />
        <div className="grid gap-8 @xl:grid-cols-2">
          <MyPart installers={installers} />
          <ItsPart installers={installers} />
        </div>
        <HowToStop />
      </CardContent>
    </Card>
  )
}
