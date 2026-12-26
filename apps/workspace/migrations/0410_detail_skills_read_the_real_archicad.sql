-- 0410: the detail skills measure in the Archicad people have. It answers with an element
-- id packed twice when that field is asked for, counts a section from the origin of the
-- model and a detail window from the middle of its marker, and puts the fills of rooms
-- into a detail, which are no layers. A fill may carry pen 0 but none is drawn with it, and
-- texts take the scale of the window. The samples now answer the same way.
-- Only a skill as 0407 and 0409 seeded it is edited, one a person changed is left whole.

DO $$
DECLARE
  seeded uuid[];
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  SELECT coalesce(array_agg("id"), '{}') INTO seeded
  FROM "platform_skills"
  WHERE ("name", "revision") IN (
    ('detail-review', 'dfe37eaacafe62eb1affef864a2518735bf738b4ac358d73bb71bd06b099dad9'),
    ('detail-model-match', 'b381c0569f825fa1a7ba14ca5e6ca9d7c324fd91183e9ea335b223a8b337d980')
  );

  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('detail-review', 'scripts/archicad.js', $o1$export const named = (attribute) => (attribute && !/^[0-]*$/.test(attribute.guid) ? attribute.guid : undefined);$o1$, $n1$export const named = (attribute) => (attribute && !/^[0-]*$/.test(attribute.guid) ? attribute.guid : undefined);
/** Asked for the field `elementId`, Archicad answers with the id packed twice. */
export const withOwnId = (one) => (one.elementId?.elementId ? { ...one, elementId: one.elementId.elementId } : one);
/** The same for a sample, so that a script meets there what it meets in Archicad. */
export const asArchicad = (one, fields) => (fields?.includes("elementId") ? { ...one, elementId: { elementId: one.elementId } } : one);$n1$),
      ('detail-review', 'scripts/archicad.js', $o2$  return null;
}
$o2$, $n2$  return null;
}

