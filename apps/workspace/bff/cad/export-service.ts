import 'server-only'
import { z } from 'zod'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ApiError, UnprocessableError } from '@/lib/api/errors'
import { contextForPage } from '@/lib/base-knowledge/context/service'
import { storeyFacts } from '@/lib/bim/compliance-run'
import { sourceOfRule } from '@/lib/bim/rule-report'
import { ruleBases } from '@/lib/bim/rule-basis'
import { BIM_RULES, missingPropertyShoppingList, runBimRules } from '@/lib/bim/rules'
import { BIM_ELEMENT_LIMIT } from '@/lib/bim/service'
import type { CadCall } from '@/lib/db/schema/cad'
import { forgetBlobs, readBlob } from '@/lib/files/blobs'
import { buildingClassNumber } from '@/lib/project-profile/answer-bindings'
import { getProjectProfile } from '@/lib/project-profile/profile-service'
import { finishedCall, modelOf, personOf, place } from './ask'
import { findCall, saveWork, withdrawQueuedCall } from './call-repository'
import { saveCheck } from './change-repository'
import { requireCadProject } from './connection-service'
import { IFC_CONTENT_TYPE } from './connector-service'
import { callFailure, callGone, noAnswer } from './errors'
import { ifcFileName } from './file-name'
import { tellPerson } from './live'
import { documentOf, fileModelVersion } from './states/model-document'
import { linkToModel } from './states/model-link'
import { findModel } from './states/state-repository'
import { checkView } from './views'
import { cadCoverage, type CadCallPurpose, type CadCheckReport, type CadCoverage, type CadFileUse, type CadFinding, type CadWorkDone, type CadWorkView } from './wire'

const EXPORT_MS = 15 * 60_000
const EXPORT_WAIT_MS = 100_000
const FINDINGS_SHOWN = 200

type ExportPurpose = Extract<CadCallPurpose, { use: CadFileUse }>

const findings = (verdicts: readonly (CadFinding & { status?: unknown })[]): CadFinding[] =>
  verdicts.slice(0, FINDINGS_SHOWN).map(({ globalId, name, storeyName, reading }) => ({ globalId, name, storeyName, reading }))

async function reportOn(session: AuthorizedSession, projectId: string, ifc: Uint8Array, fileName: string): Promise<Omit<CadCheckReport, 'coverage'>> {
  const { extractIfcModel, IfcExtractionError } = await import('@/lib/bim/extract')
  const buffer = ifc.buffer.slice(ifc.byteOffset, ifc.byteOffset + ifc.byteLength) as ArrayBuffer
  const model = await extractIfcModel(buffer, fileName, { elementLimit: BIM_ELEMENT_LIMIT }).catch((error: unknown) => {
    if (error instanceof IfcExtractionError) throw new UnprocessableError(`The exported model could not be read: ${error.message}`, { reason: 'archicad', changed: 'none' })
    throw error
  })
  const [{ profile }, context] = await Promise.all([getProjectProfile(session, projectId), contextForPage(session.organizationId, projectId)])
  const buildingClass = buildingClassNumber(profile.facts.building_class?.value)
  const use = profile.facts.main_use?.value
  const mainUse = typeof use === 'string' && use.trim() !== '' ? use : null
  const results = runBimRules(model.elements, {
    buildingClass,
    mainUse,
    bases: ruleBases(BIM_RULES, context),
    lengthScale: model.units.length?.siScale ?? null,
    storeys: storeyFacts(model),
  })
  const applicable = results.filter((rule) => rule.applicable)
  return {
    buildingClass,
    mainUse,
    elementCount: model.elements.length,
    truncated: model.truncatedAt != null,
    rulesNotApplicable: results.length - applicable.length,
    rules: applicable.map((rule) => ({
      ruleId: rule.ruleId,
      source: sourceOfRule(rule),
      clause: rule.clause,
      title: rule.titleDe,
      threshold: rule.thresholdDe,
      hint: rule.hint ?? null,
      passed: rule.passed,
      failed: rule.failed,
      undecidable: rule.undecidable,
      failures: findings(rule.failures),
      unknowns: findings(rule.unknowns),
    })),
    missing: missingPropertyShoppingList(results).map(({ path, elements }) => ({ path, elements })),
  }
}

const coverageOf = (result: unknown): CadCoverage[] | null => z.object({ coverage: cadCoverage }).safeParse(result).data?.coverage ?? null

const notArrived = () => callFailure({ code: 'internal', message: 'The exported model did not arrive.', changed: 'none' })

