import { useAuth } from '@/adapters/auth'
import { usePathname } from 'next/navigation'
import { chatSideOf } from '@/components/shell/rail-mode'
import {
  useState,
  useCallback,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useId,
} from 'react'
import {
  motionQuick,
  motionQuickExit,
  useIconSwapTransition,
  useMotionToken,
} from '@/components/motion'
import { useWebSocketChat, useIsCurrentSessionBusy } from '@/features/chat'
import { useAgentQuestions } from '@/features/chat/agent-questions'
import { useChatStore } from '@/features/chat/store'
import { excerptFor } from '@/features/chat/answer-excerpt'
import { useRestrictingOtherProjects } from '@/features/chat/hooks/use-restricting-other-projects'
import { useChatScreening } from '@/features/chat/hooks/use-chat-screening'
import { composerCapabilities } from '@/features/collaboration/lib/composer-capabilities'
import { resolveAddressee } from '@/features/collaboration/lib/composer-routing'
import { useAwaitingState } from '@/features/collaboration/hooks/use-sharing'
import { useTypingBroadcast } from '@/features/collaboration/hooks/use-typing-broadcast'
import {
  useThreadRole,
  useThreadSharing,
  useTurnActorName,
} from '@/shared/collaboration/thread-sharing'
import { insertMention } from '@/lib/mentions/mention-text'
import { type MentionCandidate } from '@/lib/mentions/types'
import { useSlashCommand } from '@/features/skills/hooks/use-slash-command'
import { useDocumentReference } from '@/features/search'
import type { DocumentHit } from '@/lib/search/search-wire'
import { useLayoutStore } from '../../store'
import { selectKnowledgeLayerOpen } from '../../source-catalog'
import { useFieldHeight } from './use-field-height'
import type { ComposerNote, ScreeningHold } from './composer-types'
import { renderComposerHint } from './composer-hint'
import { useArrivingText } from '../../hooks/use-arriving-text'
import { useComposerText } from '../../hooks/use-composer-text'
import { useComposerPrefill } from '../../hooks/use-composer-prefill'
import { useComposerSubject } from '../../hooks/use-composer-subject'
import { useComposerMentions } from '../../hooks/use-composer-mentions'
import { isBeingRead, useHeldMessage, useReadyFiles, usePerChat } from '../../hooks/use-held-message'
import { useComposerQuestions } from '../../hooks/use-composer-questions'
import { useComposerApproval } from '../../hooks/use-composer-approval'
import { useComposerFocus } from '../../hooks/use-composer-focus'
import { useComposerSubmit } from '../../hooks/use-composer-submit'
import { useComposerKeyboard } from '../../hooks/use-composer-keyboard'
import { useComposerAttachments } from '../../hooks/use-composer-attachments'
import { useAppConfig } from '@/shared/context'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { researchCopy } from '@/i18n/namespaces/research'
import {
  createDictationChannel,
  useDictationUnderWay,
  createDictationShortcut,
  insertTranscript,
  textBeforeDictation,
  type ComposerCaret,
} from '@/features/dictation'
import { useFileUpload } from '@/features/documents'
import type { TrackedFile } from '@/features/documents/types'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { useFilePeekBesideChat } from '@/features/documents/components/file-preview-host'

export type ConnectionMode = 'sse' | 'websocket'

export interface InputAreaProps {
  placeholder?: string
  isAuthenticated?: boolean
  connectionMode?: ConnectionMode
  canCollaborate?: boolean
  canChatInProject?: boolean
  addressSettled?: boolean
}

