import type { JSX } from 'react'
import { pt, type LookDrawing, type PrintSize } from '../lib/look-drawing'

const INSET = 5.7

/** A table ruled the way this look rules tables: a head, its rows, and the total under one line. */
export function SampleSchedule({ look, rows, size = 'body', rowHeight, className }: {
  look: LookDrawing
  /** The head first and the total last. */
  rows: readonly (readonly [string, string])[]
  size?: PrintSize
  rowHeight?: number
  className?: string
}): JSX.Element {
  const { color, face, print, tables, tableHead, headRule } = look
  const line = (slot: string, points = 0.6) => `${pt(points)} solid ${color(slot)}`
  const grid = tables === 'grid'
  const last = rows.length - 1
  const under = (row: number): string | undefined => {
    if (row === 0) return headRule ? line('lineStrong', 0.9) : undefined
    if (row === last) return grid ? line('line') : undefined
    if (row === last - 1) return line('ink', 0.9)
    return tables === 'bands' ? undefined : line('line')
  }
  const strong = { ...face('heading'), fontWeight: 600 }
  return (
    <div className={className} style={{ borderInline: grid ? line('line') : undefined, borderTop: grid ? line('line') : undefined }}>
      {rows.map(([name, value], row) => (
        <div
          key={name}
          className="flex items-stretch tabular-nums"
          style={{
            ...print(row === 0 ? 'small' : size),
            lineHeight: 1.2,
            minHeight: rowHeight ? pt(rowHeight) : undefined,
            borderBottom: under(row),
            backgroundColor: tables === 'bands' && row % 2 === 1 && row !== last ? color('band') : undefined,
            ...(row === 0 ? { ...strong, ...tableHead } : row === last ? { ...strong, color: color('ink') } : {}),
          }}
        >
          <span className="flex min-w-0 flex-1 items-center" style={{ paddingInline: tables === 'lines' ? 0 : pt(INSET) }}>{name}</span>
          <span
            className="flex items-center justify-end"
            style={{ width: '26%', paddingInline: tables === 'lines' ? 0 : pt(INSET), borderLeft: grid ? line('line') : undefined }}
          >
            {value}
          </span>
        </div>
      ))}
    </div>
  )
}
