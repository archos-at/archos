import { validateAnswerCards, type AnswerCard } from '@/shared/cards/schemas'
import { STORED_DRAWING_TYPES } from '@/shared/cards/stored-drawing'

type DrawingType = (typeof STORED_DRAWING_TYPES)[number]

const OIB2 = { document: 'OIB-Richtlinie 2', section: 'Pkt. 3.1', edition: 'Ausgabe Mai 2023' }
const OIB3 = { document: 'OIB-Richtlinie 3', section: 'Pkt. 9.1.1', edition: 'Ausgabe Mai 2023' }
const OIB4 = { document: 'OIB-Richtlinie 4', section: 'Pkt. 2.2', edition: 'Ausgabe Mai 2023' }

/** One of each drawing as an answer stored it. */
export const STORED_DRAWINGS: Record<DrawingType, { type: DrawingType; title: string; [field: string]: unknown }> = {
  building_section: {
    type: 'building_section',
    title: 'Gebäudeschnitt – Höhenprüfung GK 4',
    storeys: [
      { label: 'KG', height_m: 2.5, below_grade: true },
      { label: 'EG', height_m: 3.2 },
      { label: '1.OG', height_m: 3.0 },
      { label: '2.OG', height_m: 3.0 },
      { label: '3.OG', height_m: 3.0 },
    ],
    markers: [
      { label: 'Fluchtniveau', height_m: 9.2, kind: 'escape_level' },
      { label: 'GK4-Grenze', height_m: 11, kind: 'threshold' },
    ],
    reference: OIB2,
  },
  stair_diagram: {
    type: 'stair_diagram',
    title: 'Treppenlauf – Steigungsverhältnis',
    riser_count: 17,
    riser_height: {
      label: 'Steigung',
      value: 17.6,
      required: 18,
      unit: 'cm',
      comparator: '<=',
      status: 'pass',
      provenance: 'computed',
      tolerance: 0.5,
    },
    tread_depth: {
      label: 'Auftritt',
      value: 28,
      required: 28,
      unit: 'cm',
      comparator: '>=',
      status: 'warning',
      provenance: 'computed',
      tolerance: 0.5,
    },
    width: { label: 'Nutzbare Laufbreite', value: 110, required: 120, unit: 'cm', comparator: '>=', status: 'fail' },
    comfort_note: 'Schrittmaß 2×17,6 + 28 = 63,2 cm — innerhalb der Komfortregel (59–65 cm).',
    reference: OIB4,
  },
  dimension_diagram: {
    type: 'dimension_diagram',
    title: 'Rampe – Neigung & Breite',
    shape: 'ramp',
    dimensions: [
      { label: 'Neigung', value: 7.2, required: 6, unit: '%', comparator: '<=', status: 'fail', provenance: 'computed', tolerance: 0.1 },
      { label: 'nutzbare Breite', value: 120, required: 120, unit: 'cm', comparator: '>=', status: 'pass', provenance: 'declared' },
      {
        label: 'Handlauf beidseitig',
        value: null,
        unit: 'cm',
        status: 'needs_input',
        missing: 'Dieser Export enthält kein IfcRailing — Handläufe im CAD als IfcRailing modellieren.',
      },
    ],
    reference: { document: 'ÖNORM B 1600', section: 'Pkt. 5.2' },
  },
  setback_plan: {
    type: 'setback_plan',
    title: 'Abstandsflächen – Lageplan',
    parcel_width_m: 22,
    parcel_depth_m: 30,
    building_width_m: 12,
    building_depth_m: 14,
    sides: [
      { side: 'left', required_m: 3, actual_m: 2.4, status: 'fail' },
      { side: 'right', required_m: 3, actual_m: 4.2, status: 'pass' },
      { side: 'front', required_m: 5, actual_m: 6.0, status: 'pass' },
      { side: 'back', required_m: 3, actual_m: null, status: 'needs_input' },
    ],
    reference: { document: 'NÖ Bauordnung 2014', section: '§ 54' },
  },
  egress_diagram: {
    type: 'egress_diagram',
    title: 'Fluchtweg – Gehweglänge',
    segments: [
      { label: 'Raum → Gang', length_m: 12, turn: 'right' },
      { label: 'Gang', length_m: 18, turn: 'left' },
      { label: 'Gang → Treppenhaus', length_m: 8, turn: 'straight' },
    ],
    total_length: {
      label: 'Gehweglänge gesamt',
      value: 38,
      required: 40,
      unit: 'm',
      comparator: '<=',
      status: 'pass',
    },
    reference: OIB2,
  },
  daylight_incidence: {
    type: 'daylight_incidence',
    title: 'Belichtung – freier Lichteinfall',
    room_floor_area_m2: 22,
    glass_area: {
      label: 'Lichteintrittsfläche',
      value: 2.8,
      required: 2.64,
      unit: 'm²',
      comparator: '>=',
      status: 'pass',
    },
    window_sill_height_m: 1.0,
    window_head_height_m: 2.4,
    obstruction: { distance_m: 6, height_m: 7.5, label: 'Gegenüberliegendes Gebäude' },
    reference: OIB3,
  },
  guardrail_check: {
    type: 'guardrail_check',
    title: 'Absturzsicherung Dachterrasse',
    context: 'roof_terrace',
    fall_height: { label: 'Absturzhöhe', value: 13.5, required: 12, unit: 'm', comparator: '<=', status: 'warning' },
    rail_height: { label: 'Geländerhöhe', value: 100, required: 110, unit: 'cm', comparator: '>=', status: 'fail' },
    max_opening: { label: 'max. Öffnungsweite', value: 11, required: 12, unit: 'cm', comparator: '<=', status: 'pass' },
    bottom_gap: { label: 'Bodenspalt', value: 3, required: 12, unit: 'cm', comparator: '<=', status: 'pass' },
    has_horizontal_elements_in_climb_zone: false,
    reference: OIB4,
  },
  fire_access_plan: {
    type: 'fire_access_plan',
    title: 'Feuerwehrzufahrt & Aufstellfläche',
    parcel_width_m: 28,
    parcel_depth_m: 36,
    building_width_m: 16,
    building_depth_m: 14,
    route_width: { label: 'Zufahrt Breite', value: 3.5, required: 3, unit: 'm', comparator: '>=', status: 'pass' },
    gate_clearance_height: {
      label: 'Durchfahrt lichte Höhe',
      value: 4.0,
      required: 4.0,
      unit: 'm',
      comparator: '>=',
      status: 'pass',
    },
    staging_area: {
      width: { label: 'Breite', value: 5, required: 5, unit: 'm', comparator: '>=', status: 'pass' },
      length: { label: 'Länge', value: 11, required: 10, unit: 'm', comparator: '>=', status: 'pass' },
      distance_to_facade: {
        label: 'Abstand zur Fassade',
        value: 3,
        required: 10,
        unit: 'm',
        comparator: '<=',
        status: 'pass',
      },
    },
    walk_distance_to_entrance: {
      label: 'Weg zum Eingang',
      value: 34,
      required: 80,
      unit: 'm',
      comparator: '<=',
      status: 'pass',
    },
    building_class: 'GK 4',
    reference: { document: 'TRVB F 134', section: 'Pkt. 4' },
  },
}

/** The same as the chat reads them back. */
export const STORED_DRAWING_CARDS = validateAnswerCards(Object.values(STORED_DRAWINGS)) as AnswerCard[]
