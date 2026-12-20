import { inInterval } from '../chain/territory-chain'
import { nameOf, provisionAddressOf } from '../chain/text'
import type { Deviation, EditionBinding, EditionBindings } from './resolve'
import { MAX_BINDING_PERIODS, MAX_BINDING_TERRITORIES, MAX_DEVIATIONS, type ContextEditionBinding } from './wire'

interface Period {
  since: string | null
  until: string | null
  deviations: readonly string[]
  started: EditionBinding
}

export function dayBefore(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

function named(deviations: readonly Deviation[]): string[] {
  const provisions = deviations.map((deviation) => nameOf(deviation.provision)).filter((provision) => provision.length > 0)
  return [...new Set(provisions)].slice(0, MAX_DEVIATIONS)
}

function deviationsOn(deviations: readonly Deviation[], date: string): string[] {
  return named(deviations.filter((deviation) => inInterval(date, deviation.validFrom, deviation.validTo)))
}

function deviationsWithin(deviations: readonly Deviation[], from: string | null, to: string | null): string[] {
  return named(
    deviations.filter(
      (deviation) => (!deviation.validTo || !from || deviation.validTo > from) && (!to || !deviation.validFrom || deviation.validFrom < to),
    ),
  )
}

function sameRun(binding: EditionBinding, other: EditionBinding, territoryId: string): boolean {
  return other.editionId === binding.editionId && other.territoryIds.includes(territoryId)
}

export interface Run {
  from: string | null
  to: string | null
  first: EditionBinding
}

export function runOf(held: EditionBindings, binding: EditionBinding, territoryId: string): Run {
  const seen = new Set([binding])
  const walk = (edge: (end: EditionBinding) => string | null, joins: (other: EditionBinding, at: string) => boolean) => {
    for (let end = binding; ; ) {
      const at = edge(end)
      const found = at === null ? undefined : held.bindings.find((other) => !seen.has(other) && sameRun(binding, other, territoryId) && joins(other, at))
      if (!found) return end
      seen.add(found)
      end = found
    }
  }
  const first = walk((end) => end.validFrom, (other, at) => other.validTo === at)
  const last = walk((end) => end.validTo, (other, at) => other.validFrom === at)
  return { from: first.validFrom, to: last.validTo, first }
}

function stated(held: EditionBindings, { law }: EditionBinding, territoryId: string, period: Period): ContextEditionBinding {
  return {
    territory: nameOf(held.territoryNames.get(territoryId) ?? territoryId),
    workId: law.workId,
    designation: law.designation ? nameOf(law.designation) : null,
    title: nameOf(law.title),
    address: nameOf(law.provision) ? provisionAddressOf(law, law.provision) : null,
    since: period.since,
    sourceUrl: law.sourceUrl,
    ...(period.until ? { until: period.until } : {}),
    ...(period.deviations.length > 0 ? { deviations: [...period.deviations] } : {}),
    ...transitionOf(period.started),
  }
}

function transitionOf({ transition, validFrom }: EditionBinding): Pick<ContextEditionBinding, 'transition'> {
  const pendingOn = transition?.pendingOn ?? validFrom
  if (!transition || !pendingOn) return {}
  return { transition: { pending: transition.pending, pendingOn, provision: nameOf(transition.provision) } }
}

const byTerritory = (a: ContextEditionBinding, b: ContextEditionBinding) =>
  a.territory.localeCompare(b.territory, 'en') || (a.since ?? '').localeCompare(b.since ?? '', 'en')

export interface EditionPeriods {
  bindings: ContextEditionBinding[]
  periods: ContextEditionBinding[]
}

export function periodsOf(held: EditionBindings, date: string): Map<string, EditionPeriods> {
  const found = new Map<string, EditionPeriods>()
  for (const binding of held.bindings) {
    const { editionId, validFrom, validTo, deviations = [] } = binding
    const entry = found.get(editionId) ?? { bindings: [], periods: [] }
    const onTheDay = inInterval(date, validFrom, validTo)
    for (const territoryId of binding.territoryIds) {
      if (onTheDay) {
        const run = runOf(held, binding, territoryId)
        const until = run.to ? dayBefore(run.to) : null
        entry.bindings.push(stated(held, binding, territoryId, { since: run.from, until, deviations: deviationsOn(deviations, date), started: run.first }))
      } else {
        const until = validTo ? dayBefore(validTo) : null
        entry.periods.push(stated(held, binding, territoryId, { since: validFrom, until, deviations: deviationsWithin(deviations, validFrom, validTo), started: binding }))
      }
    }
    found.set(editionId, entry)
  }
  return new Map(
    [...found].map(([editionId, { bindings, periods }]) => [
      editionId,
      { bindings: bindings.sort(byTerritory).slice(0, MAX_BINDING_TERRITORIES), periods: periods.sort(byTerritory).slice(0, MAX_BINDING_PERIODS) },
    ]),
  )
}
