'use client'

import { useState, type JSX } from 'react'
import { Check, ChevronRight, Copy, Download, Laptop } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Label } from '@/components/ui/label'
import { useArrival, useOpenedByArrival } from '@/hooks/use-arrival'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cadUpdatesCopy } from '@/i18n/namespaces/cad-updates'
import { CONTACT_EMAIL } from '@/lib/brand'
import type { CadInstaller, CadSystem, OfficeFacts } from '@/lib/cad/setup-wire'
import { OfficeCopyingChoice, OfficeCopyingSwitch, useOfficeCopying } from '../hooks/office-copying'
import { IT_TEXT_ANCHOR, OFFICE_UPDATES_ANCHOR, PEOPLE_PATH, ROLLOUT_ANCHOR } from '../lib/office'
import { contractRequestHref, fileAddress, rolloutText, systemsWithoutFile, unbrokenParts } from '../lib/office-rollout'
import { InstallerWarning } from './installer-warning'
import { InboxSentence, LinkInSentence } from './link-in-sentence'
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
  const tUpdates = useTranslations(cadUpdatesCopy)
  const [copied, setCopied] = useState<'yes' | 'refused' | null>(null)
  const [reads, setReads] = useOpenedByArrival(IT_TEXT_ANCHOR)
  const { on: copiesModels } = useOfficeCopying()
  const written = (): string => rolloutText(installers, window.location.origin, t, { copiesModels })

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
            {copied === 'yes' ? <Check aria-hidden /> : <Copy aria-hidden />}
            {t('install.office.copy')}
          </Button>
          <p role="status" className="mt-2 empty:hidden">
            {copied && t(copied === 'yes' ? 'install.office.copied' : 'install.office.notCopied')}
          </p>
        </Step>
        <Step number={5}>
          <span className="flex flex-col gap-2" data-testid="cad-rollout-updates">
            <span>
              <LinkInSentence
                say={(choice) => t('install.office.mine.updates', { choice })}
                href={`#${OFFICE_UPDATES_ANCHOR}`}
                label={tUpdates('card.title')}
                data-attr="cad-rollout-updates-choice"
              />
            </span>
            <span>
              <InboxSentence say={(inbox) => t('install.office.mine.updatesTold', { inbox })} />
            </span>
            <span>{t('install.office.mine.updatesDo')}</span>
          </span>
          <span className="mt-1 block">
            <PlaceLink place="officeComputers" data-attr="cad-rollout-updates" />
          </span>
        </Step>
      </ol>
    </OfficeQuestion>
  )
}

/** The office's switch for copying models, here before the IT gets its text, with how it stands and who set it when. */
function CopyingDecision(): JSX.Element {
  const t = useTranslations(cadCopy)
  const { canEdit } = useOfficeCopying()
  return (
    <div className="flex flex-col gap-2" data-testid="cad-rollout-copying">
      <span>{t('install.office.mine.copying')}</span>
      <Label className="flex items-center gap-3 font-normal">
        <OfficeCopyingSwitch id="rollout-model-sharing" />
        <span className="flex flex-col">
          <span className="font-medium">{t('office.copies.switch')}</span>
          <OfficeCopyingChoice className="text-muted-foreground text-meta" />
        </span>
      </Label>
      {!canEdit && <p className="text-muted-foreground text-xs">{t('office.copies.readOnly')}</p>}
      <PlaceLink place="officeCopies" className="self-start" data-attr="cad-rollout-copies-what" />
    </div>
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
            <span className="text-muted-foreground text-sm text-pretty">{t('install.office.card')}</span>
          </span>
          <ChevronRight
            className="text-muted-foreground duration-quick size-4 shrink-0 transition-transform ease-out group-data-[state=open]/rollout:rotate-90 motion-reduce:transition-none"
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