async function consumeExport(session: AuthorizedSession, call: CadCall, purpose: ExportPurpose, request: Request): Promise<CadWorkDone> {
  if (call.error) throw callFailure(call.error)
  const { fileId, fileBytes } = call
  if (!fileId || !fileBytes) throw notArrived()
  const { projectId, projectKey, cadProjectName, modelRevision, fileName, folderId, modelId } = purpose
  const coverage = coverageOf(call.result)
  if (purpose.use === 'file') {
    const file = { name: fileName, type: IFC_CONTENT_TYPE, size: fileBytes, fileId }
    const model = await findModel({ organizationId: session.organizationId, projectId, modelId })
    if (!model) throw notArrived()
    const { documentId, filename } = await fileModelVersion(session, model, await documentOf(model), { file, folderId }, request)
    return { status: 'filed', document: { documentId, filename, complete: coverage && coverage.every(({ inModel, inFile }) => inFile === inModel), coverage } }
  }
  const ifc = await readBlob(session.organizationId, fileId)
  if (!ifc) throw notArrived()
  const owner = personOf(session)
  const report = { ...(await reportOn(session, projectId, ifc, fileName)), coverage }
  const check = await saveCheck(owner, { projectId, projectKey, cadProjectName, modelRevision, report })
  await tellPerson(owner, { kind: 'cad.check', projectId })
  return { status: 'checked', check: { ...checkView(check, []), changedSince: false } }
}

const permissionFor = (use: CadFileUse) => (use === 'file' ? 'project:documents:write' : 'project:view')

export async function exportModel(
  session: AuthorizedSession,
  projectId: string,
  use: CadFileUse,
  input: { projectKey?: string; folderId?: string | null },
  request: Request
): Promise<CadWorkView> {
  await requireCadProject(session, projectId, permissionFor(use))
  const owner = personOf(session)
  const model = await modelOf(owner, projectId, input.projectKey)
  const { instance } = model
  const fileName = ifcFileName(instance.projectName)
  const purpose: ExportPurpose = {
    use,
    projectId,
    projectKey: instance.projectKey,
    modelId: await linkToModel(owner, instance, projectId),
    cadProjectName: instance.projectName,
    modelRevision: instance.modelRevision,
    fileName,
    folderId: input.folderId ?? null,
  }
  const call = await place(owner, model, { kind: 'publish', input: { fileName, translator: null }, purpose, timeoutMs: EXPORT_MS })
  if (call === 'change_taken') throw noAnswer()
  const work = settle(session, call.id, purpose, request)
  work.catch(() => undefined)
  const done = await Promise.race([work, new Promise<null>((resolve) => setTimeout(resolve, EXPORT_WAIT_MS, null))])
  if (done === 'gone') throw callGone()
  if (done) return done
  if (await withdrawQueuedCall(owner, call.id)) throw noAnswer()
  return { status: 'running', callId: call.id }
}

/** Runs on after its request stopped waiting, as the person who asked, and leaves how it went on the call. */
async function settle(session: AuthorizedSession, callId: string, purpose: ExportPurpose, request: Request): Promise<CadWorkDone | 'gone' | null> {
  const owner = personOf(session)
  const call = await finishedCall(owner, callId, EXPORT_MS)
  if (!call || call === 'gone') return call
  const [result] = await Promise.allSettled([consumeExport(session, call, purpose, request)])
  const work = result.status === 'fulfilled' ? result.value : failedWork(result.reason)
  const left = call.fileId ? await forgetBlobs(session.organizationId, [call.fileId]) : []
  await saveWork(owner, callId, work, left.length === 0)
  await tellPerson(owner, { kind: 'cad.call', callId })
  if (result.status === 'rejected') throw result.reason
  return result.value
}

function failedWork(error: unknown): CadWorkDone {
  const known = error instanceof ApiError ? error : null
  if (!known) console.error('[cad] an exported model could not be used:', error)
  return {
    status: 'failed',
    reason: String((known?.details as { reason?: unknown } | undefined)?.reason ?? 'internal'),
    message: known?.message ?? 'The exported model could not be used.',
  }
}

export async function getWork(session: AuthorizedSession, projectId: string, callId: string): Promise<CadWorkView> {
  await requireCadProject(session, projectId, 'project:view')
  const call = await findCall(personOf(session), callId)
  if (!call?.purpose || call.purpose.use === 'change' || call.purpose.use === 'zones' || call.purpose.projectId !== projectId) throw callGone()
  return call.work ?? { status: 'running', callId }
}
