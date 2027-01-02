'use client'

import { Fragment, useId, type JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import {
  drawingOf,
  layerDifferences,
  type Composite,
  type Layer,
  type LayerChange,
} from '../lib/composites'

const HEIGHT = 30
const GAP = 8
const WIDEST = 220
const TEXT = 56
const ZIGZAG = 5

type Named = Composite & { name: string }

export function WallLayers({ change, proposed }: { change: LayerChange; proposed: boolean }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const centimetres = (metres: number): string =>
    `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(metres * 100)} cm`
  const differences = layerDifferences(change)
  return (
    <div className="mx-auto flex w-full max-w-[17.25rem] flex-col gap-2">
      <div className="flex flex-col gap-1 text-xs">
        {change.before && (
          <p className="text-muted-foreground text-pretty [overflow-wrap:anywhere]" aria-hidden>
            {t(change.had.count < change.had.total ? 'plan.wall.wasMost' : 'plan.wall.was', { name: change.before.name, ...change.had })}
          </p>
        )}
        <WallCuts change={change} centimetres={centimetres} />
        <p className="font-medium text-pretty [overflow-wrap:anywhere]" aria-hidden>
          {t('plan.wall.becomes', { name: change.after.name })}
        </p>
      </div>
      {differences.length > 0 && (
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 text-xs">
          {differences.map(({ name, before, after }) => (
            <Fragment key={name}>
              <dt className="truncate text-muted-foreground">{name}</dt>
              <dd className="text-right font-medium tabular-nums">
                {before === null
                  ? t('plan.wall.comes', { thickness: centimetres(after ?? 0) })
                  : after === null
                    ? t('plan.wall.goes', { thickness: centimetres(before) })
                    : t('plan.wall.changes', {
                        before: centimetres(before),
                        after: centimetres(after),
                      })}
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
      {proposed && change.after.isNew && (
        <p className="text-xs text-muted-foreground">
          {t('plan.wall.isNew', { name: change.after.name })}
        </p>
      )}
    </div>
  )
}

/** The wall cut through before and after, to one scale and laid on the same reference line. */
function WallCuts({
  change: { before, after },
  centimetres,
}: {
  change: LayerChange
  centimetres: (metres: number) => string
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const id = useId()
  const walls = before ? [before, after] : [after]
  const lined = walls.every((wall) => typeof wall.reference === 'number')
  const outside = (wall: Named): number => (lined ? (wall.reference ?? 0) : 0)
  const reach = Math.max(...walls.map(outside))
  const inside = Math.max(...walls.map((wall) => wall.thickness - outside(wall)))
  const scale = WIDEST / (reach + inside)
  const height = walls.length * HEIGHT + (walls.length - 1) * GAP
  const words = walls.map((wall, index) =>
    t(`plan.wall.${index === walls.length - 1 ? 'after' : 'before'}`, {
      name: wall.name,
      thickness: centimetres(wall.thickness),
    })
  )
  return (
    <svg
      viewBox={`-1 -4 ${WIDEST + TEXT} ${height + 8}`}
      className="block h-auto w-full"
      role="img"
      aria-label={words.join('. ')}
      data-testid="cad-wall-layers"
    >
      <defs>
        <pattern
          id={id}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line x1="0" y1="0" x2="0" y2="5" stroke="currentColor" strokeWidth="1.4" />
        </pattern>
      </defs>
      {walls.map((wall, index) => (
        <g
          key={index}
          transform={`translate(${(reach - outside(wall)) * scale} ${index * (HEIGHT + GAP)})`}
          className={index === walls.length - 1 ? 'text-foreground' : 'text-muted-foreground'}
        >
          <WallCut wall={wall} scale={scale} hatch={`url(#${id})`} centimetres={centimetres} />
          <text
            x={wall.thickness * scale + 8}
            y={HEIGHT / 2 + 4}
            fill="currentColor"
            fontSize="12"
            className="font-medium tabular-nums"
          >
            {centimetres(wall.thickness)}
          </text>
        </g>
      ))}
      {lined && (
        <line
          x1={reach * scale}
          x2={reach * scale}
          y1={-4}
          y2={height + 4}
          className="text-info"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="7 2 1.5 2"
        />
      )}
    </svg>
  )
}

function WallCut({
  wall,
  scale,
  hatch,
  centimetres,
}: {
  wall: Named
  scale: number
  hatch: string
  centimetres: (metres: number) => string
}): JSX.Element {
  let x = 0
  const width = wall.thickness * scale
  return (
    <>
      {wall.layers.map((layer, index) => {
        const left = x
        const wide = layer.thickness * scale
        x += wide
        return (
          <g key={index} transform={`translate(${left} 0)`}>
            <title>{`${layer.name}, ${centimetres(layer.thickness)}`}</title>
            <LayerCut layer={layer} width={wide} hatch={hatch} />
          </g>
        )
      })}
      <path
        d={`M0 0V${HEIGHT}M${width} 0V${HEIGHT}`}
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
      />
    </>
  )
}

function LayerCut({
  layer,
  width,
  hatch,
}: {
  layer: Layer
  width: number
  hatch: string
}): JSX.Element {
  const drawing = drawingOf(layer)
  const box = { width, height: HEIGHT }
  if (drawing === 'thin') return <rect {...box} fill="currentColor" fillOpacity="0.35" />
  if (drawing === 'core')
    return (
      <>
        <rect {...box} fill={hatch} />
        <path d={`M0 0V${HEIGHT}M${width} 0V${HEIGHT}`} stroke="currentColor" fill="none" />
      </>
    )
  const turns = Array.from(
    { length: HEIGHT / ZIGZAG + 1 },
    (_, turn) => `${turn ? 'L' : 'M'}${turn % 2 ? width : 0} ${turn * ZIGZAG}`
  )
  return (
    <>
      <rect {...box} fill="transparent" />
      <path d={turns.join('')} fill="none" stroke="currentColor" strokeOpacity="0.55" />
    </>
  )
}
