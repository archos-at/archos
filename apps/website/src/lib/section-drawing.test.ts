import { describe, expect, test } from 'bun:test';
import { GLOSSARY_SLUGS, type GlossarySlug } from '../i18n/knowledge-paths';
import copy from '../i18n/pages/glossary';
import { gzipSync } from 'node:zlib';
import { firstSentence, GROUPS, TERM_NUMBERS } from './glossary-groups';
import { HUB_BOUNDS, inside, LABELLED, noteBox, onStage, PANELS, PINNED, SECTION_CARD_CSS, sectionCard, type Box } from './section-drawing';
import { overviewMarks, pinOf, PLACES, sheet, SPOTS, type Crop } from './section-places';
import { FLOOR, flights, STOREYS } from './section-measures';
import type { Point } from './section-pen';
import { SLAB_AREAS } from './section-sheets';
import { definedTerm, definedTermSet } from './structured-data';

const locales = ['de', 'en'] as const;
/** The paths of one page, gzipped as the server sends them */
const MAX_GZIPPED = 60_000;
/** This page opens the map; here it is only a spot on the overview and a share card */
const OWN_MAP: GlossarySlug = 'oib-richtlinien';
const drawn = GLOSSARY_SLUGS.filter((slug) => slug !== OWN_MAP);

const rows = (slug: GlossarySlug, locale: (typeof locales)[number], key: string): string[] | undefined => (copy[locale].notes[slug] as Record<string, string>)[key]?.split('\n');

const collisions = (boxes: { name: string; box: Box }[], width: number, height: number): string[] => [
  ...boxes.filter(({ box }) => box.left < 0 || box.top < 0 || box.right > width || box.bottom > height).map(({ name, box }) => `${name} leaves the stage: ${Object.values(box).map(Math.round).join(' ')}`),
  ...boxes.flatMap((a, i) =>
    boxes
      .slice(i + 1)
      .filter((b) => Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 0 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 0)
      .map((b) => `${a.name} covers ${b.name}`),
  ),
];

const crowded = (spots: { name: string; at: [number, number] }[], size: number): string[] =>
  spots.flatMap((a, i) => spots.slice(i + 1).filter((b) => Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < size).map((b) => `${a.name} sits on ${b.name}`));

const within = ([x0, h0, x1, h1]: Crop, { x0: left, h0: bottom, x1: right, h1: top }: { x0: number; h0: number; x1: number; h1: number }): boolean => x0 >= left && h0 >= bottom && x1 <= right && h1 <= top;

describe('the places', () => {
  test('every term has one, a number and one group', () => {
    expect(Object.keys(PLACES).sort()).toEqual([...GLOSSARY_SLUGS].sort());
    expect(Object.keys(SPOTS).sort()).toEqual([...GLOSSARY_SLUGS].sort());
    expect(GROUPS.flatMap(({ slugs }) => [...slugs]).sort()).toEqual([...GLOSSARY_SLUGS].sort());
    expect([...TERM_NUMBERS.values()]).toEqual(GLOSSARY_SLUGS.map((_, i) => i + 1));
  });

  test.each(GLOSSARY_SLUGS)('%s marks something', (slug) => {
    expect(PLACES[slug].marks.length).toBeGreaterThan(0);
  });

  test.each(drawn.filter((slug) => PLACES[slug].sheet === 'house'))('the crops of %s stay on the sheet', (slug) => {
    const { bounds } = sheet('house');
    expect(within(PLACES[slug].crop, bounds)).toBe(true);
    expect(within(PLACES[slug].phone, bounds)).toBe(true);
  });

  test.each(drawn)('the drawing of %s stays light enough to send inline', (slug) => {
    const paths = [...sheet(PLACES[slug].sheet, PLACES[slug]).layers, ...PLACES[slug].marks].map(({ d }) => d).join('');
    expect(gzipSync(paths).length).toBeLessThan(MAX_GZIPPED);
  });
});

describe('the house', () => {
  test('the risers of each storey add up to its height', () => {
    for (const { id, height } of STOREYS) {
      const climbed = flights().filter((flight) => flight.storey === id);
      expect(climbed.reduce((sum, { risers, riser }) => sum + risers * riser, 0)).toBeCloseTo(height, 6);
    }
    expect(FLOOR.dg - FLOOR.eg).toBeCloseTo(STOREYS.filter(({ id }) => id !== 'kg').reduce((sum, { height }) => sum + height, 0), 6);
  });
});

