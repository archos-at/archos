'use client'

import { useLayoutEffect, useRef, useState, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { ShellContent } from '@/components/shell'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { PageHeader } from '@/components/ui/page-header'
import { ProjectFileWorkspace } from '@/features/documents/components/project-file-workspace'
import { LinkedFolders, OfficeFileServers, ServerFolderPage, type ServerPlace } from '@/features/file-server'
import { filesHref, folderHref } from '@/features/file-server/lib/address'
import { ORGANIZATION_SECTIONS, OrganizationNav } from '@/features/organization/components/organization-nav'
import { I18nProvider, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { SERVER_MOUNT } from '@/lib/file-server/wire'
import { DevRailShell } from '../_fixtures/rail-shell'
import { FILES, FOLDERS } from '../file-browser/fixtures'
import { serveProject } from '../files-page/project-api'
import { HiddenDevChrome } from '../inbound-mail/dev-chrome'
import { answer, FOLDER_STATES, office, OFFICE_STATES, PROJECT, stage, STATES, type State } from './office-api'

const isOneOf = (states: readonly string[], state: State): boolean => states.includes(state)

function serve(): () => void {
  const real = window.fetch
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const address = new URL(input instanceof Request ? input.url : input.toString(), window.location.origin)
    // Asked at the address the page pretends to have, a server action would compile that page.
    if (new Headers(init?.headers).has('next-action')) return new Promise(() => undefined)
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
  const place: ServerPlace = { folders: office.folders, mayLink, serverName: mayLink ? 'SRV-BUERO' : null }
  if (!state.startsWith('files')) return <ServerFolderPage projectId={PROJECT.id} projectName={PROJECT.name} place={place} mayKeep={state !== 'folder-reader'} />
  return (
    <ProjectFileWorkspace
      projectId={PROJECT.id}
      projectName={PROJECT.name}
      collectionName={PROJECT.id}
      canCollaborate
      currentUserId="u1"
      initialFolders={FOLDERS}
      initialFiles={FILES.filter((file) => file.folderId === null)}
      officeServer={<LinkedFolders projectId={PROJECT.id} projectName={PROJECT.name} place={place} />}
    />
  )
}

function addressOf(state: State, folder: string | null): string {
  if (isOneOf(OFFICE_STATES, state)) return '/app/organization/file-server'
  if (state.startsWith('files')) return filesHref(PROJECT.id)
  return folderHref(PROJECT.id, isOneOf(FOLDER_STATES, state) ? (folder ?? '/server/2024_017 Lindengasse/02 Pläne') : SERVER_MOUNT)
}

interface Staged {
  state: State
  locale: 'de' | 'en'
  address: string
}

function readStage(): Staged {
  const asked = new URLSearchParams(window.location.search)
  const state = STATES.find((one) => one === asked.get('state')) ?? 'connected'
  return { state, locale: asked.get('lang') === 'en' ? 'en' : 'de', address: addressOf(state, asked.get('folder')) }
}

export default function FileServerPreview(): JSX.Element | null {
  if (process.env.NODE_ENV !== 'development') notFound()
  const [staged, setStaged] = useState<Staged | null>(null)
  const asked = useRef<Staged | null>(null)
  useLayoutEffect(() => {
    const next = (asked.current ??= readStage())
    stage(next.state)
    const stopProject = serveProject({ id: PROJECT.id, files: FILES, folders: FOLDERS, findings: null })
    const stop = serve()
    window.history.replaceState(null, '', next.address)
    setStaged(next)
    return () => {
      stop()
      stopProject()
    }
  }, [])
  if (!staged) return null
  const { state, locale, address } = staged
  return (
    <I18nProvider initialLocale={locale}>
      <HiddenDevChrome />
      <DevRailShell projectId={PROJECT.id} projectName={PROJECT.name} pathname={address}>
        {isOneOf(OFFICE_STATES, state) ? (
          <OfficePage state={state} />
        ) : (
          <div className="relative min-h-0 flex-1 max-md:pt-14">
            <ProjectSectionFrame projectId={PROJECT.id} projectName={PROJECT.name} inboundMail decisions>
              <ProjectPage state={state} />
            </ProjectSectionFrame>
          </div>
        )}
      </DevRailShell>
    </I18nProvider>
  )
}
