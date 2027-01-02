import type { cadFields } from '@/i18n/dictionaries/en/cad-fields'

export type FieldWord = keyof typeof cadFields
export type Measure = 'length' | 'area' | 'volume' | 'angle'

const SAME_AS: Readonly<Record<string, FieldWord>> = {
  id: 'General_ElementID',
  layer: 'ModelView_LayerName',
  composite: 'Construction_CompositeName',
  categoryAttribute: 'Zone_ZoneCategoryName',
  Zone_ZoneCategoryCode: 'Zone_ZoneCategoryName',
  Category_StructuralFunction: 'structuralFunction',
  numberStr: 'Zone_ZoneNumber',
  runs: 'text',
  General_Height: 'height',
  General_Width: 'width',
  General_Area: 'area',
  General_NetVolume: 'volume',
  Wall_OutsideLength: 'length',
  WindowDoor_SillHeightFromAnchor: 'sillHeight',
  WindowDoor_HeadHeightFromAnchor: 'headHeight',
  begCoordinate: 'endpoint',
  endCoordinate: 'endpoint',
  begThickness: 'thickness',
  endThickness: 'thickness',
  floorIndex: 'story',
  zCoordinate: 'level',
  offsetFromTop: 'topOffset',
  moveVector: 'place',
  offset: 'place',
  flipped: 'mirrored',
  reflected: 'mirrored',
  isFlipped: 'mirrored',
  isMirrored: 'mirrored',
  refSide: 'mirrored',
  oSide: 'mirrored',
  arcAngle: 'bend',
  verticalCurveHeight: 'bend',
  edgeSideMaterials: 'sideMaterial',
  isSlanted: 'slant',
  geometryType: 'form',
  profileType: 'form',
  beamShape: 'form',
  roofClass: 'form',
  segments: 'form',
  veneer: 'form',
  connectionPriority: 'priority',
  useCompositePriority: 'priority',
  junctionSequence: 'priority',
  junctionOrder: 'priority',
  isManual: 'roomLimits',
  boundaryMethod: 'roomLimits',
  zoneRel: 'roomLimits',
  reducePercent: 'roomDeduction',
  'libPart.name': 'libraryPartName',
  lightIsOn: 'light',
  crossSectionReferenceId: 'crossSection',
  dimensionChain: 'chain',
  frameClasses: 'frames',
  nodes: 'course',
  labelText: 'text',
  textContent: 'text',
  customText: 'text',
  isHidden: 'hidden',
  isLocked: 'locked',
  totalHeight: 'stairHeight',
  stepNum: 'steps',
  compositeId: 'Construction_CompositeName',
  profileId: 'profile',
  subFloorThickness: 'floorThickness',
  centerOffset: 'place',
  nominalWidth: 'width',
  crossSectionWidth: 'width',
  crossSectionHeight: 'height',
  wallThickness: 'thickness',
  xSize: 'width',
  ySize: 'depth',
  panelName: 'name',
  contour: 'outline',
  contourPolygon: 'outline',
  customWalkingLine: 'course',
  lightColor: 'light',
  dispOnSections: 'shownInSections',
  projectInfoValue: 'value',
  horizontalSize: 'paperWidth',
  verticalSize: 'paperHeight',
  customLayoutNumber: 'layoutNumber',
  customLayoutNumbering: 'ownNumber',
  doNotIncludeInNumbering: 'notNumbered',
  displayMasterLayoutBelow: 'masterBelow',
  customNumber: 'layoutNumber',
  ownPrefix: 'prefix',
  customNumbering: 'ownNumber',
  penSetName: 'penSet',
  graphicOverrideCombination: 'graphicOverride',
  drawingScale: 'scale',
  'projectLocation.altitude': 'seaLevel',
  'surveyPoint.position.elevation': 'seaLevel',
  'surveyPoint.position.eastings': 'eastings',
  'surveyPoint.position.northings': 'northings',
  'surveyPoint.geoReferencingParameters.crsName': 'coordinateSystem',
  penColor: 'color',
  isAutomaticLabelingOn: 'automaticRoomLabels',
  selectedFavoriteName: 'favorite',
}

