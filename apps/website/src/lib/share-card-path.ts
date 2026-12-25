import { TOPICS, type Topic } from '../i18n/knowledge-paths'
import type { Locale } from '../i18n/paths'

export const SHARE_PAGES = ['assistants', 'buildingModel'] as const
export type SharePage = (typeof SHARE_PAGES)[number]

export const shareCardPath = (page: SharePage, locale: Locale): string => `/media/share/${page.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}-${locale}.png`

export const SHARE_TOPICS = TOPICS
export const topicShareCardPath = (topic: Topic, locale: Locale): string => `/media/share/${topic.replace('/', '-')}-${locale}.png`
