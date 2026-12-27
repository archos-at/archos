import type { ErrorCode } from '../types'
import { PRODUCT_NAME } from '@/lib/brand'

export interface ErrorMeta {
  status: 'error' | 'warning' | 'info'
  defaultMessage: string
  titleKey: string
  retryable?: boolean
  messageKey?: string
}

export const ERROR_REGISTRY: Record<ErrorCode, ErrorMeta> = {
  'connection.lost': {
    status: 'error',
    titleKey: 'errorRegistry.connectionLost.title',
    defaultMessage: 'Lost connection to the server. Please check your network.',
    messageKey: 'errorRegistry.connectionLost.message',
  },
  'connection.failed': {
    status: 'error',
    titleKey: 'errorRegistry.connectionFailed.title',
    defaultMessage: 'Unable to connect to the server. Please check your network connection.',
    messageKey: 'errorRegistry.connectionFailed.message',
  },
  'connection.server_incompatible': {
    status: 'error',
    titleKey: 'errorRegistry.serverIncompatible.title',
    defaultMessage:
      'The server runs a different version than this page, which happens briefly during an update. Try again in a few minutes; if it persists, tell support.',
    messageKey: 'errorRegistry.serverIncompatible.message',
  },
  'connection.timeout': {
    status: 'warning',
    titleKey: 'errorRegistry.connectionTimeout.title',
    defaultMessage: 'The request took too long to complete.',
    messageKey: 'errorRegistry.connectionTimeout.message',
  },

  'connection.client_outdated': {
    status: 'warning',
    titleKey: 'errorRegistry.clientOutdated.title',
    defaultMessage: PRODUCT_NAME + ' was updated. Reload the page to continue.',
    messageKey: 'errorRegistry.clientOutdated.message',
  },
  'auth.session_expired': {
    status: 'error',
    titleKey: 'errorRegistry.sessionExpired.title',
    defaultMessage: 'Your session has expired. Please sign in again.',
    messageKey: 'errorRegistry.sessionExpired.message',
  },
  'auth.unauthorized': {
    status: 'error',
    titleKey: 'errorRegistry.unauthorized.title',
    defaultMessage: 'You do not have permission to perform this action.',
    messageKey: 'errorRegistry.unauthorized.message',
  },
  'auth.access_lost': {
    status: 'error',
    titleKey: 'errorRegistry.accessLost.title',
    defaultMessage: 'Your question was not answered: you no longer have access to this chat, or it was deleted.',
    messageKey: 'errorRegistry.accessLost.message',
    retryable: false,
  },

  'agent.response_failed': {
    status: 'error',
    titleKey: 'errorRegistry.responseFailed.title',
    defaultMessage: PRODUCT_NAME + ' hit an error while writing the answer. Send the question again.',
    messageKey: 'errorRegistry.responseFailed.message',
  },
  'agent.response_interrupted': {
    status: 'warning',
    titleKey: 'errorRegistry.responseInterrupted.title',
    defaultMessage: PRODUCT_NAME + ' did not finish this answer, and the server has none. Please send the question again.',
    messageKey: 'errorRegistry.responseInterrupted.message',
  },
  'agent.answer_timed_out': {
    status: 'warning',
    titleKey: 'errorRegistry.answerTimedOut.title',
    defaultMessage: 'The answer took too long and was stopped. Please ask again, perhaps more narrowly.',
    messageKey: 'errorRegistry.answerTimedOut.message',
  },
  'agent.provider_busy': {
    status: 'warning',
    titleKey: 'errorRegistry.providerBusy.title',
    defaultMessage: 'The AI provider is at capacity for the moment, so there is no answer. Please ask again in a minute.',
    messageKey: 'errorRegistry.providerBusy.message',
  },
  'agent.office_key_limit': {
    status: 'error',
    titleKey: 'errorRegistry.officeKeyLimit.title',
    defaultMessage:
      'Your office has reached its limit for AI requests, so there is no answer. An administrator can change it under Organization → Usage & budgets. If the office uses its own OpenRouter key, the limit set there applies.',
    messageKey: 'errorRegistry.officeKeyLimit.message',
    retryable: false,
  },
  'agent.office_key_unavailable': {
    status: 'warning',
    titleKey: 'errorRegistry.officeKeyUnavailable.title',
    defaultMessage:
      "Your office's AI access is not available at the moment, so there is no answer. Please try again in a few minutes. If the office uses its own key, an administrator can check it under Organization → Artificial intelligence.",
    messageKey: 'errorRegistry.officeKeyUnavailable.message',
  },
  'agent.no_response': {
    status: 'warning',
    titleKey: 'errorRegistry.noResponse.title',
    defaultMessage: PRODUCT_NAME + ' did not respond to your question, not even to a second attempt. Send it again.',
    messageKey: 'errorRegistry.noResponse.message',
  },
  'agent.workflow_error': {
    status: 'error',
    titleKey: 'errorRegistry.workflowError.title',
    defaultMessage: PRODUCT_NAME + ' hit an unexpected error while working on your question. Please try again.',
    messageKey: 'errorRegistry.workflowError.message',
  },
  'agent.zdr_refused': {
    status: 'error',
    titleKey: 'errorRegistry.zdrRefused.title',
    defaultMessage:
      "Your organization's zero-data-retention setting only allows models with a zero-data-retention endpoint, and the model for this task has none. An organization admin must choose one under Organization → Artificial intelligence.",
    messageKey: 'errorRegistry.zdrRefused.message',
    retryable: false,
  },

  'research.queue_full': {
    status: 'warning',
    titleKey: 'errorRegistry.researchQueueFull.title',
    defaultMessage:
      'The research queue is currently full. Please resend your request in a moment.',
    messageKey: 'errorRegistry.researchQueueFull.message',
  },

  'budget.exhausted': {
    status: 'error',
    titleKey: 'budgetExhausted.title',
    defaultMessage:
      'Your LLM budget is exhausted. You can review your usage under Organization → Usage & budgets.',
  },

  'system.unknown': {
    status: 'error',
    titleKey: 'errorRegistry.unknown.title',
    defaultMessage: 'An unexpected error occurred. Please try again.',
    messageKey: 'errorRegistry.unknown.message',
  },
}

export const errorConcernsTheThread = (code: ErrorCode): boolean =>
  !code.startsWith('connection.') && !code.startsWith('auth.')

export const getErrorMeta = (code: ErrorCode): ErrorMeta => {
  return ERROR_REGISTRY[code] || ERROR_REGISTRY['system.unknown']
}
