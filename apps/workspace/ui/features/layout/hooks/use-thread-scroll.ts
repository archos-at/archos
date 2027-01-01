import { useCallback, useEffect, useRef, useState } from 'react'
import { glideScrollTo, type GlideHandle } from '@/components/motion/glide-scroll'
import { rememberThreadPosition, type ThreadPosition } from '../lib/thread-positions'
import {
  GESTURE_SETTLE_MS,
  READER_SCROLL_MS,
  UNSEEN_SLACK_PX,
  coveredAtFoot,
  liesOverControl,
  layoutTop,
  visibleBottom,
} from '../components/chat-area/chat-area-helpers'
import { TOOLBAR_CLEAR_VAR } from '../lib/toolbar-clearance'

const OPENS_IN_VIEW = '[data-opens-in-view]'
const LANDS_WHOLE = 'whole'
const QUESTION_SEEN_PX = 24

export function useThreadScrollState() {
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const followRef = useRef(true)
  const lastReaderInputRef = useRef(0)
  const lastScrollHeightRef = useRef(0)
  const touchActiveRef = useRef(false)
  const pressedAtRestRef = useRef(false)
  const openedRef = useRef<{ box: HTMLElement; height: number } | null>(null)
  const jumpedRef = useRef(false)
  const followRafRef = useRef(0)
  const glideRef = useRef<GlideHandle | null>(null)
  const retryAtRef = useRef(-Infinity)
  const [showScrollButton, setShowScrollButton] = useState(false)
  const scrollButtonRef = useRef<HTMLButtonElement>(null)
  const [scrollButtonInTheWay, setScrollButtonInTheWay] = useState(false)
  const [questionBelow, setQuestionBelow] = useState<string | null>(null)
  const questionBelowRef = useRef<string | null>(null)
  const anchorSpacerRef = useRef<HTMLDivElement>(null)
  const anchoredRef = useRef(false)
  const anchorSettledRef = useRef(false)
  const deepLinkedConversationRef = useRef<string | undefined>(undefined)
  const shownConversationIdRef = useRef<string | undefined>(undefined)
  const positionRafRef = useRef(0)
  return {
    scrollContainerRef,
    contentRef,
    followRef,
    lastReaderInputRef,
    lastScrollHeightRef,
    touchActiveRef,
    pressedAtRestRef,
    openedRef,
    jumpedRef,
    followRafRef,
    glideRef,
    retryAtRef,
    showScrollButton,
    setShowScrollButton,
    scrollButtonRef,
    scrollButtonInTheWay,
    setScrollButtonInTheWay,
    questionBelow,
    setQuestionBelow,
    questionBelowRef,
    anchorSpacerRef,
    anchoredRef,
    anchorSettledRef,
    deepLinkedConversationRef,
    shownConversationIdRef,
    positionRafRef,
  }
}

export type ThreadScrollState = ReturnType<typeof useThreadScrollState>

