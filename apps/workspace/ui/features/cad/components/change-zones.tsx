'use client'

import { Fragment, useMemo, type JSX } from 'react'
import { AlertTriangle, Link2 } from 'lucide-react'
import { FactLine, type FactTone } from '@/components/ui/fact-line'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadOutdatedZone } from '@/lib/cad/wire'
import { useElementWords } from '../hooks/use-element-words'
import { decisionOf, type ChangeOnCard } from '../lib/change-decision'
import { ShowInModel } from './show-in-model'

const NAMED_ZONES = 3

const AREA = 'General_Area'

const saidOf = ({ number, name, elementId }: CadOutdatedZone): string =>
  [number, name].filter(Boolean).join(' ') || elementId || ''

function useZoneNames(): (zones: readonly CadOutdatedZone[], unnamed: (zone: CadOutdatedZone) => string) => string[] {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const withArea = (zone: CadOutdatedZone, name: string): string => {
    if (!zone.area) return name
    const { before, after } = words.pair(zone.area.before, zone.area.after ?? zone.area.before, AREA)
    return zone.area.after === null ? t('change.zoneAreaBefore', { name, before }) : t('change.zoneArea', { name, before, after })
  }
  return (zones, unnamed) => {
    const names = zones.slice(0, NAMED_ZONES).map((zone) => withArea(zone, saidOf(zone) || unnamed(zone)))
    const more = zones.length - names.length
    return names.map((name, at) => (at < names.length - 1 ? `${name},` : more > 0 ? `${name} ${t('change.moreConflicts', { count: more })}` : name))
  }
}

/** The rooms that change along, by name and area where every one has a name. */
export function ZonesLine({
  says,
  zones,
  testId,
  tone,
}: {
  says: 'change.zonesPlanned' | 'change.zonesUpdated'
  zones: readonly CadOutdatedZone[]
  testId: string
  tone?: FactTone
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const nameZones = useZoneNames()
  if (zones.length === 0) return null
  const said = t(says, { count: zones.length })
  return (
    <FactLine icon={Link2} tone={tone} testId={testId}>
      {zones.every(saidOf) ? `${said}: ` : said}
      {zones.every(saidOf) &&
        nameZones(zones, () => '').map((name, at) => (
          <Fragment key={zones[at].guid}>
            {at > 0 && ' '}
            <span className="inline-block max-w-full">{name}</span>
          </Fragment>
        ))}
    </FactLine>
  )
}

export function AppliedZones({ change }: { change: ChangeOnCard }): JSX.Element {
  const { following, updated, left } = decisionOf(change).zones
  return (
    <>
      <ZonesLine says="change.zonesPlanned" zones={following} testId="cad-zones-following" />
      <ZonesLine says="change.zonesUpdated" zones={updated} testId="cad-zones-updated" />
      {left.length > 0 && <ZonesLeft change={change} zones={left} />}
    </>
  )
}

/** The rooms that still show their old area, by name, where they are, and what to do about it. */
function ZonesLeft({ change, zones }: { change: ChangeOnCard; zones: readonly CadOutdatedZone[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameZones = useZoneNames()
  const guids = useMemo(() => zones.map(({ guid }) => guid), [zones])
  const whereItIs = ({ story }: CadOutdatedZone): string =>
    typeof story === 'number' ? `${t('table.noId')} (${t('table.story', { index: story })})` : t('table.noId')
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5" data-testid="cad-zones-left">
      <FactLine icon={AlertTriangle} tone="warning">
        {t('change.zonesLeft', { count: zones.length, names: nameZones(zones, whereItIs).join(' ') })}{' '}
        <span className="font-normal">{t('change.zonesLeftDo', { count: zones.length })}</span>
      </FactLine>
      <ShowInModel projectId={change.projectId} changeId={`${change.id}-zones`} guids={guids} view="plan" label={t('shown.showRooms', { count: zones.length })} />
    </div>
  )
}
