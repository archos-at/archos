export class VersionMovedError extends Error {}

export function requireStillCurrent(current: string | null, checked: string | null): void {
  if (current !== checked) throw new VersionMovedError()
}
