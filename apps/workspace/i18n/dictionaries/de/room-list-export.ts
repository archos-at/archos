import type { en } from '../en'

export const roomListExport: typeof en.roomListExport = {
  fileName: '{name} Flächen',
  sheet: 'Flächen',
  columns: {
    page: 'Seite',
    number: 'Nr.',
    name: 'Raum',
    area: 'Fläche (m²)',
    low: 'Mindestens (m²)',
    high: 'Höchstens (m²)',
    stamp: 'Stempel',
    stampCheck: 'Stempel geprüft',
    scale: 'Maßstab',
    outline: 'Umriss',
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
  notMeasured: 'nicht gemessen',
  total: 'Summe, Räume: {count}',
}
