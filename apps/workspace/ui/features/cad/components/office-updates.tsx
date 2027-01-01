'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { saveOfficeUpdates } from '@/adapters/api/office-updates-client'
import { BusyButton } from '@/components/ui/busy-button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useLocale, useTranslations } from '@/i18n'
import { cadUpdatesCopy } from '@/i18n/namespaces/cad-updates'
import {
  CAD_OFFICE_UPDATE_MODES,
  CAD_UPDATE_DELAY_DAYS,
  officeSaidYesTo,
  type CadOfficeUpdateMode,
  type CadOfficeUpdates,
  type CadOfficeUpdatesStanding,
} from '@/lib/cad/update-wire'
import { formatMomentNamingToday } from '@/lib/format'
import { Arrival } from '@/components/motion/height-arrival'
import { OFFICE_UPDATES_ANCHOR } from '../lib/office'
import { InboxSentence, ItTextSentence } from './link-in-sentence'
import { FirstComputers, type FirstComputersClient } from './office-first-computers'
import { MoreInPlace } from './more-in-place'
import { usePlaceName } from './place-link'

const FIRST_DELAY_DAYS = 7

export interface OfficeUpdatesCardProps {
  initial: CadOfficeUpdatesStanding
  canEdit: boolean
  save?: (choice: CadOfficeUpdates) => Promise<CadOfficeUpdatesStanding>
  /** Whether the reader may list the office's computers, to pick those that try a new version first. */
  seesComputers: boolean
  computers?: FirstComputersClient
}

const triedOn = (first: readonly string[]): { first?: string[] } => (first.length > 0 ? { first: [...first] } : {})

function choiceOf(mode: CadOfficeUpdateMode, delayDays: number, first: readonly string[], standing: CadOfficeUpdatesStanding): CadOfficeUpdates {
  if (mode === 'automatic') return { mode }
  const tried = triedOn(first)
  if (mode === 'delayed') return { mode, delayDays, ...tried }
  return { mode, approvedVersion: standing.choice.mode === 'manual' ? standing.choice.approvedVersion : null, ...tried }
}

const firstOf = (choice: CadOfficeUpdates): string[] => (choice.mode === 'automatic' ? [] : (choice.first ?? []))

const sameChoice = (one: CadOfficeUpdates, other: CadOfficeUpdates): boolean => JSON.stringify(one) === JSON.stringify(other)

const boundedDays = (typed: string): number =>
  Math.min(CAD_UPDATE_DELAY_DAYS.max, Math.max(CAD_UPDATE_DELAY_DAYS.min, Math.round(Number(typed)) || CAD_UPDATE_DELAY_DAYS.min))

