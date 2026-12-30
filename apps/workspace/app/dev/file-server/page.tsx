'use client'

import { useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { ShellContent } from '@/components/shell'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { PageHeader } from '@/components/ui/page-header'
import { FilesWithServer, OfficeFileServers, ServerFolderPage, type ServerPlace } from '@/features/file-server'
import { ConnectByLink } from '@/features/file-server/components/connect-by-link'
import { documentFilesHref } from '@/features/documents'
import { FilePreviewBridge } from '@/features/documents/components/file-preview-host'
import { filesHref } from '@/features/file-server/lib/address'
import { ORGANIZATION_SECTIONS, OrganizationNav } from '@/features/organization/components/organization-nav'
import { I18nProvider, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { connectServerHref } from '@/shared/navigation/connect-server-href'
import { primeInboundMailWaiting } from '@/hooks/use-inbound-mail-waiting'
import { serverHref } from '@/shared/navigation/server-href'
import { DevRailShell } from '../_fixtures/rail-shell'
import { serveProject } from '../files-page/project-api'
import { HiddenDevChrome } from '../inbound-mail/dev-chrome'
import { answer, LINK_STATES, office, OFFICE_STATES, PROJECT, PROJECT_STATES, stage, STATES, type State } from './office-api'
import { pressInTurn } from './press'
import { CHANGED_COPY, FILES, FOLDERS } from './project-files'

primeInboundMailWaiting(PROJECT.id, { count: 2, more: false })

const isOneOf = (states: readonly string[], state: State): boolean => states.includes(state)
const showsFiles = (state: State): boolean => isOneOf(PROJECT_STATES, state)

function serve(): () => void {
  const real = window.fetch
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const address = new URL(input instanceof Request ? input.url : input.toString(), window.location.origin)
    // Asked at the address the page pretends to have, a server action or a refresh would compile that page.
    if (['next-action', 'rsc'].some((name) => new Headers(init?.headers).has(name))) return new Promise(() => undefined)
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    return (await answer(address, init?.method ?? 'GET', body)) ?? real(input, init)
  }
  return () => {
    window.fetch = real
  }
}

function OfficePage({ state }: { state: State }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <div className="min-h-0 flex-1 overflow-y-auto max-md:pt-16">
      <ShellContent width="page" data-titled-above="">
        <div className="flex flex-col gap-6 max-md:gap-3 lg:flex-row lg:gap-8">
          <div className="lg:w-52 lg:shrink-0">
            <OrganizationNav sections={ORGANIZATION_SECTIONS.map(({ key }) => key)} />
          </div>
          <div className="page-slot flex min-w-0 flex-1 flex-col gap-6">
            <PageHeader title={t('title')} subtitle={t('subtitle')} />
            <OfficeFileServers initial={state === 'loading' || state === 'error' ? undefined : office.office} />
          </div>
        </div>
      </ShellContent>
    </div>
  )
}

function ProjectPage({ state }: { state: State }): JSX.Element {
  const mayLink = !state.endsWith('member')
  const place: ServerPlace = { folders: office.folders, mayLink, mayKeep: state !== 'folder-reader', serverName: mayLink && state !== 'files-no-server' ? 'SRV-BUERO' : null, mayConnect: state === 'files-no-server', request: state === 'files-ask-member' ? { asked: false } : null, askedBy: state === 'files-asked' ? ['Lukas Steiner'] : [] }
  if (!showsFiles(state)) return <ServerFolderPage projectId={PROJECT.id} place={place} />
  return (
    <FilesWithServer
      projectId={PROJECT.id}
      projectName={PROJECT.name}
      collectionName={PROJECT.id}
      canCollaborate
      currentUserId="u1"
      initialFolders={state === 'files-fresh' ? [] : FOLDERS}
      initialFiles={state === 'files-fresh' ? [] : FILES.filter((file) => file.folderId === null)}
      place={place}
    />
  )
}

function addressOf(state: State, folder: string | null): string {
  if (isOneOf(OFFICE_STATES, state)) return '/app/organization/file-server'
  if (isOneOf(LINK_STATES, state)) return connectServerHref('', '7K3QD-M9XTB-4RWHZ-P2VCE')
  if (state === 'details') return documentFilesHref(PROJECT.id, CHANGED_COPY)
  if (showsFiles(state)) return filesHref(PROJECT.id)
  return serverHref(PROJECT.id, folder ?? '/server/2024_017 Lindengasse/02 Pläne')
}

interface Staged {
  state: State
  locale: 'de' | 'en'
  address: string
  /** What is pressed once it is there, as test ids in turn, `id:2` for the third of them, and `search=words` to type. */
  press: string[]
}

function readStage(): Staged {
  const asked = new URLSearchParams(window.location.search)
  const state = STATES.find((one) => one === asked.get('state')) ?? 'connected'
  return { state, locale: asked.get('lang') === 'en' ? 'en' : 'de', address: addressOf(state, asked.get('folder')), press: asked.get('press')?.split(',') ?? [] }
}

export default function FileServerPreview(): JSX.Element | null {
  if (process.env.NODE_ENV !== 'development') notFound()
  const [staged, setStaged] = useState<Staged | null>(null)
  const asked = useRef<Staged | null>(null)
  useLayoutEffect(() => {
    const next = (asked.current ??= readStage())
    stage(next.state)
    const stopProject = serveProject({ id: PROJECT.id, files: next.state === 'files-fresh' ? [] : FILES, folders: next.state === 'files-fresh' ? [] : FOLDERS, findings: null })
    const stop = serve()
    window.history.replaceState(null, '', next.address)
    setStaged(next)
    return () => {
      stop()
      stopProject()
    }
  }, [])
  useEffect(() => (staged ? pressInTurn(staged.press) : undefined), [staged])
  if (!staged) return null
  const { state, locale, address } = staged
  if (isOneOf(LINK_STATES, state)) {
    return (
      <I18nProvider initialLocale={locale}>
        <HiddenDevChrome />
        <ConnectByLink downloadFailed={state === 'invited-failed'} />
      </I18nProvider>
    )
  }
  return (
    <I18nProvider initialLocale={locale}>
      <HiddenDevChrome />
      <DevRailShell projectId={PROJECT.id} projectName={PROJECT.name} pathname={address}>
        {isOneOf(OFFICE_STATES, state) ? (
          <OfficePage state={state} />
        ) : (
          <div className="relative min-h-0 flex-1 max-md:pt-14">
            <FilePreviewBridge side={PROJECT.id}>
              <ProjectSectionFrame projectId={PROJECT.id} projectName={PROJECT.name} inboundMail decisions>
                <ProjectPage state={state} />
              </ProjectSectionFrame>
            </FilePreviewBridge>
          </div>
        )}
      </DevRailShell>
    </I18nProvider>
  )
}
