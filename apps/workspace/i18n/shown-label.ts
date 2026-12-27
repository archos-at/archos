import 'server-only'
import type { Locale } from './config'
import { dictionaries } from './dictionaries'
import { getByPath } from './translate'

/** The words a control shows, by the path of its copy: `files.preview.drawingTools.measure`. */
export function shownLabel(path: string, locale: Locale): string | undefined {
  const words = getByPath(dictionaries[locale], path)
  return typeof words === 'string' ? words : undefined
}
