import { useDocumentsStore } from '@/features/documents/store'
import { useLayoutStore } from '@/features/layout/store'
import { canvasBeside } from '@/shared/canvas-beside'
import { useChatStore } from '../store'
import type { ComposerSubject, Conversation } from '../types'
import { openCanvasFocus, type CanvasFocus } from './canvas-bridge'

export const isOpenChat = (conversationId: string): boolean =>
  useChatStore.getState().currentConversation?.id === conversationId

export const chatInStore = (conversationId: string): Conversation | undefined =>
  useChatStore.getState().conversations.find((conversation) => conversation.id === conversationId)

export interface AskContext {
  canvas: CanvasFocus | undefined
  subject: ComposerSubject | null
  beside: ReturnType<typeof canvasBeside>
  sourcePreset: ReturnType<typeof useLayoutStore.getState>['activeSourcePreset']
}

const ownSubjectOf = (conversation: Conversation | undefined): ComposerSubject | null =>
  conversation?.subjectResourceId ? { resourceType: 'document', resourceId: conversation.subjectResourceId } : null

export function askContextOf(conversationId: string, asked?: CanvasFocus): AskContext {
  if (!isOpenChat(conversationId)) {
    return { canvas: asked, subject: ownSubjectOf(chatInStore(conversationId)), beside: null, sourcePreset: null }
  }
  const canvas = asked ?? openCanvasFocus() ?? undefined
  const subject = useChatStore.getState().composerSubject
  return {
    canvas,
    subject,
    beside: canvas || subject ? null : canvasBeside(),
    sourcePreset: useLayoutStore.getState().activeSourcePreset ?? null,
  }
}

const enabledSourcesOf = (conversationId: string | undefined): string[] => {
  const { enabledDataSourceIds, availableDataSources } = useLayoutStore.getState()
  if (!conversationId || isOpenChat(conversationId)) return enabledDataSourceIds
  const available = availableDataSources?.map((source) => source.id) ?? []
  const chosen = chatInStore(conversationId)?.enabledDataSourceIds
  return chosen ? chosen.filter((id) => available.includes(id)) : available
}

export function sendMetadataOf(conversationId: string | undefined) {
  const { knowledgeLayerAvailable, availableDataSources } = useLayoutStore.getState()
  const enabled = enabledSourcesOf(conversationId)
  const messageFiles = useDocumentsStore
    .getState()
    .trackedFiles.filter(
      (file) =>
        conversationId !== undefined &&
        file.collectionName === conversationId &&
        (file.status === 'ingesting' || file.status === 'success')
    )
    .map((file) => ({ id: file.id, fileName: file.fileName }))
  const dataSourcesForMessage = knowledgeLayerAvailable ? Array.from(new Set([...enabled, 'knowledge_layer'])) : enabled
  const unknownSelection = availableDataSources === null && dataSourcesForMessage.length === 0
  return { dataSourcesForMessage, dataSourcesOnWire: unknownSelection ? null : dataSourcesForMessage, messageFiles }
}