async function scaleInFront(read, guid) {
  const { databaseId } = await asked(read, "app_get_current_window_type", {});
  return databaseId?.guid.toUpperCase() === guid.toUpperCase() ? (await asked(read, "app_get_current_window_drawing_scale", {})).scale : null;
}
$n2$),
      ('detail-review', 'scripts/archicad.js', $o3$ * `scale` is 10 for a drawing at 1:10; it only says how large the texts stand.$o3$, $n3$ * `scale` is 10 for a drawing at 1:10; it only says how large the texts stand. Left out, it is that of the window if it is the one
 * in front, the only one whose scale Archicad tells, and 10 otherwise.$n3$),
      ('detail-review', 'scripts/archicad.js', $o4$export async function shapesOfArchicad(read, { drawing, scale = 10 }) {$o4$, $n4$export async function shapesOfArchicad(read, { drawing, scale: given }) {$n4$),
      ('detail-review', 'scripts/archicad.js', $o5$  const { guid, name, number, type } = await drawingNamed(read, drawing);$o5$, $n5$  const { guid, name, number, type } = await drawingNamed(read, drawing);
  const scale = given ?? (await scaleInFront(read, guid)) ?? 10;$n5$),
      ('detail-review', 'scripts/archicad.js', $o6$      found.push(...answer.answer.detailsOfElements);$o6$, $n6$      found.push(...answer.answer.detailsOfElements.map(withOwnId));$n6$),
      ('detail-review', 'scripts/archicad.js', $o7$export function sampleArchicad({ shapes = sampleShapes(), names = [["D-04", "Attika"]], materials = ["Concrete", "Insulation", "Membrane", "Gravel", "Metal"] } = {}) {$o7$, $n7$export function sampleArchicad({ shapes = sampleShapes(), names = [["D-04", "Attika"]], materials = ["Concrete", "Insulation", "Membrane", "Gravel", "Metal"], scale = 10 } = {}) {$n7$),
      ('detail-review', 'scripts/archicad.js', $o8$    ...shapes.areas.map(({ layer, corners }) => ({ type: "Hatch", details: { coordinates: corners.map(small), buildingMaterialId: { guid: guidOf("b", materials.indexOf(layer)) }, zCoordinate: 0 } })),$o8$, $n8$    ...shapes.areas.map(({ layer, corners }) => ({ type: "Hatch", details: { coordinates: corners.map(small), buildingMaterialId: { guid: guidOf("b", materials.indexOf(layer)) }, fillPenIndex: 0, zCoordinate: 0 } })),$n8$),
      ('detail-review', 'scripts/archicad.js', $o9$    navigator_get_databases: () => ({ databases: names.map(([number, name], index) => ({ type: "Detail", databaseId: { guid: guidOf("d", index) }, name, referenceId: number })) }),$o9$, $n9$    navigator_get_databases: () => ({ databases: names.map(([number, name], index) => ({ type: "Detail", databaseId: { guid: guidOf("d", index) }, name, referenceId: number })) }),
    app_get_current_window_type: () => ({ currentWindowType: "Details", databaseId: { guid: guidOf("d", 0) } }),
    app_get_current_window_drawing_scale: () => ({ scale }),$n9$),
      ('detail-review', 'scripts/archicad.js', $o10$    elements_get_details_of_elements: ({ elements }) => ({ detailsOfElements: elements.map(({ elementId }) => drawing.find((one) => one.elementId.guid === elementId.guid)) }),$o10$, $n10$    elements_get_details_of_elements: ({ elements, fields }) => ({ detailsOfElements: elements.map(({ elementId }) => asArchicad(drawing.find((one) => one.elementId.guid === elementId.guid), fields)) }),$n10$),
      ('detail-review', 'scripts/variant.js', $o11$export const picked = (raw, type) => Object.fromEntries((SETTINGS[type] ?? []).filter((key) => raw[key] !== undefined && !(key.endsWith("Id") && !named(raw[key])) && !(key === "fillId" && named(raw.buildingMaterialId))).map((key) => [key, READ_ONLY[key] ? Object.fromEntries(Object.entries(raw[key]).filter(([name]) => !READ_ONLY[key].includes(name))) : raw[key]]));$o11$, $n11$/** Archicad answers with pen 0 where the building material gives the pen, and takes no fill with that pen. */
const unset = (raw, key) => raw[key] === undefined || (key === "fillPenIndex" && raw[key] < 1);
export const picked = (raw, type) => Object.fromEntries((SETTINGS[type] ?? []).filter((key) => !unset(raw, key) && !(key.endsWith("Id") && !named(raw[key])) && !(key === "fillId" && named(raw.buildingMaterialId))).map((key) => [key, READ_ONLY[key] ? Object.fromEntries(Object.entries(raw[key]).filter(([name]) => !READ_ONLY[key].includes(name))) : raw[key]]));$n11$),
      ('detail-model-match', 'scripts/adjust.js', $o12$import { boxOf, stretches } from "/workspace/skills/detail-review/scripts/geometry.js";$o12$, $n12$import { withOwnId } from "/workspace/skills/detail-review/scripts/archicad.js";
import { boxOf, stretches } from "/workspace/skills/detail-review/scripts/geometry.js";$n12$),
      ('detail-model-match', 'scripts/adjust.js', $o13$    guids.push(...answer.answer.detailsOfElements.filter(({ details }) => details?.structureType === "Composite" && details.compositeId?.guid.toUpperCase() === element.composite.guid).map(({ elementId }) => elementId.guid));$o13$, $n13$    guids.push(...answer.answer.detailsOfElements.map(withOwnId).filter(({ details }) => details?.structureType === "Composite" && details.compositeId?.guid.toUpperCase() === element.composite.guid).map(({ elementId }) => elementId.guid));$n13$),
      ('detail-model-match', 'scripts/all.js', $o14$ * scale    10 for details at 1:10$o14$, $n14$ * scale    10 for details at 1:10, only where they have another one than the window in front says$n14$),
      ('detail-model-match', 'scripts/all.js', $o15$export async function matchAll(given, { also = [], only, sections = {}, scale = 10, most = MOST_QUESTIONS } = {}) {$o15$, $n15$export async function matchAll(given, { also = [], only, sections = {}, scale, most = MOST_QUESTIONS } = {}) {$n15$),
      ('detail-model-match', 'scripts/match.js', $o16$const shifted = (model, by) => ({ ...model, host: { ...model.host, frame: model.host.frame?.map((value, side) => value + by[side % 2]) ?? null }, parts: model.parts.map((part) => ({ ...mapShape(part, ([x, y]) => [x + by[0], y + by[1]]), element: part.element })), axes: model.axes.map((axis) => ({ ...axis, x: axis.x + by[0] })) });$o16$, $n16$const shifted = (model, by) => ({ ...model, host: { ...model.host, frame: model.host.frame?.map((value, side) => value + by[side % 2]) ?? null }, parts: model.parts.map((part) => ({ ...mapShape(part, ([x, y]) => [x + by[0], y + by[1]]), element: part.element })), rooms: model.rooms.map((one) => ({ ...one, corners: one.corners.map(([x, y]) => [x + by[0], y + by[1]]) })), axes: model.axes.map((axis) => ({ ...axis, x: axis.x + by[0] })) });

/** Archicad puts the zero of a detail window in the middle of what the marker cuts out. Out of a section or an elevation the heights stay as they are. */
const markerWay = ({ type, frame }) => (frame ? [{ by: [-(frame[0] + frame[2]) / 2, type === "FloorPlan" ? -(frame[1] + frame[3]) / 2 : 0], from: "marker" }] : []);

/** A detail cut out of a model with rooms holds their fills too, and those are no layers. */
function withoutRooms(detail, rooms) {
  const lies = (part) => { const own = boxOf(part.corners); return rooms.some(({ corners, fill }) => { const room = boxOf(corners); return fill === part.fill && own[0] >= room[0] - ROOM && own[1] >= room[1] - ROOM && own[2] <= room[2] + ROOM && own[3] <= room[3] + ROOM; }); };
  return { ...detail, parts: detail.parts.filter((part) => !lies(part)) };
}$n16$),
      ('detail-model-match', 'scripts/match.js', $o17$  const ways = match ? [{ by: minus(match[0], match[1]), from: "given" }] : [{ by: [0, 0], from: "same coordinates" }];
  const at = (one) => { const moved = shifted(model, one.by); const result = compare(detail, moved, room); return { ...one, moved, result }; };
  let best = at(ways[0]);$o17$, $n17$  const ways = match ? [{ by: minus(match[0], match[1]), from: "given" }] : [...markerWay(model.host), { by: [0, 0], from: "same coordinates" }];
  const at = (one) => { const moved = shifted(model, one.by); const result = compare(withoutRooms(detail, moved.rooms), moved, room); return { ...one, moved, result }; };
  let best = at(ways.map((one) => ({ ...one, meet: shared(detail, shifted(model, one.by)) })).reduce((most, one) => (one.meet > most.meet ? one : most)));$n17$),
      ('detail-model-match', 'scripts/sample-model.js', $o18$import { sampleArchicad } from "/workspace/skills/detail-review/scripts/archicad.js";$o18$, $n18$import { asArchicad, sampleArchicad } from "/workspace/skills/detail-review/scripts/archicad.js";$n18$),
      ('detail-model-match', 'scripts/sample-model.js', $o19$const MATERIALS = ["Concrete", "Insulation", "Membrane", "Gravel", "Metal"];$o19$, $n19$const MATERIALS = ["Concrete", "Insulation", "Membrane", "Gravel", "Metal", "Air"];
/** Where the sample stands in the model, in mm: a section counts from the origin of the model, a detail window from the middle of its marker. */
const AWAY = 10000;$n19$),
      ('detail-model-match', 'scripts/sample-model.js', $o20$  const small = ([x, y]) => ({ x: x / 1000, y: y / 1000 });$o20$, $n20$  const small = ([x, y]) => ({ x: (x + AWAY) / 1000, y: y / 1000 });$n20$),
      ('detail-model-match', 'scripts/sample-model.js', $o21$    if (own) return { elementId: { guid }, type: "Detail", id: "", floorIndex: 0, details: { detailName: own.name, detailIdStr: own.number, clipPolygon: box(-100, -350, 2300, 950).map(small), linkData: { sourceMarker: true } } };
    return guid === line ? { elementId: { guid }, type: "CutPlane", id: "", floorIndex: 0, details: { name: "Section", idStr: "A", mainCoordinates: [{ x: 10, y: 5 }, { x: 20, y: 5 }], depthCoordinates: [] } } : null;$o21$, $n21$    if (own) return { elementId: { guid }, type: "Detail", id: "", floorIndex: 0, details: { detailName: own.name, detailIdStr: own.number, clipPolygon: box(-2300, -350, 2300, 950).map(small), linkData: { sourceMarker: true } } };
    return guid === line ? { elementId: { guid }, type: "CutPlane", id: "", floorIndex: 0, details: { name: "Section", idStr: "A", mainCoordinates: [{ x: 4, y: 5 }, { x: 20, y: 5 }], depthCoordinates: [] } } : null;$n21$),
      ('detail-model-match', 'scripts/sample-model.js', $o22$    elements_get_grid_elements: () => ({ gridElements: axes.map(([name, x], index) => ({ elementId: { guid: guidOf("7", index) }, begCoordinate: { x: 10 + x / 1000, y: 0 }, endCoordinate: { x: 10 + x / 1000, y: 12 }, parameters: [{ name: "MarkerText", displayName: "Marker text", type: "String", value: name }] })) }),
    elements_get_cut_polygons_of_elements: ({ elements: asked }) => ({ cutPolygons: asked.map(({ elementId }) => {$o22$, $n22$    elements_get_grid_elements: () => ({ gridElements: axes.map(([name, x], index) => ({ elementId: { guid: guidOf("7", index) }, begCoordinate: { x: (x + AWAY) / 1000, y: 0 }, endCoordinate: { x: (x + AWAY) / 1000, y: 12 }, parameters: [{ name: "MarkerText", displayName: "Marker text", type: "String", value: name }] })) }),
    elements_get_cut_polygons_of_elements: ({ elements: asked, cutPlane: { basePoint, axisX } }) => ({ cutPolygons: asked.map(({ elementId }) => {$n22$),
      ('detail-model-match', 'scripts/sample-model.js', $o23$      return { bodies: bodies.map(({ material: name, corners }, bodyIndex) => ({ bodyIndex, ...(modern ? { buildingMaterialName: name } : {}), area: 1, polygons: [{ polygonOutline: corners.map(small), holes: [] }] })) };$o23$, $n23$      return { bodies: bodies.map(({ material: name, corners }, bodyIndex) => ({ bodyIndex, ...(modern ? { buildingMaterialName: name } : {}), area: 1, polygons: [{ polygonOutline: corners.map(small).map(({ x, y }) => ({ x: (x - basePoint.x) * axisX.x, y })), holes: [] }] })) };$n23$),
      ('detail-model-match', 'scripts/sample-model.js', $o24$      return { compositeAttribute: { attributeId, name: "Roof 21", totalThickness: layers.reduce((sum, [, mm]) => sum + mm, 0) / 1000, useWith: ["Slab"], compositeSkins: layers.map(([name, mm]) => ({ compositeSkin: { buildingMaterialId: { attributeId: material(name) }, framePenIndex: 5, thickness: mm / 1000, isCore: name === "Insulation", isFinish: false } })), compositeLines: Array.from({ length: layers.length + 1 }, () => ({ compositeLine: { linePenIndex: 3, lineId: { attributeId: { guid: guidOf("6", 1) } } } })) } };
    }) }),$o24$, $n24$      return { compositeAttribute: { attributeId, name: "Roof 21", totalThickness: layers.reduce((sum, [, mm]) => sum + mm, 0) / 1000, useWith: ["Slab"], compositeSkins: layers.map(([name, mm]) => ({ compositeSkin: { buildingMaterialId: { attributeId: material(name) }, framePenIndex: 5, thickness: mm / 1000, isCore: name === "Insulation", isFinish: false } })), compositeLines: Array.from({ length: layers.length + 1 }, () => ({ compositeLine: { linePenIndex: 3, lineId: { attributeId: { guid: guidOf("6", 1) } } } })) } };
    }) }),
    app_get_current_window_type: () => ({ currentWindowType: "Details", databaseId: { guid: windows[0]?.guid ?? section } }),
    app_get_current_window_drawing_scale: () => ({ scale: 10 }),$n24$),
      ('detail-model-match', 'scripts/sample-model.js', $o25$        if (known) return known;$o25$, $n25$        if (known) return asArchicad(known, args.fields);$n25$),
      ('detail-model-match', 'scripts/sample-model.js', $o26$        return { ...found, elementId };$o26$, $n26$        return asArchicad({ ...found, elementId }, args.fields);$n26$),
      ('detail-model-match', 'scripts/section.js', $o27$import { drawingNamed, drawingsOf, named } from "/workspace/skills/detail-review/scripts/archicad.js";$o27$, $n27$import { drawingNamed, drawingsOf, named, withOwnId } from "/workspace/skills/detail-review/scripts/archicad.js";$n27$),
      ('detail-model-match', 'scripts/section.js', $o28$export const detailsOf = (read, guids, fields = ["elementId", "type", "id", "floorIndex", "details"]) => inBatches(guids, (own) => whole(read, "elements_get_details_of_elements", { elements: ids(own), fields, readFromOtherDatabases: true }, "detailsOfElements"));$o28$, $n28$export const detailsOf = (read, guids, fields = ["elementId", "type", "id", "floorIndex", "details"]) => inBatches(guids, async (own) => (await whole(read, "elements_get_details_of_elements", { elements: ids(own), fields, readFromOtherDatabases: true }, "detailsOfElements")).map(withOwnId));$n28$),
      ('detail-model-match', 'scripts/section.js', $o29$/** The planes a section consists of: one for a straight line, several for a staggered one. `from` and `to` are mm along the section. */$o29$, $n29$/** The planes a section consists of: one for a straight line, several for a staggered one. `from` and `to` are mm along the section, and its zero is the origin of the model, wherever the line starts. */$n29$),
      ('detail-model-match', 'scripts/section.js', $o30$  const along = (point) => dot(minus(point, line[0]), way) * MILLIMETRES;$o30$, $n30$  const along = (point) => dot(point, way) * MILLIMETRES;$n30$),
      ('detail-model-match', 'scripts/section.js', $o31$    const x = cross(minus(begin, line[0]), own) / slant;$o31$, $n31$    const x = cross(minus(begin, line[0]), own) / slant + dot(line[0], way);$n31$),
      ('detail-model-match', 'scripts/section.js', $o32$  const shapes = pieces.map(({ guid, ...one }) => {$o32$, $n32$  const rooms = pieces.filter(({ guid }) => known.get(guid).type === "Zone").map(({ corners, fill }) => ({ corners, fill }));
  const built = pieces.filter(({ guid }) => known.get(guid).type !== "Zone");
  if (!built.length) throw new Error(`Only rooms are cut where the marker of ${`${window.number} ${window.name}`.trim()} stands in ${host.name}.`);
  const shapes = built.map(({ guid, ...one }) => {$n32$),
      ('detail-model-match', 'scripts/section.js', $o33$  return { ...assembled({ shapes, unread: {}, skipped: 0, millimetres: MILLIMETRES, unitFrom: "file", window: { ...host, scale: 1 } }), host: everything ? { ...host, frame: null } : host, axes: axes ?? [], axesRead: axes !== null };$o33$, $n33$  return { ...assembled({ shapes, unread: {}, skipped: 0, millimetres: MILLIMETRES, unitFrom: "file", window: { ...host, scale: 1 } }), host: everything ? { ...host, frame: null } : host, rooms, axes: axes ?? [], axesRead: axes !== null };$n33$)
    ) AS "edit" ("skill", "path", "old", "new")
  LOOP
    WITH "changed" AS (
      UPDATE "platform_skill_files"
      SET "content" = convert_to(replace(convert_from("content", 'UTF8'), edit."old", edit."new"), 'UTF8')
      WHERE "is_text"
        AND "path" = edit."path"
        AND "skill_id" = ANY(seeded)
        AND "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = edit."skill")
        AND strpos(convert_from("content", 'UTF8'), edit."old") > 0
      RETURNING "skill_id"
    )
    SELECT array_agg("skill_id") INTO found FROM "changed";
    edited := edited || coalesce(found, '{}');
    IF edit."path" = 'SKILL.md' THEN
      WITH "changed" AS (
        UPDATE "platform_skills"
        SET "body" = replace("body", edit."old", edit."new")
        WHERE "id" = ANY(seeded) AND "name" = edit."skill" AND strpos("body", edit."old") > 0
        RETURNING "id"
      )
      SELECT array_agg("id") INTO found FROM "changed";
      edited := edited || coalesce(found, '{}');
    END IF;
  END LOOP;

  UPDATE "platform_skill_files"
  SET
    "size" = octet_length("content"),
    "sha256" = encode(sha256("content"), 'hex')
  WHERE "is_text" AND "skill_id" = ANY(edited);

  UPDATE "platform_skills"
  SET "revision" = (
    SELECT encode(sha256(convert_to(string_agg("path" || ':' || "sha256", E'\n' ORDER BY "path" COLLATE "C"), 'UTF8')), 'hex')
    FROM "platform_skill_files"
    WHERE "skill_id" = "platform_skills"."id"
  )
  WHERE "id" = ANY(edited);

  INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
  SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
  FROM "platform_skills"
  WHERE "id" = ANY(edited);
END
$$;