export function OfficeUpdatesCard({ initial, canEdit, save = saveOfficeUpdates, seesComputers, computers }: OfficeUpdatesCardProps): JSX.Element {
  const t = useTranslations(cadUpdatesCopy)
  const { locale } = useLocale()
  const nameOf = usePlaceName()
  const [standing, setStanding] = useState(initial)
  const [mode, setMode] = useState<CadOfficeUpdateMode>(initial.choice.mode)
  const [delayDays, setDelayDays] = useState(initial.choice.mode === 'delayed' ? initial.choice.delayDays : FIRST_DELAY_DAYS)
  const [first, setFirst] = useState(firstOf(initial.choice))
  const [saving, setSaving] = useState(false)
  const chosen = choiceOf(mode, delayDays, first, standing)
  const { newest, set } = standing

  const store = async (choice: CadOfficeUpdates): Promise<void> => {
    setSaving(true)
    try {
      setStanding(await save(choice))
      toast.success(t('card.saved'))
    } catch {
      toast.error(t('card.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card id={OFFICE_UPDATES_ANCHOR} className="scroll-mt-6" data-testid="office-updates">
      <CardHeader>
        <CardTitle>{nameOf('officeUpdates')}</CardTitle>
        <CardDescription className="text-pretty">{t('card.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <RadioGroup value={mode} onValueChange={(value) => setMode(value as CadOfficeUpdateMode)} disabled={!canEdit || saving} aria-label={nameOf('officeUpdates')}>
          {CAD_OFFICE_UPDATE_MODES.map((value) => (
            <div key={value} className="flex items-start gap-3">
              <RadioGroupItem value={value} id={`office-updates-${value}`} data-attr={`office-updates-${value}`} className="mt-0.5" />
              <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
                <Label htmlFor={`office-updates-${value}`} className="leading-5">
                  {t(`card.${value}`, { days: delayDays })}
                </Label>
                <Arrival className="self-stretch">
                  {value === 'delayed' && mode === 'delayed' && (
                    <label className="text-muted-foreground flex items-center gap-2 text-sm">
                      {t('card.delayDays')}
                      <Input
                        type="number"
                        min={CAD_UPDATE_DELAY_DAYS.min}
                        max={CAD_UPDATE_DELAY_DAYS.max}
                        value={delayDays}
                        onChange={(event) => setDelayDays(boundedDays(event.target.value))}
                        disabled={!canEdit || saving}
                        className="h-8 w-20"
                        data-testid="office-updates-days"
                      />
                    </label>
                  )}
                </Arrival>
              </div>
            </div>
          ))}
        </RadioGroup>
        <Arrival>
          {mode === 'manual' && <p className="text-muted-foreground text-sm text-pretty"><InboxSentence say={(inbox) => t('card.manualHint', { inbox })} /></p>}
        </Arrival>
        {seesComputers && (
          <MoreInPlace label={mode !== 'automatic' && first.length > 0 ? t('card.firstCount', { count: first.length }) : t('card.first')} data-attr="office-updates-first">
            {mode === 'automatic' ? (
              <p className="text-muted-foreground text-sm text-pretty">
                {t('card.firstAllAtOnce', { automatic: t('card.automatic'), delayed: t('card.delayed', { days: delayDays }), manual: t('card.manual') })}
              </p>
            ) : (
              <>
                <p className="text-muted-foreground text-sm text-pretty">{t('card.firstText')}</p>
                <FirstComputers chosen={first} onChange={setFirst} disabled={!canEdit || saving} client={computers} />
              </>
            )}
          </MoreInPlace>
        )}
        <MoreInPlace label={t('card.how')} data-attr="office-updates-how">
          <p className="text-muted-foreground text-sm text-pretty">{t('card.howText')}</p>
          <p className="text-muted-foreground text-sm text-pretty">
            <InboxSentence say={(inbox) => t('card.told', { inbox })} />
          </p>
          <p className="text-muted-foreground text-sm text-pretty">{t('card.toDo')}</p>
          <p className="text-muted-foreground text-sm text-pretty">
            <ItTextSentence say={(itText) => t('card.off', { manual: t('card.manual'), itText })} data-attr="office-updates-it-text" />
          </p>
        </MoreInPlace>
        <p className="text-sm" data-testid="office-updates-newest">
          {newest === null
            ? t('card.none')
            : t(newest.withdrawn ? 'card.newestWithdrawn' : 'card.newest', { version: newest.version, time: formatMomentNamingToday(newest.publishedAt, locale) })}
        </p>
        <Arrival>
          {standing.choice.mode === 'manual' && newest && !newest.withdrawn && officeSaidYesTo(standing.choice, newest.version) && (
            <p className="text-muted-foreground text-sm">{t('card.approved', { version: newest.version })}</p>
          )}
        </Arrival>
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <BusyButton type="button" size="sm" busy={saving} busyLabel={t('card.saving')} disabled={sameChoice(chosen, standing.choice)} onClick={() => void store(chosen)} data-attr="office-updates-save">
              {t('card.save')}
            </BusyButton>
            {standing.choice.mode === 'manual' && mode === 'manual' && newest && !newest.withdrawn && !officeSaidYesTo(standing.choice, newest.version) && (
              <BusyButton
                type="button"
                size="sm"
                variant="secondary"
                busy={saving}
                busyLabel={t('card.saving')}
                onClick={() => void store({ mode: 'manual', approvedVersion: newest.version, ...triedOn(firstOf(standing.choice)) })}
                data-attr="office-updates-approve"
              >
                {t('card.approve', { version: newest.version })}
              </BusyButton>
            )}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">{t('card.readOnly')}</p>
        )}
        {set && (
          <p className="text-meta text-muted-foreground">
            {set.by
              ? t('card.chosenBy', { name: set.by, time: formatMomentNamingToday(set.chosenAt, locale) })
              : t('card.chosen', { time: formatMomentNamingToday(set.chosenAt, locale) })}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