export function useThreadFollow(
  scroll: ThreadScrollState,
  {
    activeConversationId,
    listReady,
    isEmpty,
    isTargetPending,
    turnLiveRef,
    stepsPhaseRef,
    reducedMotionRef,
  }: {
    activeConversationId: string | undefined
    listReady: boolean
    isEmpty: boolean
    isTargetPending: () => boolean
    turnLiveRef: { current: boolean }
    stepsPhaseRef: { current: boolean }
    reducedMotionRef: { current: boolean }
  }
) {
  const {
    scrollContainerRef,
    contentRef,
    anchorSpacerRef,
    anchoredRef,
    anchorSettledRef,
    followRef,
    jumpedRef,
    glideRef,
    lastReaderInputRef,
    lastScrollHeightRef,
    touchActiveRef,
    pressedAtRestRef,
    openedRef,
    followRafRef,
    shownConversationIdRef,
    positionRafRef,
    setShowScrollButton,
    scrollButtonRef,
    setScrollButtonInTheWay,
    setQuestionBelow,
    questionBelowRef,
  } = scroll

  const unseenBelow = useCallback((): number => {
    const container = scrollContainerRef.current
    const spacer = anchorSpacerRef.current
    if (!container || !spacer) return 0
    return spacer.getBoundingClientRect().top - visibleBottom(container)
  }, [])

  const scrollToContentEnd = useCallback(
    (behavior: ScrollBehavior) => {
      const el = scrollContainerRef.current
      if (!el) return
      const delta = unseenBelow()
      if (Math.abs(delta) < 1) return
      el.scrollTo({ top: el.scrollTop + delta, behavior })
    },
    [unseenBelow]
  )

  const updateScrollButton = useCallback(() => {
    const waiting = questionBelowRef.current
    const container = scrollContainerRef.current
    const row = waiting && document.getElementById(`message-${waiting}`)
    if (waiting && container && (!row || layoutTop(row) - visibleBottom(container) < -QUESTION_SEEN_PX)) {
      questionBelowRef.current = null
      setQuestionBelow(null)
    }
    const asksToBeSeen = questionBelowRef.current !== null || !stepsPhaseRef.current
    const show = asksToBeSeen && !followRef.current && unseenBelow() > UNSEEN_SLACK_PX
    setShowScrollButton((prev) => (prev === show ? prev : show))
    setScrollButtonInTheWay(container !== null && liesOverControl(scrollButtonRef.current, container))
  }, [unseenBelow])

  const keepOpenedInView = useCallback(() => {
    const opened = openedRef.current
    if (!opened || (turnLiveRef.current && followRef.current)) return
    const height = opened.box.getBoundingClientRect().height
    const grew = height > opened.height
    opened.height = Math.max(height, opened.height)
    if (!grew || isTargetPending()) return
    const glides = opened.box.dataset.opensInView === LANDS_WHOLE && !reducedMotionRef.current
    opened.box.scrollIntoView({ block: 'nearest', behavior: glides ? 'smooth' : 'instant' })
  }, [isTargetPending])

  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container) return
    const touched = () => {
      lastReaderInputRef.current = performance.now()
      openedRef.current = null
    }
    const clicked = (event: Event) => {
      pressedAtRestRef.current = !turnLiveRef.current
      const box = (event.target as Element).closest<HTMLElement>(OPENS_IN_VIEW)
      if (box) box.style.scrollMarginTop = `var(${TOOLBAR_CLEAR_VAR}, 4.5rem)`
      const placed = box?.getBoundingClientRect()
      const runsOnBelow = placed !== undefined && placed.bottom > visibleBottom(container)
      openedRef.current = box && placed && !runsOnBelow ? { box, height: placed.height } : null
    }
    const pressed = () => {
      pressedAtRestRef.current = !turnLiveRef.current
    }
    const touchStart = () => {
      touchActiveRef.current = true
      touched()
    }
    const touchEnd = () => {
      touchActiveRef.current = false
      touched()
    }
    const events = ['wheel', 'touchmove', 'pointerdown'] as const
    for (const type of events) container.addEventListener(type, touched, { passive: true })
    container.addEventListener('pointerdown', pressed, { passive: true })
    container.addEventListener('click', clicked)
    container.addEventListener('touchstart', touchStart, { passive: true })
    container.addEventListener('touchend', touchEnd, { passive: true })
    container.addEventListener('touchcancel', touchEnd, { passive: true })
    window.addEventListener('keydown', touched)
    return () => {
      for (const type of events) container.removeEventListener(type, touched)
      container.removeEventListener('pointerdown', pressed)
      container.removeEventListener('click', clicked)
      container.removeEventListener('touchstart', touchStart)
      container.removeEventListener('touchend', touchEnd)
      container.removeEventListener('touchcancel', touchEnd)
      window.removeEventListener('keydown', touched)
    }
  }, [isEmpty, listReady])

  const capturePosition = useCallback((): ThreadPosition | null => {
    const container = scrollContainerRef.current
    const content = contentRef.current
    if (!container || !content) return null
    if (unseenBelow() <= UNSEEN_SLACK_PX) return { atEnd: true }
    const top = container.getBoundingClientRect().top
    for (const row of content.querySelectorAll<HTMLElement>('[id^="message-"]')) {
      const rect = row.getBoundingClientRect()
      if (rect.bottom <= top) continue
      return { atEnd: false, messageId: row.id.slice('message-'.length), offsetTop: rect.top - top }
    }
    return null
  }, [unseenBelow])

  const fitAnchorSpacer = useCallback(() => {
    const container = scrollContainerRef.current
    const spacer = anchorSpacerRef.current
    if (!anchoredRef.current || !container || !spacer) return
    const target = container.querySelector<HTMLElement>('[data-chat-anchor="true"]')
    if (!target) return
    const padding =
      Number.parseFloat(getComputedStyle(spacer.parentElement ?? spacer).paddingBottom) || 0
    const top = spacer.getBoundingClientRect().top
    const unfilled = container.clientHeight - (top - layoutTop(target)) - padding
    const inView = container.getBoundingClientRect().bottom - padding - top
    const settled = anchorSettledRef.current && !turnLiveRef.current
    const room = `${Math.max(0, Math.round(settled ? Math.min(unfilled, inView) : unfilled))}px`
    if (spacer.style.minHeight !== room) spacer.style.minHeight = room
  }, [])

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el) return
    const now = performance.now()
    const heightChanged = el.scrollHeight !== lastScrollHeightRef.current
    lastScrollHeightRef.current = el.scrollHeight
    const readerDriven = !heightChanged && now - lastReaderInputRef.current < READER_SCROLL_MS
    if (readerDriven) {
      lastReaderInputRef.current = now
      const atEnd = unseenBelow() <= 80
      followRef.current = atEnd && (!anchoredRef.current || jumpedRef.current)
    }
    if (anchorSettledRef.current && !turnLiveRef.current) {
      fitAnchorSpacer()
      lastScrollHeightRef.current = el.scrollHeight
    }
    updateScrollButton()
    const conversationId = shownConversationIdRef.current
    if (!conversationId || positionRafRef.current) return
    positionRafRef.current = requestAnimationFrame(() => {
      positionRafRef.current = 0
      if (shownConversationIdRef.current !== conversationId) return
      const position = capturePosition()
      if (position) rememberThreadPosition(conversationId, position)
    })
  }, [unseenBelow, updateScrollButton, capturePosition, fitAnchorSpacer])


  useEffect(() => {
    const content = contentRef.current
    const viewport = scrollContainerRef.current
    if (!content) return
    let lastHeight = content.getBoundingClientRect().height
    const observer = new ResizeObserver((entries) => {
      let height = lastHeight
      let viewportResized = false
      for (const entry of entries) {
        if (entry.target === content) height = entry.contentRect.height
        else if (entry.target === viewport) viewportResized = true
      }
      const grew = height > lastHeight
      lastHeight = height
      fitAnchorSpacer()
      keepOpenedInView()
      const grewUnderPress = pressedAtRestRef.current && !turnLiveRef.current
      if (followRef.current && ((grew && !grewUnderPress) || viewportResized) && !isTargetPending()) {
        cancelAnimationFrame(followRafRef.current)
        followRafRef.current = requestAnimationFrame(() => {
          if (!followRef.current) return
          const handOnScroll =
            touchActiveRef.current ||
            performance.now() - lastReaderInputRef.current < GESTURE_SETTLE_MS
          if (handOnScroll) return
          scrollToContentEnd(turnLiveRef.current || reducedMotionRef.current ? 'auto' : 'smooth')
        })
      }
      updateScrollButton()
    })
    observer.observe(content)
    if (viewport) observer.observe(viewport)
    let covered = viewport ? coveredAtFoot(viewport) : 0
    const composerWatch = new MutationObserver(() => {
      fitAnchorSpacer()
      if (!viewport) return
      const grew = coveredAtFoot(viewport) - covered
      covered += grew
      const unseen = unseenBelow()
      if (grew > 0 && unseen > 0 && unseen - grew <= UNSEEN_SLACK_PX && !touchActiveRef.current && !isTargetPending()) {
        scrollToContentEnd('auto')
      }
      updateScrollButton()
    })
    for (let host = viewport?.parentElement; host; host = host.parentElement) {
      composerWatch.observe(host, { attributes: true, attributeFilter: ['style'] })
    }
    return () => {
      cancelAnimationFrame(followRafRef.current)
      observer.disconnect()
      composerWatch.disconnect()
    }
  }, [
    scrollToContentEnd,
    fitAnchorSpacer,
    keepOpenedInView,
    updateScrollButton,
    unseenBelow,
    isTargetPending,
    isEmpty,
    listReady,
    activeConversationId,
  ])

  useEffect(() => () => glideRef.current?.stop(), [])

  const settleAnchorSpacer = useCallback(() => {
    anchorSettledRef.current = true
    fitAnchorSpacer()
  }, [fitAnchorSpacer])

  const handleScrollToLatest = useCallback(() => {
    glideRef.current?.stop()
    const container = scrollContainerRef.current
    const waiting = questionBelowRef.current
    const row = waiting ? document.getElementById(`message-${waiting}`) : null
    if (container && row) {
      questionBelowRef.current = null
      setQuestionBelow(null)
      setShowScrollButton(false)
      const margin = Number.parseFloat(getComputedStyle(row).scrollMarginTop) || 0
      const top = container.scrollTop + layoutTop(row) - container.getBoundingClientRect().top - margin
      glideRef.current = glideScrollTo(container, top, { reducedMotion: reducedMotionRef.current })
      return
    }
    followRef.current = true
    jumpedRef.current = true
    pressedAtRestRef.current = false
    setShowScrollButton(false)
    scrollToContentEnd(reducedMotionRef.current ? 'auto' : 'smooth')
  }, [scrollToContentEnd])

  return { handleScroll, handleScrollToLatest, fitAnchorSpacer, settleAnchorSpacer }
}
