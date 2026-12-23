import { z } from 'zod'
import { elementsChosen, ifcGlobalId, openModelNamed } from './wire'

export const MOST_SHOWN = 2_000
const groupColor = z.string().regex(/^#[0-9a-f]{6}$/i).default('#d92d20')

export const cadShowInputSchema = z.strictObject({
  mode: z.enum(['highlight', 'select', 'clear']).default('highlight'),
  groups: z
    .array(
      z.strictObject({
        color: groupColor,
        guids: z.array(z.guid()).max(MOST_SHOWN).default([]),
        ifcGlobalIds: z.array(ifcGlobalId).max(MOST_SHOWN).default([]),
      })
    )
    .max(8)
    .default([])
    .describe('Elements by colour. `highlight` paints them and dims the rest, `select` selects them all, `clear` needs none.'),
  zoom: z.boolean().default(true),
  window: z
    .enum(['current', 'plan', '3d'])
    .optional()
    .describe('Where to show them: `current` (default) the window the person looks at, `plan` the floor plan of their story, `3d` the 3D window.'),
})
export type CadShowInput = z.infer<typeof cadShowInputSchema>

/** What reaches the connector: only the person's own press may move their view to the elements; anything else paints where they look. */
export const cadShowCallSchema = cadShowInputSchema.extend({ bringsIntoView: z.boolean().default(false) })
export type CadShowCall = z.infer<typeof cadShowCallSchema>

const shownGroupSchema = z
  .strictObject({
    color: groupColor,
    ...elementsChosen,
    guids: z.array(z.guid()).max(MOST_SHOWN).optional().describe('Archicad element GUIDs.'),
    ifcGlobalIds: z.array(ifcGlobalId).max(MOST_SHOWN).optional().describe('IFC GlobalIds, as bim-model-query and a check name elements.'),
  })
  .refine(({ color: _color, ...chosen }) => Object.values(chosen).some((one) => one !== undefined), 'Say which elements: `types`, `stories`, `where`, `guids`, `ifcGlobalIds` or `selected`.')
export type CadShownGroup = z.output<typeof shownGroupSchema>

export const cadShowRequestSchema = cadShowInputSchema.extend({
  ...openModelNamed,
  groups: z
    .array(shownGroupSchema)
    .max(8)
    .default([])
    .describe('Elements by colour, each group by what its elements have in common: all doors is `types: ["Door"]`. `clear` needs none.'),
  again: z.guid().optional().describe('An earlier answer: shows what it showed; `groups` then stay empty.'),
})
export type CadShowRequest = z.output<typeof cadShowRequestSchema>

/** An agent's call names no window and no zoom: what it shows is painted where the person looks, and the view stays theirs. */
export const cadShowByAgentSchema = cadShowRequestSchema.omit({ zoom: true, window: true })
