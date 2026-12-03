import type { TapeRooms } from '@/lib/drawing-tape/wire'
import type { SnapTargets } from '@/lib/drawing-tape/snap-wire'
import type { CountSubject } from './count-label'
import { isRoom } from './detected-rooms'

export interface SymbolTally extends CountSubject {
  count: number
}

export type SheetReading =
  | { state: 'reading' }
  | { state: 'unread' }
  | {
      state: 'read'
      scan: boolean
      rooms: number
      printedAreas: number
      symbols: readonly SymbolTally[]
      scaleRatio: number | null
    }

export function sheetReadingOf({
  rooms,
  roomsPhase,
  targets,
  symbols = [],
}: {
  rooms: TapeRooms | null
  roomsPhase: 'idle' | 'detecting' | 'found' | 'refused' | 'failed'
  targets: Pick<SnapTargets, 'scan' | 'scales'> | null
  symbols?: readonly SymbolTally[]
}): SheetReading {
  if (roomsPhase === 'detecting' || (roomsPhase === 'idle' && !targets)) return { state: 'reading' }
  const found = roomsPhase === 'found' ? (rooms?.rooms.filter(isRoom) ?? []) : []
  const scan = targets?.scan ?? false
  if (!targets && found.length === 0) return { state: 'unread' }
  const ratios = [
    ...(targets?.scales.flatMap((scale) => (scale.ratio ? [scale.ratio] : [])) ?? []),
    ...(rooms?.scales.map((scale) => scale.ratio) ?? []),
  ]
  return {
    state: 'read',
    scan,
    rooms: found.length,
    printedAreas: found.filter((room) => room.printedArea !== null).length,
    symbols: symbols.filter((tally) => tally.count > 0),
    scaleRatio: ratios[0] ?? null,
  }
}
