import { type VariantOfRoute, variantKey } from '../variants'

type ShelfRouteNames = { readonly project: string; readonly office: string }

export const MERGED_ROUTES = {
  'folder-list': {
    folders: { project: 'project-folder-list', office: 'office-shelf-folder-list' },
    bin: { project: 'project-folder-bin-list', office: 'office-shelf-folder-bin-list' },
  },
  'folder-change': {
    create: { project: 'project-folder-create', office: 'office-shelf-folder-create' },
    ensure: { project: 'project-folder-ensure', office: 'office-shelf-folder-ensure' },
    update: { project: 'project-folder-update', office: 'office-shelf-folder-update' },
    bin: { project: 'project-folder-delete', office: 'office-shelf-folder-delete' },
    restore: { project: 'project-folder-restore', office: 'office-shelf-folder-restore' },
    purge: { project: 'project-folder-bin-purge', office: 'office-shelf-folder-bin-purge' },
  },
  'project-list': {
    projects: 'project-list',
    'same-address': 'project-same-address-list',
    'other-projects': 'cross-project-projects',
  },
  'project-get': {
    row: 'project-get',
    overview: 'project-overview-get',
    profile: 'project-profile-get',
    record: 'project-record-get',
    intake: 'project-intake-get',
    'intake-definition': 'project-intake-definition-get',
    'intake-needs': 'project-intake-reading-needs',
    base: 'project-base-get',
    findings: 'project-document-findings',
    'document-roles': 'document-role-list',
    brief: 'cross-project-brief',
  },
  'project-update': {
    name: 'project-rename',
    status: 'project-status-set',
    'start-month': 'project-period-set',
    site: 'project-site-set',
    'profile-patch': 'project-profile-patch',
    summary: 'project-summary-generate',
    'person-add': 'project-person-add',
    'person-change': 'project-person-update',
    'person-erase': 'project-person-delete',
    'base-confirm': 'project-base-confirm',
    delete: 'project-delete',
    restore: 'project-restore',
  },
  'project-check': {
    classification: 'classification-evaluate',
    consistency: 'project-consistency-check',
    cleanup: 'project-cleanup-propose',
  },
  'project-intake-change': {
    start: 'project-intake-start',
    decide: 'project-intake-decide',
    building: 'project-intake-building',
    complete: 'project-intake-complete',
    'reading-record': 'project-intake-reading-record',
    'reading-withdraw': 'project-intake-reading-withdraw',
  },
  'file-run-start': {
    move: 'document-move-run-start',
    copy: 'document-copy-run-start',
    bin: 'document-bin-run-start',
    'bin-entries': 'bin-entry-run-start',
    'root-sort': { project: 'project-root-sort-start', office: 'office-shelf-root-sort-start' },
  },
  'file-run-get': {
    move: 'document-move-run-get',
    copy: 'document-copy-run-get',
    bin: 'document-bin-run-get',
    'bin-entries': 'bin-entry-run-get',
    'root-sort': 'root-sort-run-get',
    'shelf-root': { project: 'project-root-sort-get', office: 'office-shelf-root-sort-get' },
    'bin-terms': 'document-bin-terms-get',
  },
  'file-run-change': {
    'resolve-move': 'document-move-run-resolve',
    'undo-move': 'document-move-run-undo',
    'resolve-copy': 'document-copy-run-resolve',
    'undo-copy': 'document-copy-run-undo',
    'undo-bin': 'document-bin-run-restore',
    'apply-root-sort': 'root-sort-run-apply',
    'cancel-root-sort': 'root-sort-run-cancel',
    'undo-root-sort': 'root-sort-run-undo',
  },
} as const satisfies Readonly<Record<string, Readonly<Record<string, string | ShelfRouteNames>>>>

const OF_ROUTE = new Map<string, VariantOfRoute>()
const ROUTES_OF = new Map<string, string[]>()
const ROUTES_OF_KEY = new Map<string, string[]>()

for (const [operation, variants] of Object.entries(MERGED_ROUTES)) {
  const routes: string[] = []
  for (const [variant, names] of Object.entries(variants as Readonly<Record<string, string | ShelfRouteNames>>)) {
    const entries: [string, VariantOfRoute][] =
      typeof names === 'string'
        ? [[names, { operation, variant }]]
        : [
            [names.project, { operation, variant, shelf: 'project' }],
            [names.office, { operation, variant, shelf: 'office' }],
          ]
    for (const [route, of] of entries) {
      if (OF_ROUTE.has(route)) throw new Error(`${route} is a variant of two operations`)
      OF_ROUTE.set(route, of)
      routes.push(route)
    }
    ROUTES_OF_KEY.set(variantKey(operation, variant), entries.map(([route]) => route))
  }
  ROUTES_OF.set(operation, routes)
}

export function variantOfRoute(name: string): VariantOfRoute | undefined {
  return OF_ROUTE.get(name)
}

export function variantKeyOfRoute(name: string): string | undefined {
  const of = OF_ROUTE.get(name)
  return of && variantKey(of.operation, of.variant)
}

export function routeNamesOf(merged: string): readonly string[] | undefined {
  return ROUTES_OF.get(merged)
}

export function routeNamesOfKey(key: string): readonly string[] | undefined {
  return ROUTES_OF_KEY.get(key)
}

export function isVariantRoute(name: string): boolean {
  return OF_ROUTE.has(name)
}
