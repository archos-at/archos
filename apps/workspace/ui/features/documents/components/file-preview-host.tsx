'use client'

import { typing } from '@/components/ui/typing-target'
import { coverPageBehind } from '../lib/cover-page'
import { pagesTakeKey, stepOfKey, type StepDirection } from '../lib/step-key'
import { findRovingItem, rovingKey } from '../hooks/use-roving-focus'
import type { JSX } from 'react'
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { fadeInPlace } from '@/components/motion'
import { fadeOutTakenAway, lastSightOf, type LastSight } from '@/components/motion/lingering'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { navCopy } from '@/i18n/namespaces/nav'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { documentTitle } from '@/lib/documents/display-name'
import { useBackCloses } from '@/hooks/use-back-closes'
import { useFitToVisualViewport } from '@/hooks/use-visual-viewport'
import { cn } from '@/lib/utils'
import { whenIdle } from '@/shared/utils/when-idle'
import { DockedSplit } from '@/components/ui/docked-split'
import { ringForKeys } from '@/components/ui/overlay-focus'
import { usePageBox } from '../hooks/use-page-box'
import { useCameFrom } from '../hooks/use-page-trail'
import { useStageHold } from '../hooks/use-stage-hold'
import { useSettlingRefresh } from '../hooks/use-settling-refresh'
import { useTabTitle } from '../hooks/use-tab-title'
import { useNewPageOpening } from '../pages/lib/new-page-opening'
import { useShownTitle } from '../pages/lib/shown-titles'
import type { DocumentScope } from './document-actions'
import { isCitableStatus, isSettlingStatus } from './document-status'
import { DocumentView } from './document-view'
import { previewStepsOf } from './preview-steps'
import { MarkLinkRelease } from './mark-link-release'
import { NewPageSheet } from './new-page-sheet'
import { fileItemFromStatus } from '../lib/document-question'
import { refreshedFileFields } from '../lib/file-item'
import { renamedTo } from '../lib/renamed-file'
import { STATUS_FIELDS } from '../lib/document-status-reads'
import { peekHasRoom } from '../lib/peek-room'
import {
  defaultPeekWidth,
  FILE_PEEK_CHAT_MIN,
  FILE_PEEK_WIDTH_MAX,
  FILE_PEEK_WIDTH_MIN,
  useFilePreviewStore,
} from '../stores/file-preview-store'
import { followPages, forgetTrail } from '../stores/page-trail'
import { followOpenChat } from '../stores/viewer-follows-chat'

export const METADATA_GRACE_POLLS = 3

type StatusBody = Parameters<typeof fileItemFromStatus>[0]

