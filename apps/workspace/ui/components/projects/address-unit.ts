import { isUnit, normalUnit } from '@/lib/site-resolution/unit'
import type { SiteCandidate } from '@/lib/site-resolution/wire'

export function withEditedUnit(site: SiteCandidate, text: string): SiteCandidate | null {
  const comma = site.label.indexOf(',')
  if (comma < 0) return null
  const head = site.label.slice(0, comma)
  const tail = site.label.slice(comma)
  const building = site.unit && head.endsWith(site.unit) ? head.slice(0, head.length - site.unit.length) : head
  const typed = text.trim()
  if (!typed.startsWith(building) || !typed.endsWith(tail) || typed.length < building.length + tail.length) return null
  const between = typed.slice(building.length, typed.length - tail.length)
  if (between === '') return { ...site, unit: undefined, label: typed }
  if (!isUnit(between)) return null
  return { ...site, unit: normalUnit(between), label: typed }
}
