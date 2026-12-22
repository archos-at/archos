import type { Locale } from '../i18n/paths'

export const SHARE_PAGES = ['buildingModel', 'buildingClass', 'guidelineEditions'] as const
export type SharePage = (typeof SHARE_PAGES)[number]

export const shareCardPath = (page: SharePage, locale: Locale): string => `/media/share/${page.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}-${locale}.png`