export function FilePreviewHost({
  presentation,
}: {
  presentation?: 'split'
} = {}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const tNav = useTranslations(navCopy)
  const pathname = usePathname()
  const isMobile = useIsMobile()
  const file = useFilePreviewStore((state) => state.file)
  const mode = useFilePreviewStore((state) => state.mode)
  const hidden = useFilePreviewStore((state) => state.hidden)
  const context = useFilePreviewStore((state) => state.context)
  const close = useFilePreviewStore((state) => state.close)
  const drop = useFilePreviewStore((state) => state.drop)
  const hide = useFilePreviewStore((state) => state.hide)
  const peek = useFilePreviewStore((state) => state.peek)
  const expand = useFilePreviewStore((state) => state.expand)
  const peekWidth = useFilePreviewStore((state) => state.peekWidth)
  const handoff = useFilePreviewStore((state) => state.handoff)
  const endHandoff = useFilePreviewStore((state) => state.endHandoff)
  const patchFile = useFilePreviewStore((state) => state.patchFile)
  const walk = useFilePreviewStore((state) => state.walk)
  const fileId = file?.id ?? null
  const steps = useMemo(() => previewStepsOf(walk, fileId), [walk, fileId])
  const stoodThereAlready = useNewPageOpening(({ pageId }) => pageId !== null && pageId === fileId)
  const fileStatus = file?.status ?? null
  const fileSummary = file?.summary ?? null
  const [metadataGrace, setMetadataGrace] = useState<{ id: string; left: number } | null>(null)
  const awaitingMetadata =
    fileId !== null &&
    metadataGrace?.id === fileId &&
    metadataGrace.left > 0 &&
    isCitableStatus(fileStatus) &&
    fileSummary === null
  const settlingItems = useMemo(
    () => (fileId ? [{ status: fileStatus, pending: awaitingMetadata }] : []),
    [fileId, fileStatus, awaitingMetadata],
  )
  const panelRef = useRef<HTMLDivElement>(null)
  const [shownPanel, setShownPanel] = useState<HTMLDivElement | null>(null)
  const holdPanel = useCallback((node: HTMLDivElement | null) => {
    panelRef.current = node
    setShownPanel(node)
  }, [])
  const openerRef = useRef<HTMLElement | null>(null)
  const [arriving, setArriving] = useState(false)
  const onChat = Boolean(pathname?.includes('/chat'))
  const inSplit = presentation === 'split'
  const carrying = handoff && !onChat
  const overlay = mode === 'modal' || (mode === 'expanded' && onChat && !hidden) || carrying
  const peeking =
    inSplit || (mode === 'peek' && peekHasRoom(pathname, isMobile) && !hidden)
  const chromeVisible = file !== null && (overlay || peeking)
  const parked = file !== null && !chromeVisible
  const cameFrom = useCameFrom(chromeVisible ? fileId : null)
  const leave = useCallback(() => {
    forgetTrail()
    close()
  }, [close])
  const closePage = mode === 'expanded' && !carrying ? peek : leave
  useBackCloses(chromeVisible && overlay && onChat, () => {
    if (!cameFrom) return closePage()
    cameFrom.goBack()
    return false
  })
  const typedTitle = useShownTitle(fileId)
  const isBesideChat = onChat && peeking
  useTabTitle(file && chromeVisible && !isBesideChat ? (typedTitle ?? documentTitle(file)) : null, context.projectName ?? null)
  const pageBox = usePageBox(chromeVisible && !peeking && !isMobile)

  useEffect(() => {
    if (handoff && onChat) endHandoff()
  }, [handoff, onChat, endHandoff])

  const stoodBeside = useRef(false)
  useEffect(() => {
    if (peeking && !stoodBeside.current) setArriving(true)
    stoodBeside.current = peeking
  }, [peeking])

  useEffect(() => {
    if (!chromeVisible || !overlay) return
    const active = document.activeElement
    const isInside = panelRef.current?.contains(active) === true
    openerRef.current = active instanceof HTMLElement && active !== document.body && !isInside ? active : null
    if (!isInside && useNewPageOpening.getState().shownOn === null) panelRef.current?.focus()
  }, [chromeVisible, overlay])

  const onPage = chromeVisible && !peeking
  useLayoutEffect(() => {
    const panel = panelRef.current
    const main = document.getElementById('main-content')
    const place = panel?.parentElement
    if (!onPage || !panel || !main || !place) return
    const uncover = coverPageBehind(panel, main)
    let lastSight: LastSight | null = null
    const unfollow = useFilePreviewStore.subscribe(({ file: open }) => {
      if (!open) lastSight = lastSightOf(panel)
    })
    return () => {
      unfollow()
      uncover()
      if (panel.isConnected) fadeInPlace(main)
      else if (lastSight) fadeOutTakenAway(lastSight, place)
    }
  }, [onPage])

  useStageHold(panelRef, onPage ? fileId : null)

  const fillsScreen = onPage && isMobile
  useFitToVisualViewport(fillsScreen ? shownPanel : null)
  useEffect(() => {
    if (!fillsScreen) return
    const onKey = (event: KeyboardEvent) => {
      const layer = event.target instanceof Element ? event.target.closest('[role="dialog"], [role="alertdialog"]') : null
      if (layer && layer !== panelRef.current) return
      if (event.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement)
      if (focusable.length === 0) {
        event.preventDefault()
        panel.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const activeEl = document.activeElement
      if (event.shiftKey && (activeEl === first || activeEl === panel)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && activeEl === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [fillsScreen])

  const steppedBy = useRef<StepDirection | null>(null)
  const step = useCallback(
    (direction: StepDirection): boolean => {
      const go = steps?.[direction]
      if (!go) return false
      steppedBy.current = panelRef.current?.querySelector(`[data-step="${direction}"]`) === document.activeElement ? direction : null
      go()
      return true
    },
    [steps]
  )
  const lastShown = useRef<string | null>(null)
  useEffect(() => {
    if (!onPage) return
    const stepped = lastShown.current !== null && lastShown.current !== fileId
    lastShown.current = fileId
    const panel = panelRef.current
    if (!stepped || !panel || panel.contains(document.activeElement)) return
    const button = steppedBy.current && panel.querySelector<HTMLElement>(`[data-step="${steppedBy.current}"]:not([disabled])`)
    ;(button || panel).focus()
  }, [onPage, fileId])

  useEffect(() => {
    if (chromeVisible) return
    const shown = lastShown.current
    lastShown.current = null
    const opener = (shown && findRovingItem(rovingKey('file', shown))) || openerRef.current
    const walkedHere = shown !== null && useFilePreviewStore.getState().steppedTo === shown
    if (opener?.isConnected) opener.focus({ preventScroll: !walkedHere, ...ringForKeys() })
  }, [chromeVisible])

  useEffect(() => {
    const el = panelRef.current
    if (!el) return
    if (parked) el.setAttribute('inert', '')
    else el.removeAttribute('inert')
  }, [parked])

  // Focus can fall to the body, as when the menu that opened the file takes it along.
  useEffect(() => {
    if (!peeking && !onPage) return
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || typing(event.target)) return
      const isNowhere = event.target === document.body
      const fromItsCard = peeking && event.target instanceof Element && event.target.closest('[data-shows-beside]')
      if (!isNowhere && !fromItsCard) return
      if (onPage) closePage()
      else dismissPeek(hide)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [peeking, onPage, closePage, hide])

  const refreshStatus = useCallback(async () => {
    const id = fileId
    if (!id) return
    try {
      const res = await fetch(`/api/documents/${id}/status`)
      if (!res.ok) return
      const data: unknown = await res.json()
      if (!data || typeof data !== 'object') return
      const body = data as Record<string, unknown>
      if (typeof body.status !== 'string') return
      const current = useFilePreviewStore.getState().file
      if (current?.id !== id) return
      const fresh = fileItemFromStatus({ ...(body as StatusBody), id, filename: current.filename })
      const fields = STATUS_FIELDS.filter((field) => field in body)
      const patch = refreshedFileFields(current, fresh, fields)
      if (patch) patchFile(id, patch)
      const summary = patch && 'summary' in patch ? patch.summary : current.summary
      if (isSettlingStatus(body.status)) {
        setMetadataGrace(null)
      } else if (isCitableStatus(body.status) && summary == null) {
        setMetadataGrace((prev) =>
          prev?.id === id ? { id, left: prev.left - 1 } : { id, left: METADATA_GRACE_POLLS },
        )
      }
    } catch {
      // Offline or a hiccup — the poll's next tick asks again.
    }
  }, [fileId, patchFile])
  useSettlingRefresh(settlingItems, refreshStatus)

  if (!file) return null

  const name = documentTitle(file)
  const placeLabel = onChat ? tNav('sections.chat') : placeLabelOf(context.scope ?? 'files', tNav)

  return (
    <div
      ref={holdPanel}
      role={parked ? undefined : peeking ? 'complementary' : 'dialog'}
      aria-modal={fillsScreen || undefined}
      aria-label={parked ? undefined : t('preview.dialogLabel', { name })}
      aria-hidden={parked || undefined}
      tabIndex={parked ? undefined : -1}
      data-testid="file-preview-host"
      data-mode={parked ? 'parked' : peeking ? 'peek' : 'page'}
      onAnimationEnd={() => setArriving(false)}
      onKeyDown={
        peeking
          ? (event) => {
              if (event.key !== 'Escape' || event.defaultPrevented) return
              event.stopPropagation()
              dismissPeek(hide)
            }
          : onPage
            ? (event) => {
                const direction = steps && stepOfKey(event)
                if (direction) {
                  if (!pagesTakeKey(event) && !step(direction)) return
                  event.preventDefault()
                  event.stopPropagation()
                  return
                }
                if (event.key !== 'Escape' || event.defaultPrevented || typing(event.target)) return
                event.stopPropagation()
                closePage()
              }
            : undefined
      }
      className={cn(
        'flex flex-col overflow-hidden',
        parked && 'invisible pointer-events-none fixed top-0 left-[-120vw] z-[-1] h-[80dvh]',
        peeking && 'h-full min-h-0 min-w-0 bg-card',
        peeking && !inSplit && 'border-l border-border',
        peeking &&
          arriving &&
          'animate-in fade-in-0 slide-in-from-right-4 duration-deliberate ease-entrance motion-reduce:animate-none',
        onPage && 'bg-card fixed inset-0 z-40',
        onPage && !stoodThereAlready && 'animate-in fade-in-0 duration-base ease-entrance motion-reduce:animate-none',
      )}
      style={parked || (peeking && !inSplit) ? { width: peekWidth } : onPage ? pageBox : undefined}
    >
      {onPage && steps?.total && (
        <span className="sr-only" aria-live="polite" data-testid="file-preview-position">
          {name}. {t('preview.filePosition', { position: steps.position, total: steps.total })}
        </span>
      )}
      <DocumentView
        file={file}
        steps={onPage && steps ? steps : undefined}
        onStep={step}
        visible={!parked}
        placement={peeking ? 'beside' : 'page'}
        placeLabel={onPage ? placeLabel : undefined}
        cameFrom={cameFrom}
        projectId={context.projectId}
        projectName={context.projectName}
        canManage={context.canManage}
        scope={context.scope}
        shelf={context.shelf}
        canCollaborate={context.canCollaborate}
        lifecyclePermissions={context.lifecyclePermissions}
        viewerUserId={context.viewerUserId}
        showModels={context.showModels}
        detailsLead={context.detailsLead}
        onClose={onPage ? closePage : () => dismissPeek(hide)}
        onExpand={peeking ? expand : undefined}
        onRenamed={(fileId, displayName) => {
          patchFile(fileId, renamedTo(displayName, file.revisionFacts))
          context.onRenamed?.(fileId, displayName)
        }}
        onDeleted={(fileId) => {
          drop(fileId)
          context.onDeleted?.(fileId)
        }}
        onMoved={(fileId, folderId) => {
          patchFile(fileId, { folderId })
          context.onMoved?.(fileId, folderId)
        }}
        onArranged={(fileId, pageFacts) => {
          patchFile(fileId, { pageFacts })
          context.onArranged?.(fileId, pageFacts)
        }}
        onCopy={context.onCopy}
        onReingested={(fileId, status) => {
          patchFile(fileId, { status })
          context.onReingested?.(fileId, status)
        }}
        onTagsUpdated={(fileId, tags, topics) => {
          patchFile(fileId, topics === undefined ? { tags } : { tags, topics })
          context.onTagsUpdated?.(fileId, tags, topics)
        }}
        onOpenDocument={context.onOpenDocument}
        onRevisionChanged={(fileId, revision) => {
          patchFile(fileId, { revision })
          context.onRevisionChanged?.(fileId, revision)
        }}
        onAssigneesChanged={(assignees) => patchFile(file.id, { assignees })}
        onLifecycleChanged={(fileId, summary) => {
          patchFile(fileId, summary)
          context.onLifecycleChanged?.(fileId, summary)
        }}
        onMarksChanged={(fileId, marks) => {
          patchFile(fileId, { marks })
          context.onMarksChanged?.(fileId, marks)
        }}
      />
    </div>
  )
}

function placeLabelOf(scope: DocumentScope, tNav: (key: 'personalShelf' | 'sections.officeShelf' | 'sections.files') => string): string {
  if (scope === 'personal') return tNav('personalShelf')
  if (scope === 'officeShelf') return tNav('sections.officeShelf')
  return tNav('sections.files')
}

export type FilePeekPlacement = 'beside' | 'dismissed' | 'away'

export function useFilePeekPlacement(): FilePeekPlacement {
  const pathname = usePathname()
  const isMobile = useIsMobile()
  const file = useFilePreviewStore((state) => state.file)
  const mode = useFilePreviewStore((state) => state.mode)
  const hidden = useFilePreviewStore((state) => state.hidden)

  const roomForIt = file !== null && mode === 'peek' && peekHasRoom(pathname, isMobile)
  if (!roomForIt) return 'away'
  return hidden ? 'dismissed' : 'beside'
}

export function useFilePeekBesideChat(): boolean {
  return useFilePeekPlacement() === 'beside'
}

function FilePreviewSplit({
  split,
  children,
}: {
  split: boolean
  children: ReactNode
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const peekWidth = useFilePreviewStore((state) => state.peekWidth)
  const ownPeekWidth = useFilePreviewStore((state) => state.ownPeekWidth)
  const setPeekWidth = useFilePreviewStore((state) => state.setPeekWidth)
  const restorePeekWidth = useFilePreviewStore((state) => state.restorePeekWidth)
  const hide = useFilePreviewStore((state) => state.hide)
  const peek = useFilePreviewStore((state) => state.peek)
  const dismissed = useFilePeekPlacement() === 'dismissed'

  return (
    <DockedSplit
      id="file-ask"
      open={split}
      width={peekWidth}
      minWidth={FILE_PEEK_WIDTH_MIN}
      maxWidth={FILE_PEEK_WIDTH_MAX}
      pageFloor={FILE_PEEK_CHAT_MIN}
      ownWidth={ownPeekWidth}
      defaultWidth={defaultPeekWidth}
      onWidthChange={setPeekWidth}
      onDismiss={hide}
      restoreWidth={restorePeekWidth}
      resizeLabel={t('preview.resizePeek')}
      restore={dismissed ? { label: t('assignment.showFile'), onRestore: peek, testId: 'file-peek-restore' } : null}
      panel={<FilePreviewHost presentation={split ? 'split' : undefined} />}
    >
      {children}
    </DockedSplit>
  )
}

export function FilePreviewBridge({ side, children }: { side: string | null | undefined; children: ReactNode }): JSX.Element {
  useLayoutEffect(() => useFilePreviewStore.getState().showOn(side), [side])
  const split = useFilePeekBesideChat()
  const pathname = usePathname()
  useEffect(() => closePageLeftBehind, [pathname])
  useEffect(followOpenChat, [])
  useEffect(followPages, [])
  useEffect(() => whenIdle(() => void DocumentView.prefetch()), [])
  return (
    <>
      <Suspense fallback={null}>
        <MarkLinkRelease />
      </Suspense>
      <FilePreviewSplit split={split}>{children}</FilePreviewSplit>
      <NewPageSheet />
    </>
  )
}

function closePageLeftBehind(): void {
  const preview = useFilePreviewStore.getState()
  if (!preview.file || preview.mode !== 'modal' || preview.handoff) return
  if (new URL(window.location.href).searchParams.get('doc') !== preview.file.id) preview.close()
}

function dismissPeek(hide: () => void): void {
  hide()
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>('[data-testid="composer-show-file"]')?.focus()
  })
}
