import { under } from './org-sections'

export interface PhoneBackTarget {
  href: string
  sectionKey: 'settings'
}

export function phoneBackTarget(pathname: string, projectId: string): PhoneBackTarget | null {
  const base = `/app/projects/${projectId}`
  if (under(pathname, `${base}/setup`) || under(pathname, `${base}/intake`)) {
    return { href: `${base}/settings`, sectionKey: 'settings' }
  }
  return null
}
