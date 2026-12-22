const YES_NO = { de: { yes: 'Ja', no: 'Nein' }, en: { yes: 'Yes', no: 'No' } } as const

export function formatPropertyValue(
  value: string | number | boolean | null,
  locale: string
): string {
  if (value === null) return '—'
  if (typeof value === 'boolean') return YES_NO[locale.startsWith('de') ? 'de' : 'en'][value ? 'yes' : 'no']
  if (typeof value === 'number') return value.toLocaleString(locale, { maximumFractionDigits: 3, signDisplay: 'negative' })
  return value
}

export function formatMeasure(value: number | null, unit: string, locale: string): string {
  if (value === null) return '—'
  return `${value.toLocaleString(locale, { maximumFractionDigits: 2, signDisplay: 'negative' })} ${unit}`
}

export function formatMetresIn(metres: number, locale: string): string {
  return metres.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: 'negative',
  })
}

export function formatDownloadProgress(
  loadedBytes: number,
  totalBytes: number,
  locale: string,
  of: (loaded: string, total: string) => string
): string {
  const megabytes = (bytes: number): string =>
    (bytes / 1_000_000).toLocaleString(locale, {
      minimumFractionDigits: 0,
      maximumFractionDigits: bytes < 10_000_000 ? 1 : 0,
    })
  if (totalBytes <= 0) return `${megabytes(loadedBytes)} MB`
  return of(megabytes(loadedBytes), `${megabytes(totalBytes)} MB`)
}
