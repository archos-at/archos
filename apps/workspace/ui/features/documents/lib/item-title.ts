import type { AnnotationView } from '@/lib/annotations/types'

const firstLine = (text: string): string => text.split('\n').find((line) => line.trim())?.trim() ?? text.trim()

/** What an item is called: its title, or the first line of what was written when it has none. */
export const titleOf = (annotation: Pick<AnnotationView, 'title' | 'body'>): string => annotation.title?.trim() || firstLine(annotation.body)
