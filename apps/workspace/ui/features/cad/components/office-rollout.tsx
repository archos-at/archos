'use client'

import { useState, type JSX } from 'react'
import { ChevronDown, Copy, Download, Laptop } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useArrival, useOpenedByArrival } from '@/hooks/use-arrival'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { CONTACT_EMAIL } from '@/lib/brand'
import type { CadInstaller, CadSystem, OfficeFacts } from '@/lib/cad/setup-wire'
import { ReceiptGlyph } from '@/components/motion/swap'
import { useOfficeCopying } from '../hooks/office-copying'
import { COPIES_ANCHOR, IT_TEXT_ANCHOR, OFFICE_UPDATES_ANCHOR, PEOPLE_PATH, ROLLOUT_ANCHOR } from '../lib/office'
import { contractRequestHref, fileAddress, rolloutText, systemsWithoutFile, unbrokenParts } from '../lib/office-rollout'
import { InstallerWarning } from './installer-warning'
import { LinkInSentence } from './link-in-sentence'
import { MoreInPlace } from './more-in-place'
import { HowToStop, More, OfficeQuestion, WhatHappensWhere } from './office-read'
import { PlaceLink, usePlaceName } from './place-link'
import { Step } from './step'

const markWhole = (text: HTMLPreElement | null): void => {
  if (text) window.getSelection()?.selectAllChildren(text)
}

const escaped = (part: string): string => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function ItText({ text, unbroken, mark }: { text: string; unbroken: readonly string[]; mark: boolean }): JSX.Element {
  const whole = new RegExp(`(${[...unbroken].sort((a, b) => b.length - a.length).map(escaped).join('|')})`)
  return (
    <pre
      ref={mark ? markWhole : undefined}
      className="bg-desk rounded-surface overflow-x-auto p-4 font-sans text-sm leading-relaxed break-normal whitespace-pre-wrap"
      data-testid="cad-rollout-text"
    >
      {text.split(whole).map((part, index) =>
        index % 2 === 1 ? (
          <span key={index} className="inline-block max-w-full font-mono whitespace-pre-wrap [overflow-wrap:anywhere]" data-unbroken="">
            {part}
          </span>
        ) : (
          part
        )
      )}
    </pre>
  )
}

/** What the office manager does, and the one text their IT can work from. */
function MyPart({ installers }: { installers: readonly CadInstaller[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  const [copied, setCopied] = useState<'yes' | 'refused' | null>(null)
  const [reads, setReads] = useOpenedByArrival(IT_TEXT_ANCHOR)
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
          <CopyingDecision />
        </Step>
        <Step number={3}>
          {t('install.office.mine.people')}{' '}
          <More href={PEOPLE_PATH} data-attr="cad-rollout-people">
            {t('install.office.mine.invite')}
          </More>
        </Step>
        <Step number={4}>
          {t('install.office.mine.send')}
          <div ref={useArrival<HTMLDivElement>(IT_TEXT_ANCHOR)} id={IT_TEXT_ANCHOR} className="mt-1 scroll-mt-6">
            <MoreInPlace label={t('install.office.read')} open={reads} onOpenChange={setReads} data-attr="cad-rollout-read">
              {reads && <ItText text={written()} unbroken={unbrokenParts(installers, window.location.origin)} mark={copied === 'refused'} />}
            </MoreInPlace>
          </div>
          <Button type="button" size="sm" className="mt-1 flex" onClick={() => void copy()} data-attr="cad-rollout-copy">
            <ReceiptGlyph done={copied === 'yes'}>
              <Copy aria-hidden />
            </ReceiptGlyph>
            {t('install.office.copy')}
          </Button>
          <p role="status" className="mt-2 empty:hidden">
            {copied && <span className="animate-text-lands">{t(copied === 'yes' ? 'install.office.copied' : 'install.office.notCopied')}</span>}
          </p>
        </Step>
        <Step number={5}>
          <span data-testid="cad-rollout-updates">
            <LinkInSentence
              say={(choice) => t('install.office.mine.updates', { choice })}
              href={`#${OFFICE_UPDATES_ANCHOR}`}
              label={nameOf('officeUpdates')}
              data-attr="cad-rollout-updates-choice"
            />
          </span>
          <span className="mt-1 block">
            <PlaceLink place="officeComputers" data-attr="cad-rollout-updates" />
          </span>
        </Step>
      </ol>
    </OfficeQuestion>
  )
}

function CopyingDecision(): JSX.Element {
  const t = useTranslations(cadCopy)
  const { on } = useOfficeCopying()
  return (
    <span data-testid="cad-rollout-copying">
      <LinkInSentence
        say={(link) => t(on ? 'install.office.mine.copying.on' : 'install.office.mine.copying.off', { switch: link })}
        href={`#${COPIES_ANCHOR}`}
        label={t('office.copies.switch')}
        data-attr="cad-rollout-copies-switch"
      />
    </span>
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
                    <ReceiptGlyph done={taken.includes(system)}>
                      <Download aria-hidden />
                    </ReceiptGlyph>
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
    </OfficeQuestion>
  )
}

/** For the person who decides for the office, once: one line until opened, then what happens where, who does what, and the way back. */
export function OfficeRolloutCard({ installers, facts }: { installers: readonly CadInstaller[]; facts: OfficeFacts }): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  const [open, setOpen] = useOpenedByArrival(ROLLOUT_ANCHOR, IT_TEXT_ANCHOR)
  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <Card ref={useArrival(ROLLOUT_ANCHOR)} id={ROLLOUT_ANCHOR} data-testid="cad-rollout-card" className="group/rollout scroll-mt-6 gap-0 py-0">
        <CollapsibleTrigger
          className="hover:bg-hover duration-quick flex w-full items-center gap-3 rounded-surface px-6 py-4 text-left transition-colors ease-out motion-reduce:transition-none"
          data-attr="cad-rollout-open"
        >
          <span className="bg-muted text-muted-foreground rounded-control flex size-8 shrink-0 items-center justify-center">
            <Laptop className="size-4" aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm leading-5 font-medium">{nameOf('officeRollout')}</span>
            <span className="text-muted-foreground text-sm text-pretty">
              {[t('install.office.card'), ...systemsWithoutFile(installers).map((system) => t(`install.notYet.${system}`))].join(' ')}
            </span>
          </span>
          <ChevronDown
            className="text-muted-foreground duration-quick size-4 shrink-0 transition-transform ease-out group-data-[state=open]/rollout:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <CardContent className="@container flex flex-col gap-8 pt-2 pb-6" data-testid="cad-rollout">
            <WhatHappensWhere facts={facts} />
            <div className="grid gap-8 @4xl:grid-cols-2">
              <MyPart installers={installers} />
              <ItsPart installers={installers} />
            </div>
            <HowToStop />
          </CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}
