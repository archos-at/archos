'use client'

import type { JSX } from 'react'
import { PlaceMarks, type PlaceMark } from '@/components/place-marks'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isMinor } from '@/lib/documents/revision-compare-types'
import type { PageSize, PageSource } from './types'
import { useInkUnder } from './use-ink-under'
import type { NumberedRegion } from './lib/regions'
import type { StageFindings } from './finding-places'
import type { ActiveRegion } from './use-active-region'

export interface RegionBoxesProps {
  regions: readonly NumberedRegion[]
  source: PageSource
  page: number
  size: PageSize
  scale: number
  /** Which way of comparing this sheet is drawn in; the marks appear anew with it. */
  view: string
  activeRegion: ActiveRegion
  findings?: StageFindings | null
  /** The older sheet repeats the marks of the newer one, so only a pointer reaches them there. */
  repeated?: boolean
}

export function RegionBoxes({ regions, source, page, size, scale, view, activeRegion, findings, repeated = false }: RegionBoxesProps): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const openings = findings?.openings ?? []
  const { ink, read } = useInkUnder(source, page, scale > 0 ? size.width / scale : 0, view, regions.length + openings.length > 0)
  const { active, pinned, preview, pin } = activeRegion
  const marks: PlaceMark[] = [
    ...regions.map(({ number, region }) => ({
      key: `change-${number}`,
      sign: number,
      words: region.label,
      name: t('compare.changeTag', { number, label: region.label }),
      box: region,
      quiet: isMinor(region),
      active: active === number,
      pressed: pinned === number,
      preview: (on: boolean) => preview(on ? number : null),
      press: () => pin(pinned === number ? null : number),
      data: { 'data-testid': repeated ? 'compare-region-older' : 'compare-region', 'data-attr': 'compare-region', 'data-region': number },
    })),
    ...openings.map(({ key, box, words, name, apart, active: lit, pressed }) => ({
      key,
      sign: '!',
      words,
      name,
      box,
      quiet: !apart,
      active: lit,
      pressed,
      preview: (on: boolean) => findings?.preview(on ? key : null),
      press: () => findings?.choose(pressed ? null : key),
      data: { 'data-testid': 'compare-opening-place', 'data-attr': 'compare-opening-place', 'data-finding': key },
    })),
  ]
  return marks.length > 0 ? <PlaceMarks marks={marks} size={size} ink={ink} ready={read} repeated={repeated} /> : null
}
