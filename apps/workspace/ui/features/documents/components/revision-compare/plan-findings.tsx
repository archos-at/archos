'use client'

import type { JSX, ReactNode } from 'react'
import { useCallback, useState } from 'react'
import { AlertTriangle, ArrowRight, Check, ChevronDown } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { SectionLabel } from '@/components/ui/section-label'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { CompareMove, CompareOpening } from '@/lib/documents/revision-compare-types'
import { cn } from '@/lib/utils'
import { movedKind, shiftParts, type MoveFinding, type OpeningFinding, type PlanFindings } from './lib/findings'
import type { CompareRegion } from './types'

export interface FindingWords {
  opening: (opening: CompareOpening) => { name: string; state: string }
  move: (move: CompareMove) => { title: string; note: string; measured: string }
}

export function useFindingWords(regions: readonly CompareRegion[]): FindingWords {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const opening = useCallback(
    (found: CompareOpening) => ({
      name: found.size ? `${found.tag} · ${found.size}` : found.tag,
      state: found.counterpart === 'wall' ? t(`compare.openings.wall.${found.side}`) : t('compare.openings.matched'),
    }),
    [t],
  )
  const move = useCallback(
    (found: CompareMove) => {
      const { unit, parts } = shiftParts(found)
      const number = new Intl.NumberFormat(locale, unit === 'm' ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })
      const said = parts.map(({ direction, value }) =>
        t(`compare.moves.${direction}`, {
          distance: t(unit === 'm' ? 'compare.moves.metres' : 'compare.moves.millimetres', { value: number.format(value) }),
        }),
      )
      const shift = said.length === 2 ? t('compare.moves.and', { first: said[0], second: said[1] }) : (said[0] ?? '')
      const kind = movedKind(found, regions)
      const what = kind ? t(`compare.kind.${kind}`) : t('compare.moves.something')
      return {
        title: t(unit === 'm' ? 'compare.moves.moved' : 'compare.moves.movedOnSheet', { what, shift }),
        note: found.scale ? t('compare.moves.scale', { scale: found.scale }) : t('compare.moves.noScale'),
        measured: t(unit === 'm' ? 'compare.moves.measured' : 'compare.moves.measuredOnSheet', { shift }),
      }
    },
    [t, locale, regions],
  )
  return { opening, move }
}

export interface PlanFindingsListProps {
  findings: PlanFindings
  words: FindingWords
  shown: string | null
  onShow: (key: string, page: number) => void
  only: 'openings' | 'moves'
}

export function PlanFindingsList({ findings, words, shown, onShow, only }: PlanFindingsListProps): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { apart, matched } = findings.openings
  const openings = apart.length + matched.length
  const page = (number: number): string | null => (findings.pages > 1 ? t('compare.openings.page', { page: number }) : null)
  const openingRow = ({ key, opening }: OpeningFinding): ReactNode => {
    const { name, state } = words.opening(opening)
    const wall = opening.counterpart === 'wall'
    return (
      <FindingRow
        key={key}
        finding={key}
        testId="compare-opening"
        shown={shown === key}
        label={t('compare.openings.show', { name, state })}
        glyph={wall ? <AlertTriangle className="text-warning size-4" aria-hidden /> : <Check className="text-success size-4" aria-hidden />}
        title={name}
        lines={[state, page(opening.page)]}
        onShow={() => onShow(key, opening.page)}
      />
    )
  }
  const moveRow = ({ key, move }: MoveFinding): ReactNode => {
    const { title, note } = words.move(move)
    return (
      <FindingRow
        key={key}
        finding={key}
        testId="compare-move"
        shown={shown === key}
        label={t('compare.moves.show', { title })}
        glyph={<ArrowRight className="text-muted-foreground size-4" aria-hidden />}
        title={title}
        lines={[note, page(move.page)]}
        onShow={() => onShow(key, move.page)}
      />
    )
  }
  if (only === 'openings' ? openings === 0 : findings.moves.length === 0) return null
  return (
    <>
      {only === 'openings' && (
        <section className="space-y-1" aria-labelledby="compare-openings-heading" data-testid="compare-openings">
          <SectionLabel as="h2" id="compare-openings-heading">
            {t('compare.openings.heading', { count: openings })}
          </SectionLabel>
          {apart.length > 0 && <ol className="space-y-0.5">{apart.map(openingRow)}</ol>}
          {matched.length > 0 && (
            <MatchedOpenings count={matched.length} holding={matched.find((found) => found.key === shown)?.key ?? null}>
              {matched.map(openingRow)}
            </MatchedOpenings>
          )}
        </section>
      )}
      {only === 'moves' && (
        <section className="space-y-1" aria-labelledby="compare-moves-heading" data-testid="compare-moves">
          <SectionLabel as="h2" id="compare-moves-heading">
            {t('compare.moves.heading', { count: findings.moves.length })}
          </SectionLabel>
          <ol className="space-y-0.5">{findings.moves.map(moveRow)}</ol>
        </section>
      )}
    </>
  )
}

function MatchedOpenings({ count, holding, children }: { count: number; holding: string | null; children: ReactNode }): JSX.Element {
  const t = useTranslations(filesCopy)
  const [open, setOpen] = useState<boolean | null>(null)
  const [held, setHeld] = useState(holding)
  if (held !== holding) {
    setHeld(holding)
    if (holding) setOpen(null)
  }
  const shown = open ?? holding !== null
  return (
    <Collapsible open={shown} onOpenChange={setOpen}>
      <CollapsibleTrigger
        data-testid="compare-openings-matched"
        data-attr="compare-openings-matched"
        className="text-muted-foreground hover:text-foreground touch-target flex items-center gap-1.5 rounded-control px-2 py-1 text-xs transition-colors duration-quick ease-out"
      >
        <Check className="text-success size-3 shrink-0" aria-hidden />
        {t('compare.openings.matchedFold', { count })}
        <ChevronDown
          aria-hidden
          className={cn('size-3 shrink-0 transition-transform duration-quick ease-out motion-reduce:transition-none', shown && 'rotate-180')}
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ol className="space-y-0.5 pt-0.5">{children}</ol>
      </CollapsibleContent>
    </Collapsible>
  )
}

function FindingRow({
  finding,
  testId,
  shown,
  label,
  glyph,
  title,
  lines,
  onShow,
}: {
  finding: string
  testId: string
  shown: boolean
  label: string
  glyph: ReactNode
  title: string
  lines: Array<string | null>
  onShow: () => void
}): JSX.Element {
  return (
    <li>
      <button
        type="button"
        data-testid={testId}
        data-attr={testId}
        data-finding={finding}
        aria-pressed={shown}
        aria-label={label}
        onClick={onShow}
        className={cn(
          'duration-quick flex w-full items-start gap-2 rounded-control p-2 text-left text-sm transition-colors ease-out hover:bg-hover pointer-coarse:min-h-11',
          shown && 'bg-selected hover:bg-selected',
        )}
      >
        <span className="flex size-5 shrink-0 items-center justify-center">{glyph}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium tabular-nums">{title}</span>
          {lines.map(
            (line) =>
              line && (
                <span key={line} className="text-muted-foreground mt-0.5 block text-xs leading-relaxed">
                  {line}
                </span>
              ),
          )}
        </span>
      </button>
    </li>
  )
}
