import type { en } from '../en'

export const roomListExport: typeof en.roomListExport = {
  fileName: '{name} Flächen',
  sheet: 'Flächen',
  numberLocale: 'de-AT',
  columns: {
    storey: 'Geschoß',
    page: 'Seite',
    number: 'Nr.',
    name: 'Raum',
    area: 'Fläche (m²)',
    low: 'Von (m²)',
    high: 'Bis (m²)',
    stamp: 'Stempel (m²)',
    stampCheck: 'Stempel geprüft',
    scale: 'Maßstab',
    outline: 'Grundlage',
    version: 'Fassung',
    status: 'Status',
  },
  stampAgrees: 'stimmt',
  stampDiffers: 'weicht ab',
  scaleStates: {
    verified: 'bestätigt',
    estimated: 'geschätzt',
    uncalibrated: 'nicht gesetzt',
  },
  outlines: {
    walls: 'aus den Wänden',
    weights: 'aus den Strichstärken',
    doubt: 'unsicher',
    corrected: 'korrigiert',
    open: 'Wände schließen nicht',
  },
  status: {
    stale: 'veraltet: Maßstab geändert',
    outdoor: 'nicht in der Summe',
  },
  notMeasured: 'nicht gemessen',
  total: 'Summe, Räume: {count}',
  outdoorTotal: 'Balkone, Loggien und Terrassen: {count}',
  withoutArea: 'Räume ohne Fläche: {count}',
}
