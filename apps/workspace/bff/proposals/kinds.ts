import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import type { ProjectPermission } from '@/lib/authz/projects'
import { validateProfilePatchVocabulary } from '@/lib/project-profile/intake-vocabulary'
import { folderPathKey } from '@/lib/projects/folders'
import { MEMORY_WRITE_PERMISSIONS } from '@/lib/projects/service'
import { applyMemory, applyProjectProfile, noteLabel, type ApplyContext } from './appliers'
import type { OwnShelfRecord } from './applier-origin'
import { applyOperation, requireProposableOperation } from './operation-applier'
import { applyFileOperations, operationLabel, REQUIRED_FIELDS } from './executors'
import { applyOfficeShelfNorm } from '@/lib/office-shelf/project-norms/move'
import {
  fileOperationPayloadSchema,
  memoryPayloadSchema,
  officeShelfNormPayloadSchema,
  operationPayloadSchema,
  projectProfilePayloadSchema,
  type FileOperationPayload,
  type MemoryPayload,
  type OfficeShelfNormPayload,
  type OperationPayload,
  type ProjectProfilePayload,
  type ProposalScope,
  type ProposalNoticeVariant,
  type ProposedChangeKind,
  type ProposedChangeResult,
} from './types'

export type KindPayload =
  | { kind: 'file_operation'; payload: FileOperationPayload }
  | { kind: 'memory'; payload: MemoryPayload }
  | { kind: 'project_profile'; payload: ProjectProfilePayload }
  | { kind: 'operation'; payload: OperationPayload }
  | { kind: 'office_shelf_norm'; payload: OfficeShelfNormPayload }

export function parseKindPayload(kind: ProposedChangeKind, payload: unknown): KindPayload {
  switch (kind) {
    case 'file_operation':
      return { kind, payload: fileOperationPayloadSchema.parse(payload) }
    case 'memory':
      return { kind, payload: memoryPayloadSchema.parse(payload) }
    case 'project_profile':
      return { kind, payload: projectProfilePayloadSchema.parse(payload) }
    case 'operation':
      return { kind, payload: operationPayloadSchema.parse(payload) }
    case 'office_shelf_norm':
      return { kind, payload: officeShelfNormPayloadSchema.parse(payload) }
  }
}

export const DECIDE_PERMISSIONS: Record<ProposedChangeKind, readonly ProjectPermission[]> = {
  file_operation: DOCUMENT_WRITE_PERMISSIONS,
  memory: MEMORY_WRITE_PERMISSIONS,
  project_profile: MEMORY_WRITE_PERMISSIONS,
  operation: ['project:view'],
  office_shelf_norm: DOCUMENT_WRITE_PERMISSIONS,
}

export const ORGANIZATION_KINDS: ReadonlySet<ProposedChangeKind> = new Set(['operation'])

function requireItemFields(payload: FileOperationPayload): void {
  const required = REQUIRED_FIELDS[payload.operation]
  payload.operations.forEach((item, index) => {
    const missing = required.filter((field) => {
      const value = item[field]
      return typeof value !== 'string' || value.trim().length === 0
    })
    if (missing.length > 0) {
      throw new UnprocessableError(`Item ${index + 1} of a ${payload.operation} lacks ${missing.join(', ')}`, {
        reason: 'proposal-item-incomplete',
        index,
        missing,
      })
    }
  })
}

function requireNewFolderTarget(payload: FileOperationPayload): void {
  const folder = payload.new_folder
  if (!folder) return
  const wanted = folderPathKey(folder.path)
  const fits =
    payload.operation === 'move' &&
    wanted.length > 0 &&
    payload.operations.every((item) => folderPathKey(item.target_folder) === wanted)
  if (!fits) {
    throw new UnprocessableError('A new folder is the target of every item of a move', {
      reason: 'proposal-new-folder-mismatch',
    })
  }
}

function requireOfficeShelfMove(typed: KindPayload): void {
  const fits =
    typed.kind === 'file_operation' &&
    typed.payload.operation === 'move' &&
    typed.payload.operations.every((item) => item.source === 'office')
  if (!fits) {
    throw new UnprocessableError('A proposal on the Bürobibliothek can only move its documents', {
      reason: 'proposal-office-shelf-move-only',
    })
  }
}

function requireProfileVocabulary(payload: ProjectProfilePayload): void {
  try {
    validateProfilePatchVocabulary(payload.patch)
  } catch (error) {
    throw new UnprocessableError(error instanceof Error ? error.message : 'Invalid project profile patch', {
      reason: 'proposal-profile-vocabulary',
    })
  }
}

export function requireProposable(typed: KindPayload, scope: ProposalScope = 'project'): void {
  if (typed.kind === 'operation') requireProposableOperation(typed.payload)
  if (scope === 'organization' && !ORGANIZATION_KINDS.has(typed.kind)) {
    throw new UnprocessableError('This conversation is not in a project. This kind of proposal is made in one.', {
      reason: 'proposal-needs-project',
    })
  }
  if (scope === 'office_shelf') requireOfficeShelfMove(typed)
  if (typed.kind === 'office_shelf_norm' && scope !== 'project') {
    throw new UnprocessableError('A norm is suggested for the office shelf from its project', {
      reason: 'proposal-needs-project',
    })
  }
  if (typed.kind === 'file_operation') {
    requireItemFields(typed.payload)
    requireNewFolderTarget(typed.payload)
  }
  if (typed.kind === 'project_profile') requireProfileVocabulary(typed.payload)
}

const SUMMARY_NAMES = 2

export function summaryOf(typed: KindPayload): string {
  switch (typed.kind) {
    case 'file_operation': {
      const { operation, operations } = typed.payload
      const names = operations.map((item) => operationLabel(operation, item)).filter(Boolean)
      const shown = names.slice(0, SUMMARY_NAMES).join(', ')
      const files = names.length > SUMMARY_NAMES ? `${shown} +${names.length - SUMMARY_NAMES}` : shown
      const target = typed.payload.basis ? operations[0]?.target_folder : null
      return target ? `${files} → ${target}` : files
    }
    case 'memory':
      return noteLabel(typed.payload.content)
    case 'project_profile':
      return typed.payload.title
    case 'operation':
      return typed.payload.summary
    case 'office_shelf_norm': {
      const names = typed.payload.documents.map((document) => document.designation ?? document.name)
      const shown = names.slice(0, SUMMARY_NAMES).join(', ')
      return names.length > SUMMARY_NAMES ? `${shown} +${names.length - SUMMARY_NAMES}` : shown
    }
  }
}

export type KindApplyContext = Omit<ApplyContext, 'projectId'> & { projectId: string | null } & OwnShelfRecord

function inProject(context: KindApplyContext): ApplyContext {
  if (!context.projectId) throw new Error('A memory note or a profile change is always made in a project')
  return { ...context, projectId: context.projectId }
}

export function noticeVariantOf(typed: KindPayload): ProposalNoticeVariant {
  return typed.kind === 'file_operation' ? typed.payload.operation : typed.kind
}

export function applyKind(typed: KindPayload, context: KindApplyContext): Promise<ProposedChangeResult[]> {
  switch (typed.kind) {
    case 'file_operation':
      return applyFileOperations(typed.payload, context)
    case 'memory':
      return applyMemory(typed.payload, inProject(context))
    case 'project_profile':
      return applyProjectProfile(typed.payload, inProject(context))
    case 'operation':
      return applyOperation(typed.payload, context)
    case 'office_shelf_norm':
      return applyOfficeShelfNorm(typed.payload, inProject(context))
  }
}
