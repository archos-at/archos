import { z } from 'zod'
import { bcfExportQuerySchema } from '@/lib/annotations/bcf-export'
import { viewpointQuerySchema, viewpointSnapshotQuerySchema } from '@/lib/annotations/viewpoint-wire'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import type { AgentOperation } from '../operation'
import { uploadBodySchemaWith } from '../upload-wire'

const modelParams = z.object({
  id: z.string().describe('The document id of a building model (.ifc), from a project document listing or bim-model-get `view: list`.'),
})

const markParams = modelParams.extend({
  annotationId: z.string().describe('The id of a mark on the model, from issue-get `view: list` (anchor `view`).'),
})

export const modelMarkOperations = [
  {
    name: 'annotation-viewpoint-get',
    domain: 'bim',
    summary: 'Read the view a mark on a building model was set in',
    description:
      'Camera, section planes, selected and hidden elements (GlobalIds) and pin of a model mark, in IFC world metres, Z up.',
    method: 'GET',
    path: '/api/documents/[id]/annotations/[annotationId]/viewpoint',
    params: markParams,
    query: viewpointQuerySchema,
    readOnly: true,
    feature: FEATURE_FLAGS.ifcModels,
    flatNames: { 'query.id': 'viewpointId' },
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/viewpoint/route'),
  },
  {
    name: 'annotation-viewpoint-snapshot-get',
    domain: 'bim',
    summary: 'See the picture of a mark’s view on a building model',
    description: 'The JPEG or PNG of the view; 404 when it has none.',
    method: 'GET',
    path: '/api/documents/[id]/annotations/[annotationId]/viewpoint/snapshot',
    params: markParams,
    query: viewpointSnapshotQuerySchema,
    readOnly: true,
    binaryResponse: ['image/jpeg', 'image/png'],
    feature: FEATURE_FLAGS.ifcModels,
    flatNames: { 'query.id': 'viewpointId' },
    load: () => import('@/app/api/documents/[id]/annotations/[annotationId]/viewpoint/snapshot/route'),
  },
  {
    name: 'model-marks-bcf-export',
    domain: 'bim',
    summary: 'Download the marks on a building model as BCF',
    description:
      'A .bcfzip for Revit, ArchiCAD or Solibri: a topic per mark, replies as comments, views with pictures. Proposed marks stay out.',
    method: 'GET',
    path: '/api/documents/[id]/annotations/bcf',
    params: modelParams,
    query: bcfExportQuerySchema,
    readOnly: true,
    binaryResponse: ['application/octet-stream'],
    feature: FEATURE_FLAGS.ifcModels,
    load: () => import('@/app/api/documents/[id]/annotations/bcf/route'),
  },
  {
    name: 'model-marks-bcf-import',
    domain: 'bim',
    summary: 'Bring the topics of a BCF file onto a building model',
    description:
      'BCF 2.0 to 3.0: each topic with a view becomes a mark, comments become replies. A topic already here gains only what it lacks; ' +
      'answers per topic what happened. Send the file, or a BCF document of the project as fields.sourceDocumentId.',
    method: 'POST',
    path: '/api/documents/[id]/annotations/bcf',
    params: modelParams,
    body: uploadBodySchemaWith(
      {
        sourceDocumentId: z.string().min(1).max(100).optional().describe('A .bcfzip document id (document-list), instead of a file.'),
      },
      { file: 'optional' }
    ),
    bodyEncoding: 'multipart',
    idempotent: false,
    feature: FEATURE_FLAGS.ifcModels,
    load: () => import('@/app/api/documents/[id]/annotations/bcf/route'),
  },
] as const satisfies readonly AgentOperation[]
