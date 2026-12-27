'use client'

import type { JSX, ReactNode } from 'react'
import { bindingOn, nextChange, summaryOf, summaryOn, type LawMap, type LawMapEdition, type LawMapStatement } from '@/lib/base-knowledge/platform/law-map'
import { useTranslations } from '@/i18n'
import type { Translator } from '@/i18n'
import { lawMapCopy } from '@/i18n/namespaces/law-map'
import type { ReviewUnit } from '@/lib/base-knowledge/platform/law-map-review'
import { AddLine, Branch, hostOf, Opening, OutlineRow, SourceQuote, Unfold, useDate } from './law-map-atoms'
import { ConfirmBar, type ConfirmContext } from './law-map-confirm'
import { AddActForm, AddEditionForm } from './law-map-add-forms'
import { namer, RecordBody } from './law-map-record'
import type { SourceStatusView } from '@/lib/base-knowledge/platform/source-service'
import type { AttachedTextView } from '@/lib/base-knowledge/platform/text-wire'
import { ManifestationText } from './manifestation-text'
import { Entries, Sources } from './law-map-entries'

const designationOf = (map: LawMap, workId: string): string => map.topics.find((topic) => topic.workId === workId)?.designation ?? workId

function statementEditions(map: LawMap, statement: LawMapStatement) {
  return statement.cells.flatMap((cell) => {
    const edition = map.editions.get(cell.editionId)
    return edition ? [{ topicWorkId: cell.topicWorkId, edition }] : []
  })
}

function exceptionsText(map: LawMap, exceptions: readonly { topicWorkId?: string; topic?: { workId: string }; edition: LawMapEdition }[]): string {
  return exceptions.map((one) => `${designationOf(map, one.topic?.workId ?? one.topicWorkId ?? '')} ${one.edition.label}`).join(', ')
}

interface Outline {
  map: LawMap
  units: ReadonlyMap<string, ReviewUnit>
  confirm: ConfirmContext
  texts: TextContext
  open: string | null
  flip: (key: string) => void
  t: Translator
  today: string
}

export interface TextContext {
  requestId: string
  countryId: string
  byRecord: ReadonlyMap<string, AttachedTextView>
  canAttach: boolean
  onAttached: () => void
}

function TextOf({ o, recordId }: { o: Outline; recordId: string }): JSX.Element {
  return <ManifestationText requestId={o.texts.requestId} countryId={o.texts.countryId} recordId={recordId} text={o.texts.byRecord.get(recordId)} canAttach={o.texts.canAttach} onAttached={o.texts.onAttached} />
}

const marks = (unit: ReviewUnit | undefined) => ({ attention: unit?.review === 'open', confirmed: unit?.review === 'accepted' })

/** The yes or no, after every entry it covers; a kind's records are already said in words above it. */
function Decide({ o, unitKey, yes }: { o: Outline; unitKey: string; yes: string }): JSX.Element | null {
  const unit = o.units.get(unitKey)
  if (!unit) return null
  return (
    <>
      {unit.kind === 'kind' ? <Sources revisions={unit.revisions} captures={o.confirm.captures} /> : <Entries unit={unit} map={o.map} captures={o.confirm.captures} />}
      <ConfirmBar unit={unit} context={o.confirm} yes={yes} />
    </>
  )
}

function StatementBody({ o, statement }: { o: Outline; statement: LawMapStatement }): JSX.Element {
  const { map, t } = o
  const date = useDate()
  const summary = summaryOf(statementEditions(map, statement))
  const editions = summary.main ? (summary.exceptions.length ? t('editionsWithExceptions', { edition: summary.main.label, exceptions: exceptionsText(map, summary.exceptions) }) : summary.main.label) : '–'
  return (
    <Unfold>
      <p className="text-base">
        {t('says', { act: statement.provision ?? statement.actTitle, editions, territory: map.territories.get(statement.territoryId)?.name ?? statement.territoryId, date: date(statement.validFrom) })}
      </p>
      <div className="flex flex-col gap-2">
        <span className="text-muted-foreground text-xs">{t(`sourceKind.${statement.sourceKind}`)}</span>
        {statement.sources.map((source) => (
          <SourceQuote key={`${source.url}|${source.quote ?? ''}`} {...source} />
        ))}
      </div>
      <p className="text-muted-foreground">
        {statement.deviations.length === 0
          ? t('noDeviations')
          : statement.deviations.map((deviation) => t('deviationAt', { edition: map.editions.get(deviation.editionId)?.label ?? deviation.editionId, anchors: deviation.anchors.join(', ') })).join(' · ')}
      </p>
      <Decide o={o} unitKey={statement.key} yes={t('yesStatement')} />
    </Unfold>
  )
}