/** A field the CAD program names in its own way, by what its name is about; the first that fits. */
const ABOUT: readonly (readonly [RegExp, FieldWord])[] = [
  [/^(fillV|v)isibility\b|^show(Fill|Contour)\b|^linkToSettings\b|StoryVisibility$|^relativeTopStory$/, 'visibleStoreys'],
  [/^display|^viewDepth|ProjectionMode$|^polygonDisplay$/, 'display'],
  [/^stamp|StampAngle$/, 'stamp'],
  [/^(s|symbolS)tyle\b/, 'labelStyle'],
  [/pen(Index|3D)?$/i, 'pen'],
  [/lineType(Id)?$/i, 'lineType'],
  [/buildingMaterial(Id)?$/i, 'buildingMaterial'],
  [/(material(s|sChained)?|surface(Id|s)?)$/i, 'surface'],
  [/^referenc(eLine|ePlane)/, 'referenceLine'],
  [/fill/i, 'fill'],
  [/slant/i, 'slant'],
  [/angle$/i, 'angle'],
  [/\.z$|^[A-Z]\w*Elevation/, 'level'],
  [/^revealDepth/, 'revealDepthFromSide'],
  [/^[A-Z]\w*_\w*Height$/, 'height'],
  [/^[A-Z]\w*_\w*Thickness$/, 'thickness'],
  [/^[A-Z]\w*_\w*Length$/, 'length'],
  [/^[A-Z]\w*_\w*Width$/, 'width'],
  [/^[A-Z]\w*_\w*Area$/, 'area'],
  [/^[A-Z]\w*_\w*Volume$/, 'volume'],
  [/^(pivotPolygonO|polygonO)utline|^polygon(Coordinates|Arcs)|^coordinates$|^sublines|^ridges/, 'outline'],
  [/coordinate|origin|position|^anchor|^pivotLine|^offset/i, 'place'],
]

const LENGTHS: ReadonlySet<string> = new Set<FieldWord>([
  'General_Thickness', 'thickness', 'length', 'width', 'height', 'depth', 'sillHeight', 'headHeight', 'revealDepthFromSide',
  'topOffset', 'bottomOffset', 'level', 'flightWidth', 'stairHeight', 'riserHeight', 'treadDepth', 'headroom', 'eavesOverhang', 'insulationThickness', 'floorThickness', 'place', 'endpoint',
])
const ANGLES: ReadonlySet<string> = new Set<FieldWord>(['rotation', 'angle', 'slant'])
const SURFACES: ReadonlySet<string> = new Set<FieldWord>([
  'surface', 'referenceMaterial', 'oppositeMaterial', 'sideMaterial', 'topMaterial', 'bottomMaterial', 'ownSurface',
])

const PLACES: ReadonlySet<string> = new Set<FieldWord>(['place', 'endpoint'])

const OVERRIDES = /\.overridden$/
const PART_OF_A_FIELD = /\.(x|y|z|penIndex|attributeId)$/
/** `sideMaterial`, `visibility.showOnHome`, `General_Height`: written for a program, not for a person. */
const FOR_A_PROGRAM = /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)*$|^[A-Z][A-Za-z]+_\w+$/

export const isFlagBeside = (name: string): boolean => OVERRIDES.test(name)
export const fieldBehindFlag = (name: string): string => name.replace(OVERRIDES, '')

const exactWordOf = (name: string, known: ReadonlySet<string>): FieldWord | null => (known.has(name) ? (name as FieldWord) : (SAME_AS[name] ?? null))

export const isGuessed = (name: string, known: ReadonlySet<string>): boolean => !isFlagBeside(name) && exactWordOf(name, known) === null

/** The word for a field of the CAD program; null for a property the office named itself, which is said as written. */
export function fieldWordOf(name: string, known: ReadonlySet<string>): FieldWord | null {
  const exact = (one: string): FieldWord | null => exactWordOf(one, known)
  if (isFlagBeside(name)) return SURFACES.has(fieldWordOf(fieldBehindFlag(name), known) ?? '') ? 'ownSurface' : 'ownPen'
  const whole = exact(name)
  if (whole) return whole
  if (!FOR_A_PROGRAM.test(name)) return null
  const about = ABOUT.find(([pattern]) => pattern.test(name))?.[1]
  const last = name.slice(name.lastIndexOf('.') + 1)
  return exact(name.replace(PART_OF_A_FIELD, '')) ?? about ?? exact(last) ?? 'other'
}

export function measureOf(word: FieldWord | null): Measure | null {
  if (word === null) return null
  if (LENGTHS.has(word)) return 'length'
  if (ANGLES.has(word)) return 'angle'
  return word === 'area' || word === 'volume' ? word : null
}

const MILLIMETRES: ReadonlySet<string> = new Set<FieldWord>(['paperWidth', 'paperHeight', 'leftMargin', 'topMargin', 'rightMargin', 'bottomMargin', 'penWidth'])

export const isOnPaper = (word: FieldWord | null): boolean => word !== null && MILLIMETRES.has(word)

export const isPlace = (word: FieldWord | null): boolean => word !== null && PLACES.has(word)
export const isSurface = (word: FieldWord | null): boolean => word !== null && SURFACES.has(word)
