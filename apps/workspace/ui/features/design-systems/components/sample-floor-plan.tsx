import type { JSX } from 'react'
import type { LookDrawing } from '../lib/look-drawing'

const WIDTH = 470
const HEIGHT = 226

const CONTOURS = [
  'M0 28C88 40 120 -6 214 6S356 60 470 24',
  'M0 78C72 92 128 38 226 50S372 104 470 66',
  'M0 130C92 146 142 92 238 102S384 150 470 112',
  'M0 184C84 196 154 146 250 156S392 196 470 160',
  'M20 226C104 232 176 196 262 206S398 230 470 206',
]
const OUTER_WALLS = ['M58 38H122M188 38H262M294 38H372', 'M58 41V84M58 122V159', 'M372 41V64M372 92V112M372 138V159', 'M58 162H74M206 162H286M330 162H372']
const INNER_WALLS = ['M218 41V74M218 98V159', 'M276 41V62M276 84V120M276 142V159', 'M276 102H372', 'M218 106H276']
const WINDOWS = ['M122 38H188', 'M262 38H294', 'M58 84V122', 'M372 64V92', 'M372 112V138', 'M286 162H330']
const DOORS = ['M218 74L240 74A22 24 0 0 1 218 98', 'M276 62L298 62A22 22 0 0 1 276 84', 'M276 120L298 120A22 22 0 0 1 276 142']
const TREES = [
  [416, 62, 21],
  [440, 104, 15],
  [404, 184, 18],
  [28, 178, 16],
  [24, 62, 12],
]
const DIMENSIONS = [58, 218, 276, 372]

/** A house on a slope, so a look is judged on what an office draws every day. */
export function SampleFloorPlan({ look, rooms, metres }: {
  look: LookDrawing
  rooms: Record<'living' | 'kitchen' | 'bedroom' | 'terrace', string>
  metres: (value: number) => string
}): JSX.Element {
  const { color } = look
  const label = { fontSize: 8.5, fill: color('muted') }
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block size-full" preserveAspectRatio="xMidYMin meet" fill="none" style={look.face('body')}>
      <g stroke={color('line')} strokeWidth={0.9}>
        {CONTOURS.map((d) => <path key={d} d={d} />)}
      </g>
      {TREES.map(([x, y, r]) => (
        <g key={`${x}-${y}`} stroke={color('lineStrong')} strokeWidth={0.5}>
          <circle cx={x} cy={y} r={r} fill={color('paper')} />
          <circle cx={x} cy={y} r={1.2} fill={color('lineStrong')} />
        </g>
      ))}
      <rect x={58} y={38} width={314} height={124} fill={color('paper')} />
      <rect x={58} y={165} width={228} height={38} fill={color('band')} />
      <g stroke={color('line')} strokeWidth={0.7}>
        {[171, 177, 183, 189, 195].map((y) => <path key={y} d={`M58 ${y}H286`} />)}
        <path d="M92 66h52v26H92zM98 72h40M104 118h64v22h-64zM112 112v-6h12v6M148 112v-6h12v6M112 146v6h12v-6M148 146v6h12v-6" />
        <path d="M302 46h40v34h-40zM306 50h14v9h-14zM324 50h14v9h-14zM322 112h40v34h-40zM326 116h14v9h-14zM344 116h14v9h-14z" />
        <path d="M186 44h28v64h-28M190 54h20M190 66h20" />
      </g>
      <g stroke={color('lineStrong')} strokeWidth={0.6}>
        {[226, 232, 238, 244, 250, 256, 262, 268].map((x) => <path key={x} d={`M${x} 109V130`} />)}
        <path d="M222 119.5H270M266 117l4 2.5-4 2.5" />
        {DOORS.map((d) => <path key={d} d={d} />)}
        {WINDOWS.map((d) => <path key={d} d={d} strokeWidth={5} />)}
      </g>
      <g stroke={color('paper')} strokeWidth={3.8}>
        {WINDOWS.map((d) => <path key={d} d={d} />)}
      </g>
      <g stroke={color('lineStrong')} strokeWidth={0.5}>
        {WINDOWS.map((d) => <path key={d} d={d} />)}
        <path d="M74 162H206M74 164.5H140M140 160H206" strokeWidth={0.8} />
      </g>
      <g stroke={color('ink')} strokeWidth={6}>
        {OUTER_WALLS.map((d) => <path key={d} d={d} strokeLinecap="square" />)}
      </g>
      <g stroke={color('ink')} strokeWidth={2.6}>
        {INNER_WALLS.map((d) => <path key={d} d={d} />)}
      </g>
      <g stroke={color('muted')} strokeWidth={0.5}>
        <path d="M58 20H372" />
        {DIMENSIONS.map((x) => <path key={x} d={`M${x} 15V25M${x - 3} 23l6-6`} />)}
      </g>
      <g style={{ ...label, fontSize: 7 }} textAnchor="middle">
        <text x={138} y={16}>{metres(8.4)}</text>
        <text x={247} y={16}>{metres(3.05)}</text>
        <text x={324} y={16}>{metres(5.05)}</text>
      </g>
      <text x={68} y={58} style={label}>{rooms.living}</text>
      <text x={211} y={153} style={label} textAnchor="end">{rooms.kitchen}</text>
      <text x={366} y={96} style={label} textAnchor="end">{rooms.bedroom}</text>
      <text x={282} y={154} style={label}>{rooms.bedroom}</text>
      <text x={278} y={186} style={label} textAnchor="end">{rooms.terrace}</text>
    </svg>
  )
}