function EditionLine({ o, edition, name }: { o: Outline; edition: LawMapEdition; name: (id: string) => string }): JSX.Element {
  const { map, t, today } = o
  const date = useDate()
  const territoryIds = [...new Set(map.statements.map((statement) => statement.territoryId))]
  const lands = territoryIds.filter((id) => bindingOn(map, id, edition.workId, today)?.cell.editionId === edition.id).map((id) => map.territories.get(id)?.name ?? id)
  return (
    <li className="flex flex-col gap-0.5" data-testid={`edition-${edition.id}`}>
      <span>
        {name(edition.id)}
        {edition.issuedOn ? <span className="text-muted-foreground">{` · ${t('published', { date: date(edition.issuedOn) })}`}</span> : null}
      </span>
      {edition.manifestationIds.length > 0 ? edition.manifestationIds.map((recordId) => <TextOf key={recordId} o={o} recordId={recordId} />) : <span className="text-muted-foreground text-xs">{t('noText')}</span>}
      <span className="text-muted-foreground text-xs">{lands.length ? t('bindsIn', { territories: lands.join(', ') }) : t('bindsNowhere')}</span>
    </li>
  )
}

function BatchRow({ o, unit, name }: { o: Outline; unit: ReviewUnit; name: (id: string) => string }): JSX.Element {
  const { map, t } = o
  const editions = unit.revisions.filter((revision) => revision.type === 'edition').flatMap((revision) => map.editions.get(revision.recordId) ?? [])
  const texts = unit.revisions.filter((revision) => revision.type === 'manifestation').length
  const hosts = [...new Set(editions.flatMap((edition) => (edition.text?.url ? [hostOf(edition.text.url)] : [])))]
  return (
    <Openable o={o} id={unit.key} row={(isOpen, onClick) => <OutlineRow size="sm" name={unit.label} meta={hosts.length ? t('fromHosts', { hosts: hosts.join(', ') }) : undefined} value={t('batchHolds', { editions: editions.length, texts })} {...marks(unit)} expanded={isOpen} onClick={onClick} testId={`row-${unit.key}`} />}>
      <Unfold>
        <ul className="flex flex-col gap-2">
          {editions.sort((a, b) => name(a.workId).localeCompare(name(b.workId), undefined, { numeric: true })).map((edition) => (
            <EditionLine key={edition.id} o={o} edition={edition} name={name} />
          ))}
        </ul>
        <Decide o={o} unitKey={unit.key} yes={t('yesBatch', { count: editions.length })} />
      </Unfold>
    </Openable>
  )
}

function Openable({ o, id, row, children }: { o: Outline; id: string; row: (open: boolean, onClick: () => void) => ReactNode; children: ReactNode }): JSX.Element {
  const isOpen = o.open === id
  return (
    <Opening id={`row-${id}`} open={isOpen} row={row(isOpen, () => o.flip(id))}>
      {children}
    </Opening>
  )
}

