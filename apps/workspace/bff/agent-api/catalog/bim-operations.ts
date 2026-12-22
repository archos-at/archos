import { mergeOperations } from '../variants'
import { bimOperations } from './bim'
import { MERGED_ROUTES } from './merged-routes'
import { routeNamed } from './route-named'

type BimRouteName = (typeof bimOperations)[number]['name']

const route = <const N extends BimRouteName>(name: N) => routeNamed(bimOperations, name)

const BIM_MODEL_GET = MERGED_ROUTES['bim-model-get']

export const bimModelGet = mergeOperations({
  name: 'bim-model-get',
  domain: 'bim',
  summary: 'List a project’s BIM (IFC) models, read one model’s summary, or get a link to its IFC file',
  description:
    'The IFC building models a project can use. `view`: `list` a project’s models (`id`, a ' +
    'project id), newest first, each with id, name, revision, `shelf` (`project` its own upload or `office` the office ' +
    'shelf’s, never the project’s building) and a short summary (storeys, totals), paged by `limit` and `cursor`, ' +
    'with `detail: "full"` for every model’s whole summary; `one` (the default) one model’s header and summary (`modelId` ' +
    'from the list): spatial tree, storeys, element type counts and totals; `source` a presigned link to the raw ' +
    '.ifc, valid ten minutes and for this person only: a credential, never stored or shared. Ask exact questions ' +
    '(counts, areas, filters, rule checks) with bim-model-query. `list` and `source` need the ifc-models feature.',
  valueText: { shape: '`shape` is a model’s triangles part by part, for a program that draws the building.' },
  discriminator: 'view',
  defaultValue: 'one',
  variants: {
    list: route(BIM_MODEL_GET.list),
    one: route(BIM_MODEL_GET.one),
    source: route(BIM_MODEL_GET.source),
    shape: route(BIM_MODEL_GET.shape),
  },
})

export const bimMergedOperations = [bimModelGet] as const
