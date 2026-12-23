import type { Translator } from '@/i18n'
import type { StoredAction } from '@/lib/conversations/message-provenance'
import { OPERATION_WORDING, type OperationWording } from '@/shared/operation-wording'

export const operationWording = (
  action: Pick<StoredAction, 'verb' | 'target'>
): OperationWording | null =>
  action.verb === 'workspace' && action.target ? (OPERATION_WORDING[action.target.trim()] ?? null) : null

export const isConnectorStep = (action: Pick<StoredAction, 'verb' | 'target'>): boolean =>
  operationWording(action)?.step === 'connectors'

const NAMES_ITS_CONNECTOR: ReadonlySet<string> = new Set(['connectorCall', 'connectorToolFind'])

export const operationPhrase = (
  t: Translator,
  action: Pick<StoredAction, 'verb' | 'target' | 'title' | 'connectorTool'>,
  form: 'doing' | 'done' | 'name'
): string | null => {
  const wording = operationWording(action)
  if (!wording) return null
  const connector = NAMES_ITS_CONNECTOR.has(wording.phrase) ? action.title?.trim() : undefined
  const tool = action.connectorTool?.trim()
  if (connector && tool && wording.phrase === 'connectorCall') return t(`thinking.work.connectorTool.${form}`, { connector, tool })
  return connector
    ? t(`thinking.work.ofConnector.${wording.phrase}.${form}`, { connector })
    : t(`thinking.work.operation.${wording.phrase}.${form}`)
}

export const workspaceReadName = (t: Translator, operation: string, title?: string): string => {
  if (title) return title
  const wording = operationWording({ verb: 'workspace', target: operation })
  return wording
    ? t(`thinking.work.operation.${wording.phrase}.done`)
    : t('thinking.node.workspaceRead')
}

export const mayWrite = (action: StoredAction): boolean => action.verb === 'workspace' && operationWording(action)?.card !== null

export const isKnownChange = (action: StoredAction): boolean => {
  const card = operationWording(action)?.card
  return Boolean(card) && card !== 'revision_compare'
}

export const outcomeUnclear = (action: StoredAction): boolean => action.failure === 'unclear' && mayWrite(action)
