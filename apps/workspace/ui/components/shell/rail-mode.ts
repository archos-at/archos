import { PERSONAL_CHAT_PATH } from './org-sections'

export { PERSONAL_CHAT_PATH, PERSONAL_SHELF_PATH, chatSideOf, railModeOf, type RailMode } from './org-sections'

export function personalChatHref(conversationId?: string): string {
  return conversationId ? `${PERSONAL_CHAT_PATH}?session=${encodeURIComponent(conversationId)}` : PERSONAL_CHAT_PATH
}

export const NEW_PERSONAL_CHAT_HREF = `${PERSONAL_CHAT_PATH}?new=1`