describe('the words in the drawing', () => {
  test.each(drawn)('%s has each note in both languages', (slug) => {
    for (const locale of locales) {
      expect(Object.keys(copy[locale].notes[slug]).sort()).toEqual(PLACES[slug].notes.map(({ key }) => key).sort());
    }
  });

  test.each(drawn.flatMap((slug) => locales.map((locale) => [slug, locale] as const)))('%s (%s): every note fits the smallest labelled stage and none covers another', (slug, locale) => {
    const place = PLACES[slug];
    const boxes = place.notes.map((note) => ({ name: note.key, box: noteBox(note, rows(slug, locale, note.key)!, place.crop) }));
    expect(collisions(boxes, LABELLED.width, LABELLED.height)).toEqual([]);
  });

  test.each(drawn)('%s: on a narrow screen every number is in the picture and can be told apart', (slug) => {
    const place = PLACES[slug];
    for (const [crop, stage] of [[place.phone, PINNED], [place.crop, { width: 640, height: 400 }]] as const) {
      const pins = place.notes.flatMap((note) => (pinOf(note) ? [{ name: note.key, pin: pinOf(note)! }] : []));
      const cut = pins.filter(({ pin }) => {
        const [x, y] = onStage(pin, crop, stage);
        return x < 12 || y < 12 || x > stage.width - 12 || y > stage.height - 12;
      });
      expect(cut.map(({ name }) => name)).toEqual([]);
      expect(crowded(pins.map(({ name, pin }) => ({ name, at: onStage(pin, crop, stage) })), 24)).toEqual([]);
    }
  });
});

describe('the overview', () => {
  const { x0, h0, x1, h1 } = HUB_BOUNDS;
  const hub: Crop = [x0, h0, x1, h1];

  test('the house and every mark it can light stay light enough to send inline', () => {
    const paths = [...sheet('house').layers, ...GLOSSARY_SLUGS.flatMap((slug) => overviewMarks(slug))].map(({ d }) => d).join('');
    expect(gzipSync(paths).length).toBeLessThan(MAX_GZIPPED);
  });

  test('on the narrowest wide screen every number is in the picture and can be told apart', () => {
    const stage = { width: 960, height: (960 * (h1 - h0)) / (x1 - x0) };
    expect(GLOSSARY_SLUGS.filter((slug) => !inside(SPOTS[slug], hub))).toEqual([]);
    expect(crowded(GLOSSARY_SLUGS.map((slug) => ({ name: slug, at: onStage(SPOTS[slug], hub, stage) })), 28)).toEqual([]);
  });

  test('on a narrow screen each term has a number of its own in one of the pictures', () => {
    const placed: GlossarySlug[] = [];
    for (const { crop, holds } of PANELS) {
      const here = GLOSSARY_SLUGS.filter((slug) => holds(SPOTS[slug][0]));
      placed.push(...here);
      const [left, bottom, right, top] = crop;
      const size = { width: 320, height: (320 * (top - bottom)) / (right - left) };
      expect(here.filter((slug) => !inside(SPOTS[slug] as Point, crop))).toEqual([]);
      expect(crowded(here.map((slug) => ({ name: slug, at: onStage(SPOTS[slug], crop, size) })), 24)).toEqual([]);
    }
    expect(placed.sort()).toEqual([...GLOSSARY_SLUGS].sort());
  });
});

describe('the share card', () => {
  const classes = new Set([...SECTION_CARD_CSS.matchAll(/\.(sdc-[a-z]+)/g)].map(([, name]) => name));

  test.each(GLOSSARY_SLUGS)('%s draws with styled classes only', (slug) => {
    const card = sectionCard(slug)!;
    const used = [...card.matchAll(/class="(sdc-[a-z]+)"/g)].map(([, name]) => name);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((name) => !classes.has(name))).toEqual([]);
    expect(card).not.toContain('NaN');
  });
});

describe('the list of terms', () => {
  test('a first sentence does not stop at a clause number or an abbreviation', () => {
    expect(firstSentence('Es gilt Punkt 3.1. Mehr dazu folgt.')).toBe('Es gilt Punkt 3.1.');
    expect(firstSentence('Nach § 75 Abs. 2 zählt die Höhe. Der Rest folgt.')).toBe('Nach § 75 Abs. 2 zählt die Höhe.');
    expect(firstSentence('Seit 1. Jänner gilt das. Vorher nicht.')).toBe('Seit 1. Jänner gilt das.');
  });

  test('the set names each term by the id its own page gives it', () => {
    const site = new URL('https://example.com');
    const set = definedTermSet(site, { locale: 'de', path: '/glossar/', name: 'Glossar', description: 'Begriffe', terms: [{ name: 'Flugdach', path: '/glossar/flugdach/', answer: 'Dach' }] });
    const term = definedTerm(site, { locale: 'de', path: '/glossar/flugdach/', name: 'Flugdach', description: 'Dach', set: { name: 'Glossar', path: '/glossar/' } });
    expect(set.hasDefinedTerm).toEqual([expect.objectContaining({ '@id': term['@id'] })]);
    expect(set['@id']).toBe((term.inDefinedTermSet as { '@id': string })['@id']);
  });
});

test('the floor area ratio written into the drawing is the one drawn', () => {
  const figures = (text: string) => text.split('\n')[1].match(/\d[\d.,]*/g)!.map((figure) => figure.replace(/[.,]/g, ''));
  const { floors, plot } = SLAB_AREAS;
  const drawnFigures = [String(floors), String(plot), (floors / plot).toFixed(2).replace('.', '')];
  for (const locale of locales) expect(figures(copy[locale].notes.geschossflaechenzahl.ratio)).toEqual(drawnFigures);
});
