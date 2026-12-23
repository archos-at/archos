import localFont from 'next/font/local'
import type { TypefaceFamily } from '@/shared/typefaces'

const technicalSans = localFont({
  src: [
    { path: '../../../../shared/typefaces/Archivo-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../../../../shared/typefaces/Archivo-Italic.ttf', weight: '400', style: 'italic' },
    { path: '../../../../shared/typefaces/Archivo-Semibold.ttf', weight: '600', style: 'normal' },
  ],
  display: 'swap',
  preload: false,
})

const plexSans = localFont({
  src: [
    { path: '../../../../shared/typefaces/IBMPlexSans-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../../../../shared/typefaces/IBMPlexSans-Italic.ttf', weight: '400', style: 'italic' },
    { path: '../../../../shared/typefaces/IBMPlexSans-Semibold.ttf', weight: '600', style: 'normal' },
  ],
  display: 'swap',
  preload: false,
})

const sourceSerif = localFont({
  src: [
    { path: '../../../../shared/typefaces/SourceSerif4-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../../../../shared/typefaces/SourceSerif4-Italic.ttf', weight: '400', style: 'italic' },
    { path: '../../../../shared/typefaces/SourceSerif4-Semibold.ttf', weight: '600', style: 'normal' },
  ],
  display: 'swap',
  preload: false,
})

const ebGaramond = localFont({
  src: [
    { path: '../../../../shared/typefaces/EBGaramond-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../../../../shared/typefaces/EBGaramond-Italic.ttf', weight: '400', style: 'italic' },
    { path: '../../../../shared/typefaces/EBGaramond-Semibold.ttf', weight: '600', style: 'normal' },
  ],
  display: 'swap',
  preload: false,
})

export const BUNDLED_FONTS: Readonly<Record<TypefaceFamily, string>> = {
  ['Archivo']: technicalSans.style.fontFamily,
  'IBM Plex Sans': plexSans.style.fontFamily,
  'Source Serif 4': sourceSerif.style.fontFamily,
  'EB Garamond': ebGaramond.style.fontFamily,
}
