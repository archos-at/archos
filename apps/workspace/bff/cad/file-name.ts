const UNSAFE_IN_NAME = /[\\/:*?"<>|\p{Cc}]+/gu

export function ifcFileName(cadProjectName: string): string {
  const stem = cadProjectName.replace(UNSAFE_IN_NAME, ' ').replace(/\s+/g, ' ').replace(/\.(pln|pla|ifc)$/i, '').trim().slice(0, 160)
  return `${stem || 'CAD-Modell'}.ifc`
}