export function useInputAreaController({
  placeholder,
  isAuthenticated = false,
  connectionMode = 'websocket',
  canCollaborate = false,
  canChatInProject = true,
  addressSettled = true,
}: InputAreaProps) {
  const t = useTranslations(researchCopy)
  const tChat = useTranslations(chatCopy)
  const tCollab = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  const [chatMessage, setMessage] = useState('')
  const dictationCaretRef = useRef<ComposerCaret | null>(null)
  const [composerNote, setComposerNote] = useState<ComposerNote | null>(null)
  const rememberDictationCaret = useCallback((e: { currentTarget: HTMLTextAreaElement }) => {
    dictationCaretRef.current = {
      start: e.currentTarget.selectionStart,
      end: e.currentTarget.selectionEnd,
    }
  }, [])

  const composerRef = useRef<HTMLDivElement>(null)
  const pendingCaretRef = useRef<number | null>(null)

  const [previewFile, setPreviewFile] = useState<TrackedFile | null>(null)
  const [manageFilesOpen, setManageFilesOpen] = useState(false)

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const composerRootRef = useRef<HTMLDivElement>(null)

  const { fileUpload: fileUploadConfig } = useAppConfig()

  const isBusy = useIsCurrentSessionBusy()

  const wsChat = useWebSocketChat({
    autoConnect: connectionMode === 'websocket',
    canCollaborate,
  })

  const currentConversationId = useChatStore((state) => state.currentConversation?.id)
  const routeSide = chatSideOf(usePathname() ?? '')
  const chatHasProject = useChatStore((state) =>
    state.currentConversation
      ? state.currentConversation.projectId != null
      : routeSide !== undefined
        ? routeSide !== null
        : state.projectId != null
  )
  const ensureSession = useChatStore((state) => state.ensureSession)

  const composerSubject = useChatStore((state) => state.composerSubject)
  const setComposerSubject = useChatStore((state) => state.setComposerSubject)
  const composerExcerpt = useChatStore((state) => excerptFor(state.composerExcerpt, state.currentConversation?.id))
  const setComposerExcerpt = useChatStore((state) => state.setComposerExcerpt)
  const clearComposerExcerpt = useCallback(() => setComposerExcerpt(null), [setComposerExcerpt])
  useComposerFocus(textareaRef, composerExcerpt)
  const previewFileId = useFilePreviewStore((state) => state.file?.id ?? null)
  const previewExpanded = useFilePreviewStore((state) => state.mode === 'expanded' && !state.hidden)
  const peekBesideChat = useFilePeekBesideChat()
  const fileDockVisible =
    (peekBesideChat || previewExpanded) &&
    previewFileId !== null &&
    previewFileId === composerSubject?.resourceId

  const setComposerDraft = useChatStore((state) => state.setComposerDraft)

  const currentSessionId = currentConversationId

  const chatProjectId = useChatStore((state) => state.projectId)
  const otherProjects = useRestrictingOtherProjects(currentConversationId)
  const upload = useFileUpload({
    collectionName: currentConversationId,
    conversationProjectId: chatProjectId,
  })
  const { sessionFiles, deleteFile, retryFile, isUploading, error: uploadError, clearError } = upload

  const pendingCount = sessionFiles.filter(isBeingRead).length

  const isReady = useReadyFiles(sessionFiles)

  const heldForUpload = useHeldMessage(currentConversationId, sessionFiles)
  const heldText = heldForUpload.held?.text
  const [screeningHold, setScreeningHold] = usePerChat<ScreeningHold>(currentConversationId)
  const screenChat = useChatScreening()

  const subject = useComposerSubject(sessionFiles)

  const setRespondToInteractionFn = useChatStore((state) => state.setRespondToInteractionFn)
  const { sendMessage, isLoading, respondToInteraction, pendingInteraction, noteSendIntent, canSteer } =
    wsChat
  useEffect(() => {
    setRespondToInteractionFn(respondToInteraction)
    return () => setRespondToInteractionFn(null)
  }, [respondToInteraction, setRespondToInteractionFn])

  const setChatSendFn = useChatStore((state) => state.setChatSendFn)
  useEffect(() => {
    setChatSendFn((content, options) => void sendMessage(content, options))
    return () => setChatSendFn(null)
  }, [sendMessage, setChatSendFn])

  const knowledgeLayerAvailable = useLayoutStore(selectKnowledgeLayerOpen)
  const projectId = useChatStore((s) => s.projectId)

  const isStreaming = useChatStore((s) => s.isStreaming)

  const { user, isLoading: authLoading } = useAuth()
  const questions = useAgentQuestions({
    viewerId: user?.id,
    skipped: tChat('agentPrompt.questions.skipped'),
    isAttached: (name) => sessionFiles.some((file) => file.fileName === name && file.status !== 'failed'),
  })
  const isResponseMode = !!pendingInteraction || questions !== null
  const canMention = canCollaborate && chatHasProject && !isResponseMode

  const showStop = isStreaming && !isResponseMode
  const sendGlyph: 'stop' | 'sending' | 'send' = showStop ? 'stop' : isLoading ? 'sending' : 'send'
  const sendControlJobRef = useRef(showStop)
  const sendControlSwappedAtRef = useRef(Number.NEGATIVE_INFINITY)
  useLayoutEffect(() => {
    if (sendControlJobRef.current === showStop) return
    sendControlJobRef.current = showStop
    sendControlSwappedAtRef.current = performance.now()
  }, [showStop])
  const { enter: glyphEnter, exit: glyphExit } = useIconSwapTransition()
  const holdEnter = useMotionToken(motionQuick)
  const holdExit = useMotionToken(motionQuickExit)

  const otherPersonsTurnName = useTurnActorName(canCollaborate ? currentSessionId : null)

  const myThreadRole = useThreadRole(canCollaborate ? currentSessionId : null)
  const threadSharing = useThreadSharing(canCollaborate ? currentSessionId : null)

  const capabilities = composerCapabilities({
    isAuthenticated,
    canCollaborate,
    sharing: threadSharing,
    myRole: myThreadRole,
    mayChatInProject: canChatInProject,
    isBusy,
    isResponseMode,
    otherPersonsTurn: Boolean(otherPersonsTurnName),
    ownTurnStreaming: showStop,
  })

  const { onTyping, onStoppedTyping } = useTypingBroadcast({
    conversationId: currentSessionId ?? null,
    enabled: capabilities.canBroadcastTyping,
  })

  const isDisabledByAuth = !isAuthenticated
  const isViewerInSharedThread = capabilities.deniedBy === 'read-only-role'
  const cannotChatInProject = capabilities.deniedBy === 'no-project-chat-permission'
  const cannotContribute = !capabilities.canContribute
  const { approvalPanel, coversField } = useComposerApproval({
    viewerId: user?.id, mayDecide: !cannotContribute, respond: respondToInteraction, textareaRef,
  })
  const disabled = !capabilities.canCompose || coversField
  const draftLocked = !capabilities.canDraft
  const typingAhead = disabled && !draftLocked
  const steering = typingAhead && showStop && Boolean(canSteer)
  const typeAheadHintId = useId()

  const {
    mentions, sendableMentions,
    setMentions,
    mentionQuery,
    setMentionQuery,
    setMentionDismissed,
    mentionAria,
    setMentionAria,
    mentionPickerRef,
    mentionData,
    mentionsLoading,
    syncMentionQuery,
    mentionPickerOpen,
  } = useComposerMentions({ currentSessionId, canMention, draftLocked })

  const signingIn = isDisabledByAuth && authLoading && canChatInProject
  const composerText = useComposerText({ conversationId: currentConversationId, addressSettled, heldText, setMessage })
  const { arriving, early, shownFor, keepEarly } = composerText
  const stillArriving = arriving || signingIn
  const answering = stillArriving ? null : questions
  const message = answering ? answering.draft.own : chatMessage

  useFieldHeight(textareaRef, message, !coversField)

  useComposerPrefill({ textareaRef, currentSessionId, disabled: isDisabledByAuth || arriving || questions !== null, message, setMessage, setMentions })

  const getPlaceholder = (): string => {
    if (!isAuthenticated && !authLoading) return t('inputArea.signInToStart')
    if (answering) return tChat(answering.asked.options.length > 0 ? 'agentPrompt.questions.own' : 'agentPrompt.questions.free')
    if (isResponseMode) return t('inputArea.typeResponse')
    if (steering) return t('inputArea.steer')
    if (typingAhead) return t('inputArea.typeAhead')
    if (isBusy) return t('inputArea.pleaseWait')
    if (composerSubject) return tChat('composer.placeholderSubject')
    return placeholder ?? tChat(chatHasProject ? 'composer.placeholder' : 'composer.placeholderPersonal')
  }

  const waitingReply = heldForUpload.held?.reply === true
  const { release } = heldForUpload
  const dropWaiting = useCallback(() => {
    setScreeningHold(null)
    if (waitingReply) release()
  }, [setScreeningHold, waitingReply, release])

  const writeDraft = useCallback(
    (value: string, caret: number | null = value.length) => {
      if (isDisabledByAuth && !signingIn) return // Don't allow typing when not authenticated

      let sessionId = stillArriving ? undefined : currentConversationId
      if (!stillArriving && !sessionId && value.trim().length > 0) {
        sessionId = ensureSession()
        if (sessionId) shownFor.current = sessionId
      }

      setMessage(value)
      setScreeningHold(null)
      if (stillArriving || (!sessionId && value.trim())) keepEarly(value)
      else early.current = null
      if (sessionId) setComposerDraft(sessionId, value)
      syncMentionQuery(value, caret)
      syncSlashQueryRef.current?.(value, caret ?? value.length)
      syncReferenceQueryRef.current?.(value, caret ?? value.length)
      if (value.trim()) onTyping()
      else onStoppedTyping()
    },
    [
      isDisabledByAuth,
      signingIn,
      currentConversationId,
      stillArriving,
      keepEarly,
      early,
      shownFor,
      ensureSession,
      setComposerDraft,
      setScreeningHold,
      syncMentionQuery,
      onTyping,
      onStoppedTyping,
    ]
  )

  const handleValueChange = useCallback(
    (value: string, caret: number | null = value.length) => {
      if (!answering) return writeDraft(value, caret)
      dropWaiting()
      answering.write(value)
      syncMentionQuery(value, caret)
      syncReferenceQueryRef.current?.(value, caret ?? value.length)
    },
    [answering, writeDraft, dropWaiting, syncMentionQuery]
  )
  useArrivingText(
    {
      textareaRef,
      canWrite: !isDisabledByAuth && !draftLocked,
      refusesText: !isDisabledByAuth && cannotContribute,
      conversationId: currentConversationId,
      message,
      write: writeDraft,
    },
    composerText
  )

  const handleMentionSomeone = useCallback(() => {
    if (cannotContribute || !canMention) return
    const el = textareaRef.current
    const base = message.length > 0 && !message.endsWith(' ') ? `${message} ` : message
    const next = `${base}@`
    handleValueChange(next, next.length)
    setMentionDismissed(false)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(next.length, next.length)
    })
  }, [message, handleValueChange, cannotContribute, canMention])

  const syncMentionQueryFromElement = useCallback(
    (element: HTMLTextAreaElement) => {
      syncMentionQuery(element.value, element.selectionStart)
      syncSlashQueryRef.current?.(element.value, element.selectionStart)
      syncReferenceQueryRef.current?.(element.value, element.selectionStart)
    },
    [syncMentionQuery]
  )

  const syncSlashQueryRef = useRef<((text: string, caret: number) => void) | null>(null)
  const replaceComposerText = useCallback(
    (text: string, caret: number) => {
      pendingCaretRef.current = caret
      handleValueChange(text, caret)
    },
    [handleValueChange]
  )
  const slash = useSlashCommand({
    text: message,
    enabled: !cannotContribute && !isResponseMode,
    projectId,
    onReplaceText: replaceComposerText,
  })
  syncSlashQueryRef.current = slash.syncQuery

  const syncReferenceQueryRef = useRef<((text: string, caret: number) => void) | null>(null)
  const referenceScope = useMemo(
    () => (projectId ? { scope: 'project' as const, projectId } : {}),
    [projectId]
  )
  const pickReference = useCallback(
    (hit: DocumentHit) =>
      hit.shelf !== 'personal' &&
      setComposerSubject({
        resourceType: 'document',
        resourceId: hit.id,
        title: hit.title ?? hit.name,
        filename: hit.filename,
        shelf: hit.shelf,
      }),
    [setComposerSubject]
  )
  const reference = useDocumentReference({
    text: message,
    enabled: !cannotContribute,
    scope: referenceScope,
    onReplaceText: replaceComposerText,
    onPick: pickReference,
  })
  syncReferenceQueryRef.current = reference.syncQuery

  const handleTranscript = useCallback(
    (transcript: string) => {
      const inserted = insertTranscript(message, transcript, dictationCaretRef.current)
      if (!inserted) return
      setComposerNote(null)
      dictationCaretRef.current = { start: inserted.caret, end: inserted.caret }
      replaceComposerText(inserted.value, inserted.caret)
    },
    [message, replaceComposerText]
  )

  const draftRef = useRef(message)
  useEffect(() => {
    draftRef.current = message
  }, [message])
  const readDictationContext = useCallback(
    () => screenChat(textBeforeDictation(draftRef.current, dictationCaretRef.current)).text,
    [screenChat]
  )

  const dictationChannel = useMemo(() => createDictationChannel(), [])
  const isDictating = useDictationUnderWay(dictationChannel)
  const dictationShortcut = useMemo(
    () => createDictationShortcut(() => dictationChannel.get()),
    [dictationChannel]
  )
  const reportDictationError = useCallback(
    (text: string) => setComposerNote({ text, tone: 'error' }),
    []
  )
  const explainDictation = useCallback(
    (reason: string) => setComposerNote({ text: reason, tone: 'info' }),
    []
  )

  useEffect(() => {
    const caret = pendingCaretRef.current
    if (caret === null) return
    pendingCaretRef.current = null
    const el = textareaRef.current
    if (!el) return
    el.focus()
    el.setSelectionRange(caret, caret)
  }, [message])

  const { awaiting } = useAwaitingState(
    canCollaborate && threadSharing === 'shared' ? (currentSessionId ?? null) : null,
    canCollaborate && threadSharing === 'shared'
  )
  const threadAwaitsHuman = (awaiting?.pending.length ?? 0) > 0

  const addressee = useMemo(
    () =>
      resolveAddressee({
        text: message,
        mentions,
        awaitingHuman: threadAwaitsHuman,
        canCollaborate: canMention,
      }),
    [message, mentions, threadAwaitsHuman, canMention]
  )
  const activeMentions = addressee.mentions
  const taggedHumans = addressee.humans
  const agentTagged = addressee.agentTagged

  const {
    handleSubmit,
    sendReply,
    sendScreenedMasked,
    editScreened,
    sendHeldNow,
    handleSendControlClick,
    handleSendControlKeyDown,
  } = useComposerSubmit({
    wsChat,
    message,
    setMessage,
    mentions: sendableMentions,
    setMentions,
    setMentionQuery,
    canCollaborate,
    threadAwaitsHuman,
    currentConversationId,
    arriving,
    disabled,
    steering,
    isResponseMode,
    questions: answering,
    showStop,
    pendingCount,
    uploadFailed: sessionFiles.some((file) => file.status === 'failed'),
    isReady,
    heldForUpload,
    screeningHold,
    setScreeningHold,
    screenChat,
    onStoppedTyping,
    textareaRef,
    sendControlSwappedAtRef,
  })

  const questionSteps = useComposerQuestions({
    questions: answering, message, dropWaiting, sendReply, textareaRef,
  })

  const { handleKeyDown } = useComposerKeyboard({
    slash,
    reference,
    handleSubmit,
    mentionPickerOpen,
    mentionPickerRef,
    setMentionDismissed,
    textareaRef,
    composerRootRef,
    showStop,
    cannotContribute,
  })

  const handleMentionSelect = useCallback(
    (candidate: MentionCandidate) => {
      const range = mentionQuery
      if (!range) return
      const display = candidate.isAgent
        ? tCollab('mentions.picker.agentName')
        : candidate.person.name
      const { text, caret } = insertMention(message, range, display)

      pendingCaretRef.current = caret
      handleValueChange(text, caret)
      setMentions((current) => [...current, { targetId: candidate.targetId, display }])
      setMentionQuery(null)
      setMentionDismissed(false)
    },
    [handleValueChange, message, mentionQuery, tCollab]
  )

  const attachments = useComposerAttachments({
    isAuthenticated,
    cannotContribute,
    isBusy,
    isResponseMode,
    awaitsApproval: coversField,
    questions,
    upload,
    setComposerNote,
  })

  const composerHint = renderComposerHint({
    canCollaborate,
    isViewerInSharedThread,
    cannotChatInProject,
    otherPersonsTurnName,
    taggedHumans,
    agentTagged,
    threadAwaitsHuman: threadAwaitsHuman && !isResponseMode,
    activeMentionCount: activeMentions.length,
    tCollab,
    tChat,
  })

  return {
    canCollaborate,
    canMention,
    chatHasProject,
    t,
    tChat,
    locale,
    message,
    composerNote,
    setComposerNote,
    rememberDictationCaret,
    mentionQuery,
    setMentionDismissed,
    mentionAria,
    setMentionAria,
    mentionPickerRef,
    composerRef,
    ...subject,
    previewFile,
    setPreviewFile,
    manageFilesOpen,
    setManageFilesOpen,
    textareaRef,
    composerRootRef,
    fileUploadConfig,
    isBusy,
    currentConversationId,
    composerSubject,
    setComposerSubject,
    composerExcerpt,
    clearComposerExcerpt,
    fileDockVisible,
    otherProjects,
    sessionFiles,
    deleteFile,
    retryFile,
    isUploading,
    uploadError,
    clearError,
    pendingCount,
    heldForUpload,
    screeningHold,
    isLoading,
    noteSendIntent,
    knowledgeLayerAvailable,
    projectId,
    isResponseMode,
    ...questionSteps,
    approvalPanel,
    coversField,
    showStop,
    sendGlyph,
    glyphEnter,
    glyphExit,
    holdEnter,
    holdExit,
    isDisabledByAuth,
    cannotContribute,
    disabled,
    draftLocked,
    typingAhead,
    steering,
    typeAheadHintId,
    fieldLocked: draftLocked && !signingIn,
    getPlaceholder,
    restingPlaceholder: showStop || !canChatInProject || !isAuthenticated ? getPlaceholder() : tChat('composer.placeholderResting'),
    mentionData,
    mentionsLoading,
    handleValueChange,
    handleMentionSomeone,
    syncMentionQueryFromElement,
    slash,
    reference,
    handleTranscript,
    readDictationContext,
    dictationChannel,
    isDictating,
    dictationShortcut,
    reportDictationError,
    explainDictation,
    threadAwaitsHuman,
    activeMentions,
    mentionPickerOpen,
    sendScreenedMasked,
    editScreened,
    sendHeldNow,
    handleKeyDown,
    handleSendControlClick,
    handleSendControlKeyDown,
    handleMentionSelect,
    ...attachments,
    composerHint,
  }
}

export type InputAreaController = ReturnType<typeof useInputAreaController>
