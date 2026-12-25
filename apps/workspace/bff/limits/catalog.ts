import * as rules from './rules.js'
import type { LimitRule } from './types'

export const SHARE_LIMIT: LimitRule = rules.SHARE_LIMIT
export const TYPING_LIMIT: LimitRule = rules.TYPING_LIMIT
export const ROOM_LIMIT: LimitRule = rules.ROOM_LIMIT
export const ROOM_CLAIM_LIMIT: LimitRule = rules.ROOM_CLAIM_LIMIT
export const MENTION_LIMIT: LimitRule = rules.MENTION_LIMIT
export const CHAT_TURN_LIMIT: LimitRule = rules.CHAT_TURN_LIMIT
export const DEFAULT_MUTATION_LIMIT: LimitRule = rules.DEFAULT_MUTATION_LIMIT
export const BIM_QUERY_LIMIT: LimitRule = rules.BIM_QUERY_LIMIT
export const BIM_EXPORT_LIMIT: LimitRule = rules.BIM_EXPORT_LIMIT
export const RIS_DOCUMENT_LIMIT: LimitRule = rules.RIS_DOCUMENT_LIMIT
export const DOCUMENT_UPLOAD_LIMIT: LimitRule = rules.DOCUMENT_UPLOAD_LIMIT
export const FEEDBACK_REPORT_LIMIT: LimitRule = rules.FEEDBACK_REPORT_LIMIT
export const FEEDBACK_REPLY_LIMIT: LimitRule = rules.FEEDBACK_REPLY_LIMIT
export const FEEDBACK_IMAGE_LIMIT: LimitRule = rules.FEEDBACK_IMAGE_LIMIT
export const FEEDBACK_IMAGE_READ_LIMIT: LimitRule = rules.FEEDBACK_IMAGE_READ_LIMIT
export const ANNOTATION_PHOTO_LIMIT: LimitRule = rules.ANNOTATION_PHOTO_LIMIT
export const POSTHOG_SUPPORT_POKE_LIMIT: LimitRule = rules.POSTHOG_SUPPORT_POKE_LIMIT
export const POSTHOG_SUPPORT_POKE_TICKET_LIMIT: LimitRule = rules.POSTHOG_SUPPORT_POKE_TICKET_LIMIT
export const DICTATION_LIMIT: LimitRule = rules.DICTATION_LIMIT
export const GUEST_LINK_CLIENT_LIMIT: LimitRule = rules.GUEST_LINK_CLIENT_LIMIT
export const GUEST_LINK_LIMIT: LimitRule = rules.GUEST_LINK_LIMIT
export const GUEST_REQUEST_LIMIT: LimitRule = rules.GUEST_REQUEST_LIMIT
export const MCP_REQUEST_LIMIT: LimitRule = rules.MCP_REQUEST_LIMIT
export const AGENT_MCP_REQUEST_LIMIT: LimitRule = rules.AGENT_MCP_REQUEST_LIMIT
export const INBOUND_MAIL_ADDRESS_LIMIT: LimitRule = rules.INBOUND_MAIL_ADDRESS_LIMIT
export const INBOUND_MAIL_ORGANIZATION_LIMIT: LimitRule = rules.INBOUND_MAIL_ORGANIZATION_LIMIT
export const INBOUND_MAIL_SIGNING_KEY_LIMIT: LimitRule = rules.INBOUND_MAIL_SIGNING_KEY_LIMIT
export const INBOUND_MAIL_UNKNOWN_ADDRESS_LIMIT: LimitRule = rules.INBOUND_MAIL_UNKNOWN_ADDRESS_LIMIT
export const MAIL_ORIGINAL_DOWNLOAD_LIMIT: LimitRule = rules.MAIL_ORIGINAL_DOWNLOAD_LIMIT

export const MAX_MENTIONS_PER_MESSAGE = 10

export const MAX_MESSAGES_PER_REQUEST = 25
