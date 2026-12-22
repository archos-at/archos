import type { FC } from 'react'
import type { AnswerCard } from '@/shared/cards/schemas'
import type { DrawnCardType } from '@/shared/cards/drawn-cards'
import { CalculationCard } from './CalculationCard'
import { FormulaCard } from './FormulaCard'
import { BuildingSectionCard } from '../schematics/BuildingSectionCard'
import { StairDiagramCard } from '../schematics/StairDiagramCard'
import { DimensionDiagramCard } from '../schematics/DimensionDiagramCard'
import { SetbackPlanCard } from '../schematics/SetbackPlanCard'
import { EgressDiagramCard } from '../schematics/EgressDiagramCard'
import { DaylightIncidenceCard } from '../schematics/DaylightIncidenceCard'
import { GuardrailCheckCard } from '../schematics/GuardrailCheckCard'
import { FireAccessPlanCard } from '../schematics/FireAccessPlanCard'

export const DrawnCard: FC<{ card: Extract<AnswerCard, { type: DrawnCardType }> }> = ({ card }) => {
  switch (card.type) {
    case 'formula':
      return <FormulaCard title={card.title} formula={card.formula} note={card.note} site_binding={card.site_binding} />
    case 'calculation':
      return (
        <CalculationCard
          title={card.title}
          steps={card.steps ?? []}
          limit={card.limit}
          reference={card.reference}
          note={card.note}
        />
      )
    case 'building_section':
      return (
        <BuildingSectionCard
          title={card.title}
          storeys={card.storeys ?? []}
          markers={card.markers}
          reference={card.reference}
          note={card.note}
        />
      )
    case 'stair_diagram':
      return (
        <StairDiagramCard
          title={card.title}
          riser_count={card.riser_count}
          riser_height={card.riser_height}
          tread_depth={card.tread_depth}
          width={card.width}
          comfort_note={card.comfort_note}
          reference={card.reference}
        />
      )
    case 'dimension_diagram':
      return (
        <DimensionDiagramCard
          title={card.title}
          shape={card.shape}
          dimensions={card.dimensions ?? []}
          reference={card.reference}
          note={card.note}
        />
      )
    case 'setback_plan':
      return (
        <SetbackPlanCard
          title={card.title}
          parcel_width_m={card.parcel_width_m}
          parcel_depth_m={card.parcel_depth_m}
          building_width_m={card.building_width_m}
          building_depth_m={card.building_depth_m}
          sides={card.sides ?? []}
          reference={card.reference}
          parcel_area_m2={card.parcel_area_m2}
          footprint_area_m2={card.footprint_area_m2}
          gross_floor_area_m2={card.gross_floor_area_m2}
          coverage={card.coverage}
          density={card.density}
        />
      )
    case 'egress_diagram':
      return (
        <EgressDiagramCard
          title={card.title}
          segments={card.segments ?? []}
          total_length={card.total_length}
          start_label={card.start_label}
          exit_label={card.exit_label}
          reference={card.reference}
        />
      )
    case 'daylight_incidence':
      return (
        <DaylightIncidenceCard
          title={card.title}
          room_floor_area_m2={card.room_floor_area_m2}
          glass_area={card.glass_area}
          window_sill_height_m={card.window_sill_height_m}
          window_head_height_m={card.window_head_height_m}
          obstruction={card.obstruction}
          reference={card.reference}
          note={card.note}
        />
      )
    case 'guardrail_check':
      return (
        <GuardrailCheckCard
          title={card.title}
          context={card.context}
          fall_height={card.fall_height}
          rail_height={card.rail_height}
          max_opening={card.max_opening}
          bottom_gap={card.bottom_gap}
          has_horizontal_elements_in_climb_zone={card.has_horizontal_elements_in_climb_zone}
          reference={card.reference}
          note={card.note}
        />
      )
    case 'fire_access_plan':
      return (
        <FireAccessPlanCard
          title={card.title}
          parcel_width_m={card.parcel_width_m}
          parcel_depth_m={card.parcel_depth_m}
          building_width_m={card.building_width_m}
          building_depth_m={card.building_depth_m}
          route_width={card.route_width}
          gate_clearance_height={card.gate_clearance_height}
          staging_area={card.staging_area}
          walk_distance_to_entrance={card.walk_distance_to_entrance}
          building_class={card.building_class}
          reference={card.reference}
          note={card.note}
        />
      )
  }
}