function OwnLaw({ o, statutes, statements }: { o: Outline; statutes: LawMap['statutes']; statements: LawMapStatement[] }): JSX.Element {
  const { map, t } = o
  const date = useDate()
  return (
    <>
      {statutes.map((statute) => (
        <Openable key={statute.workId} o={o} id={`statute:${statute.workId}`} row={(isOpen, onClick) => <OutlineRow size="sm" name={statute.title} meta={t('buildingLaw')} value={statute.designation} muted {...marks(o.units.get(`statute:${statute.workId}`))} expanded={isOpen} onClick={onClick} />}>
          <Unfold>
            {statute.url ? (
              <a href={statute.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                {statute.url}
              </a>
            ) : null}
            <Decide o={o} unitKey={`statute:${statute.workId}`} yes={t('yesStatute')} />
          </Unfold>
        </Openable>
      ))}
      {statements.map((statement) => {
        const summary = summaryOf(statementEditions(map, statement))
        return (
          <Openable
            key={statement.key}
            o={o}
            id={statement.key}
            row={(isOpen, onClick) => (
              <OutlineRow size="sm" name={statement.provision ?? statement.actTitle} meta={t('fromDate', { date: date(statement.validFrom) })} value={summary.main?.label} exceptions={exceptionsText(map, summary.exceptions)} {...marks(o.units.get(statement.key))} expanded={isOpen} onClick={onClick} testId={`statement-${statement.key}`} />
            )}
          >
            <StatementBody o={o} statement={statement} />
          </Openable>
        )
      })}
    </>
  )
}

const byStart = (a: LawMapStatement, b: LawMapStatement): number => (a.validFrom ?? '').localeCompare(b.validFrom ?? '')
const statutesOn = (map: LawMap, territoryId: string) => map.statutes.filter((statute) => statute.territoryId === territoryId)
const statementsOn = (map: LawMap, territoryId: string) => map.statements.filter((statement) => statement.territoryId === territoryId).sort(byStart)

function BelowRegion({ o, territoryId }: { o: Outline; territoryId: string }): JSX.Element | null {
  const { map, t } = o
  const territory = map.territories.get(territoryId)
  if (!territory || territory.children.length === 0) return null
  const lawful = territory.children.filter((id) => [...under(map, id)].some((one) => statementsOn(map, one).length > 0 || statutesOn(map, one).length > 0))
  return (
    <>
      <OutlineRow size="sm" muted name={t('below', { count: territory.children.length })} value={lawful.length === 0 ? t('sameAs', { territory: territory.name }) : t('ownLaw', { count: lawful.length })} />
      {lawful.map((id) => (
        <div key={id}>
          <OutlineRow size="sm" name={map.territories.get(id)?.name ?? id} />
          <Branch>
            <OwnLaw o={o} statutes={statutesOn(map, id)} statements={statementsOn(map, id)} />
            <BelowRegion o={o} territoryId={id} />
          </Branch>
        </div>
      ))}
    </>
  )
}

function under(map: LawMap, id: string): Set<string> {
  const ids = new Set<string>()
  const walk = (one: string): void => {
    ids.add(one)
    map.territories.get(one)?.children.forEach(walk)
  }
  walk(id)
  return ids
}

export function regionsOf(map: LawMap): string[] {
  const root = map.territories.get(map.countryId)
  return root ? root.children : map.rootIds
}

export function branchesOf(map: LawMap, unit: ReviewUnit): string[] {
  const regionFor = (territoryId: string): string[] => {
    if (territoryId === map.countryId && map.territories.has(territoryId)) return []
    const region = regionsOf(map).find((id) => under(map, id).has(territoryId))
    return [region ?? 'unplaced']
  }
  if (unit.kind === 'statement') return regionFor(map.statements.find((one) => one.key === unit.key)?.territoryId ?? '')
  if (unit.kind === 'statute') return regionFor(map.statutes.find((statute) => `statute:${statute.workId}` === unit.key)?.territoryId ?? '')
  if (unit.kind === 'batch') return ['works']
  if (unit.kind === 'kind') return ['others']
  return []
}

export interface AddContext {
  countryId: string
  sources: readonly SourceStatusView[]
  onAdded: () => void
}

function AddRow({ o, id, label, children }: { o: Outline; id: string; label: string; children: (close: () => void) => ReactNode }): JSX.Element {
  return o.open === id ? <>{children(() => o.flip(id))}</> : <AddLine label={label} onClick={() => o.flip(id)} testId={id} />
}

export function LawMapOutline({ map, units, confirm, texts, add, today, rootName, expanded, toggle, open, setOpen }: {
  map: LawMap
  add: AddContext | null
  units: ReadonlyMap<string, ReviewUnit>
  confirm: ConfirmContext
  texts: TextContext
  today: string
  rootName: string
  expanded: ReadonlySet<string>
  toggle: (id: string) => void
  open: string | null
  setOpen: (id: string | null) => void
}): JSX.Element {
  const t = useTranslations(lawMapCopy)
  const date = useDate()
  const o: Outline = { map, units, confirm, texts, open, flip: (id) => setOpen(open === id ? null : id), t, today }

  const rootId = map.countryId
  const root = map.territories.get(rootId)
  const regions = regionsOf(map)
  const placed = new Set([...(root ? [rootId] : []), ...regions.flatMap((id) => [...under(map, id)])])
  const unplaced = map.statements.filter((statement) => !placed.has(statement.territoryId)).sort(byStart)
  const unplacedStatutes = map.statutes.filter((statute) => !placed.has(statute.territoryId))
  const others = [...units.values()].filter((unit) => unit.kind === 'kind')
  const batches = [...units.values()].filter((unit) => unit.kind === 'batch')
  const name = namer(map, [...units.values()].flatMap((unit) => unit.revisions))
  const regionsUnit = units.get('regions')
  const isOpen = (key: string): boolean => units.get(key)?.review === 'open'
  const waiting = (within: (territoryId: string) => boolean): boolean =>
    map.statements.some((statement) => within(statement.territoryId) && isOpen(statement.key)) || map.statutes.some((statute) => within(statute.territoryId) && isOpen(`statute:${statute.workId}`))

  return (
    <div className="flex flex-col" data-testid="law-map-outline">
      <Openable o={o} id="regions" row={(isOpen, onClick) => <OutlineRow name={root?.name ?? rootName} size="lg" {...marks(regionsUnit)} expanded={isOpen} onClick={regionsUnit ? onClick : undefined} />}>
        <Unfold>
          <p>{t('regionsSay', { count: map.territories.size, names: [...map.territories.values()].map((territory) => territory.name).join(', ') })}</p>
          <Decide o={o} unitKey="regions" yes={t('yesRegions')} />
        </Unfold>
      </Openable>
      <p className="text-muted-foreground mb-5 max-w-prose text-sm">{t('lead')}</p>
      <Branch>
        {root ? <OwnLaw o={o} statutes={statutesOn(map, rootId)} statements={statementsOn(map, rootId)} /> : null}
        {regions.map((id) => {
          const territory = map.territories.get(id)
          const now = summaryOn(map, id, today)
          const coming = nextChange(map, id, today)
          const comingSummary = coming ? summaryOf(statementEditions(map, coming)) : null
          const statements = statementsOn(map, id)
          const inside = under(map, id)
          return (
            <Opening
              key={id}
              open={expanded.has(id)}
              row={<OutlineRow
                name={territory?.name ?? id}
                value={now.main?.label}
                exceptions={exceptionsText(map, now.exceptions)}
                coming={comingSummary?.main ? t('coming', { edition: comingSummary.main.label, date: date(coming?.validFrom ?? null) }) : undefined}
                attention={waiting((territoryId) => inside.has(territoryId))}
                expanded={expanded.has(id)}
                onClick={() => toggle(id)}
                testId={`region-${id}`}
              />}
            >
              <Branch>
                {statements.length === 0 ? <p className="text-muted-foreground py-2.5 text-sm">{t('noActs')}</p> : null}
                <OwnLaw o={o} statutes={statutesOn(map, id)} statements={statements} />
                {add ? (
                  <AddRow o={o} id={`add-act-${id}`} label={t('addActTo', { region: territory?.name ?? id })}>
                    {(close) => <AddActForm map={map} territoryId={id} countryId={add.countryId} sources={add.sources} onAdded={add.onAdded} onCancel={close} />}
                  </AddRow>
                ) : null}
                <BelowRegion o={o} territoryId={id} />
              </Branch>
            </Opening>
          )
        })}
        {unplaced.length + unplacedStatutes.length > 0 ? (
          <Opening open={expanded.has('unplaced')} row={<OutlineRow name={t('unplaced')} value={t('ownActs', { count: unplaced.length + unplacedStatutes.length })} attention={waiting((territoryId) => !placed.has(territoryId))} expanded={expanded.has('unplaced')} onClick={() => toggle('unplaced')} testId="unplaced" />}>
            <Branch>
              <OwnLaw o={o} statutes={unplacedStatutes} statements={unplaced} />
            </Branch>
          </Opening>
        ) : null}
        {batches.length > 0 ? (
          <Opening open={expanded.has('works')} className="mt-5" row={<OutlineRow name={t('works')} meta={t('worksMeta')} value={t('batches', { count: batches.length })} attention={batches.some((unit) => unit.review === 'open')} expanded={expanded.has('works')} onClick={() => toggle('works')} testId="works" />}>
            <Branch>
              {batches.map((unit) => (
                <BatchRow key={unit.key} o={o} unit={unit} name={name} />
              ))}
              {add
                ? map.topics.map((topic) => (
                    <AddRow key={topic.workId} o={o} id={`add-edition-${topic.workId}`} label={t('addEditionOf', { designation: topic.designation })}>
                      {(close) => <AddEditionForm workId={topic.workId} designation={topic.designation} countryId={add.countryId} onAdded={add.onAdded} onCancel={close} />}
                    </AddRow>
                  ))
                : null}
            </Branch>
          </Opening>
        ) : null}
        {others.length > 0 ? (
          <Opening open={expanded.has('others')} className="mt-5" row={<OutlineRow name={t('others')} value={t('records', { count: others.reduce((sum, unit) => sum + unit.revisions.length, 0) })} attention={others.some((unit) => unit.review === 'open')} expanded={expanded.has('others')} onClick={() => toggle('others')} testId="others" />}>
            <Branch>
              {others.map((unit) => (
                <Openable key={unit.key} o={o} id={unit.key} row={(isOpen, onClick) => <OutlineRow size="sm" name={t(`kinds.${unit.label}`)} value={t('records', { count: unit.revisions.length })} {...marks(unit)} expanded={isOpen} onClick={onClick} testId={`row-${unit.key}`} />}>
                  <Unfold>
                    {unit.revisions.map((revision) => (
                      <section key={revision.revisionId} className="flex flex-col gap-2 border-b pb-3 last:border-b-0">
                        <h3 className="font-medium">{name(revision.recordId)}</h3>
                        <RecordBody revision={revision} name={name} />
                        {revision.type === 'manifestation' ? <TextOf o={o} recordId={revision.recordId} /> : null}
                      </section>
                    ))}
                    <Decide o={o} unitKey={unit.key} yes={t('yesKind', { count: unit.revisions.length })} />
                  </Unfold>
                </Openable>
              ))}
            </Branch>
          </Opening>
        ) : null}
      </Branch>
    </div>
  )
}
