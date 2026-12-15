export type CallDoor = 'mcp' | 'piloti' | 'a2a' | 'platform'

export type SessionSource = 'ui' | 'mcp' | 'script'

const OUTSIDE_DOORS: readonly CallDoor[] = ['mcp', 'a2a', 'platform']

export function isOutsideDoor(door: CallDoor | null | undefined): boolean {
  return door != null && OUTSIDE_DOORS.includes(door)
}
