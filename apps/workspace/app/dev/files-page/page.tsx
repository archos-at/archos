'use client'

import type { JSX } from 'react'
import { Suspense, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { notFound, useSearchParams } from 'next/navigation'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { ProjectFileWorkspace } from '@/features/documents/components/project-file-workspace'
import { handOverDroppedFiles } from '@/features/documents/lib/dropped-file-handover'
import { primeInboundMailWaiting } from '@/hooks/use-inbound-mail-waiting'
import { I18nProvider } from '@/i18n'
import { DevRailShell } from '../_fixtures/rail-shell'
import { HiddenDevChrome } from '../inbound-mail/dev-chrome'
import { makeFile, FILES as BROWSER_FILES, FOLDERS as BROWSER_FOLDERS } from '../file-browser/fixtures'
import { PROJECT_NAME } from '../inbound-mail/fixture-base'
import { MANY_FOLDERS, REAL_FILES, REAL_FINDINGS, REAL_FOLDERS } from './fixtures'
import { serveProject, type PreviewProject } from './project-api'

const PROJECT_ID = 'dev'
const PATHNAME = `/app/projects/${PROJECT_ID}/files`

const projectNameFor = (real: boolean): string => (real ? PROJECT_NAME : 'Wohnhaus Lindengasse')

const uploading = (): File[] => [
  new File([new Uint8Array(4_800_000)], 'Brandschutzkonzept_Wohnhausanlage_Bauteil_C_Index-D.pdf', { type: 'application/pdf' }),
  new File([new Uint8Array(1_200_000)], 'Fluchtwegplan_EG-2OG.pdf', { type: 'application/pdf' }),
]

primeInboundMailWaiting(PROJECT_ID, { count: 3, more: false })

const sameModelTwice = [
  makeFile('model-copy', 'Lindengasse 12 v29 2.ifc', 'IFC4-Modell, vier Geschoße.', {
    contentType: 'application/octet-stream',
    status: 'processing',
    inFlight: { stage: 'model-read' },
    modelCopy: {
      name: 'Lindengasse 12 v29',
      standing: {
        newest: { at: '2026-12-22T14:29:00Z', by: 'Anna Berger' },
        copying: { kind: 'on', since: '2026-12-01T08:00:00Z' },
        answers: { kind: 'earlier', at: '2026-12-22T14:02:00Z', by: 'Anna Berger', newer: 'reading' },
      },
    },
  }),
  makeFile('model-copy-ended', 'Lindengasse 12 Hofhaus.ifc', 'IFC4-Modell, zwei Geschoße.', {
    contentType: 'application/octet-stream',
    versionState: 'published',
    versionCount: 3,
    modelCopy: {
      name: 'Lindengasse 12 Hofhaus',
      standing: {
        newest: { at: '2026-12-22T12:39:00Z', by: 'Anna Berger' },
        copying: { kind: 'paused', since: '2026-12-22T13:51:00Z', by: 'Anna Berger' },
        answers: { kind: 'newest' },
      },
    },
  }),
  makeFile('model-by-hand', 'Lindengasse 12 v29.ifc', 'IFC4-Modell, vier Geschoße.', { contentType: 'application/octet-stream' }),
]

function previewProject(params: URLSearchParams): PreviewProject {
  const real = params.get('project') === 'real'
  const shelf = real ? REAL_FILES : params.has('models') ? sameModelTwice : BROWSER_FILES
  const files = params.has('offer') ? [makeFile('model', 'Lindengasse_12_Einreichung.ifc', 'IFC4-Modell, vier Geschoße.', { contentType: 'application/octet-stream' }), ...shelf] : shelf
  return {
    id: PROJECT_ID,
    files: params.get('unread') === '1' ? files.map((file, index) => (index < 2 ? { ...file, status: 'failed' } : file)) : files,
    folders: real ? (params.get('folders') === 'many' ? MANY_FOLDERS : REAL_FOLDERS) : BROWSER_FOLDERS,
    findings: real ? REAL_FINDINGS : null,
  }
}

function stagePreferences(params: URLSearchParams): void {
  const view = params.get('view')
  if (view) window.localStorage.setItem('files.view', view)
  else window.localStorage.removeItem('files.view')
  window.localStorage.setItem('files.brief.collapsed', params.get('brief') === 'open' ? '0' : '1')
}

function typeSearch(query: string): boolean {
  const field = document.querySelector<HTMLInputElement>('[data-testid="files-controls"] input')
  if (!field) return false
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, query)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  return true
}

function startPicking(): boolean {
  const start = document.querySelector<HTMLElement>('[data-testid="selection-start"]:not(:disabled)')
  start?.click()
  return Boolean(start)
}

function useStagedActs(params: URLSearchParams): void {
  useEffect(() => {
    const query = params.get('q')
    const acts = [...(query ? [() => typeSearch(query)] : []), ...(params.get('picking') === '1' ? [startPicking] : [])]
    const timer = setInterval(() => {
      if (acts[0]?.()) acts.shift()
      if (acts.length === 0) clearInterval(timer)
    }, 100)
    return () => clearInterval(timer)
  }, [params])
}

function FilesPage({ staged }: { staged: URLSearchParams }): JSX.Element | null {
  const project = useMemo(() => previewProject(staged), [staged])
  const [served, setServed] = useState(false)
  useLayoutEffect(() => {
    const stop = serveProject(project)
    stagePreferences(staged)
    if (staged.get('upload') === '1') handOverDroppedFiles(PROJECT_ID, uploading())
    setServed(true)
    return stop
  }, [project, staged])
  useStagedActs(staged)
  const projectName = projectNameFor(staged.get('project') === 'real')
  const folderId = staged.get('folder')
  if (!served) return null
  return (
    <div className={staged.get('rail') === '1' ? 'relative h-full' : 'relative h-dvh'}>
      <ProjectSectionFrame projectId={PROJECT_ID} projectName={projectName} pathname={PATHNAME} inboundMail>
        <ProjectFileWorkspace
          projectId={PROJECT_ID}
          projectName={projectName}
          collectionName={PROJECT_ID}
          canCollaborate
          currentUserId="u1"
          initialFolders={project.folders}
          initialFiles={project.files.filter((file) => file.folderId === folderId)}
          initialFolderId={folderId}
          initialRootAccess="write"
          mailImportEnabled
        />
      </ProjectSectionFrame>
    </div>
  )
}

export default function FilesPageDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <Suspense>
      <FilesPageInLocale />
    </Suspense>
  )
}

function FilesPageInLocale(): JSX.Element {
  const locale = useSearchParams()?.get('lang') === 'en' ? 'en' : 'de'
  return (
    <I18nProvider key={locale} initialLocale={locale} fixedLocale>
      <FilesPageInShell />
    </I18nProvider>
  )
}

function FilesPageInShell(): JSX.Element {
  const params = useSearchParams()
  const [staged] = useState(() => new URLSearchParams(params?.toString()))
  const page = (
    <>
      <FilesPage staged={staged} />
      {staged.get('chrome') === '0' ? <HiddenDevChrome /> : null}
    </>
  )
  if (staged.get('rail') !== '1') return page
  return (
    <DevRailShell projectId={PROJECT_ID} projectName={projectNameFor(staged.get('project') === 'real')} pathname={PATHNAME}>
      {page}
    </DevRailShell>
  )
}
