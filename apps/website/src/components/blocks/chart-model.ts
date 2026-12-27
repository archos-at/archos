import { nice, tickStep, ticks } from 'd3-array';
import type { ChartBlock } from './contracts';

export type ChartLocale = 'de' | 'en';

export const PLOT_HEIGHT = 240;
export const PLOT_WIDTH = 1000;
const LABEL_CLEARANCE = 20;
const LABEL_ROOM = { wide: 480, narrow: 220 };
const CHARACTER = 7.5;
const LABEL_GAP = 16;
const LONGEST_NAME_AT_THE_END = 18;

export interface Tick {
  value: number;
  top: number;
  label: string;
  zero: boolean;
}

export interface Bar {
  from: number;
  span: number;
  slot: number;
  title: string;
}

export interface Track {
  bars: Bar[];
  value: { text: string; at: number; below: boolean };
}

export interface Band {
  label: string;
  tracks: Track[];
}

export interface BarModel {
  form: 'bar';
  bands: Band[];
  zero: number;
  startChars: number;
  endChars: number;
}

export interface LineEnd {
  top: number;
  text: string;
  name: string;
}

export interface AxisLabel {
  left: number;
  text: string;
  /** Where the label has no room: on a phone only, or anywhere. */
  hidden?: 'narrow' | 'always';
}

export interface LineModel {
  form: 'line';
  ticks: Tick[];
  lines: { slot: number; path: string }[];
  dots: { left: number; top: number; slot: number }[];
  hits: { x: number; width: number; title: string }[];
  ends: LineEnd[];
  named: boolean;
  xLabels: AxisLabel[];
  tickChars: number;
  endChars: number;
  namedChars: number;
}

export type ChartModel = (BarModel | LineModel) & {
  legend: { name: string; slot: number }[];
  table: { head: string[]; rows: { label: string; cells: string[] }[] };
};

const NUMBER_LOCALE: Record<ChartLocale, string> = { de: 'de-AT', en: 'en-GB' };

export function decimalsIn(n: number): number {
  const text = String(Number(n.toPrecision(12)));
  if (text.includes('e-')) return Number(text.split('e-')[1]);
  return text.includes('.') ? text.split('.')[1].length : 0;
}

export function formatNumber(n: number, decimals: number, locale: ChartLocale): string {
  return new Intl.NumberFormat(NUMBER_LOCALE[locale], { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
}

export function formatValue(n: number, decimals: number, unit: string | undefined, locale: ChartLocale): string {
  const number = formatNumber(n, decimals, locale).replace('-', '−');
  if (!unit) return number;
  if (unit === '%' && locale === 'en') return `${number}%`;
  return `${number} ${unit}`;
}

export function valueScale(lo: number, hi: number, zero: boolean, count = 4) {
  let min = zero ? Math.min(0, lo) : lo;
  let max = zero ? Math.max(0, hi) : hi;
  if (min === max) {
    if (max === 0) max = 1;
    else if (max > 0) min = zero ? 0 : max * 0.5;
    else max = 0;
  }
  const [niceMin, niceMax] = nice(min, max, count);
  const values = ticks(niceMin, niceMax, count);
  const step = Math.abs(tickStep(niceMin, niceMax, count));
  const toTop = (v: number) => PLOT_HEIGHT - ((v - niceMin) / (niceMax - niceMin)) * PLOT_HEIGHT;
  return { min: niceMin, max: niceMax, values, decimals: decimalsIn(step), toTop };
}

const round = (n: number) => Math.round(n * 100) / 100;
const percent = (units: number) => round((units / PLOT_WIDTH) * 100);

export function shownLabels(labels: string[], room: number): boolean[] {
  const last = labels.length - 1;
  const width = longest(labels) * CHARACTER + LABEL_GAP;
  // The label at the right edge ends there, so it needs half a label more than the others.
  const every = Math.ceil((width * 1.5 * last) / room);
  return labels.map((_, i) => (last - i) % every === 0);
}

function withoutCollisions(ends: LineEnd[]): LineEnd[] {
  const kept: LineEnd[] = [];
  for (const end of ends) {
    if (kept.every((k) => Math.abs(k.top - end.top) >= LABEL_CLEARANCE)) kept.push(end);
  }
  return kept;
}

const longest = (texts: string[]) => Math.max(0, ...texts.map((text) => text.length));

function barModel({ labels, series, stacking }: ChartBlock, fmt: (v: number) => string): BarModel {
  const stacked = stacking === 'stacked' && series.length > 1;
  const totals = labels.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  const drawn = stacked ? totals : series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const [min, max] = [Math.min(0, ...drawn), Math.max(0, ...drawn)];
  const at = (v: number) => round(((v - min) / (max - min || 1)) * 100);
  const bar = (label: string, slot: number, from: number, to: number): Bar => ({
    from: at(Math.min(from, to)),
    span: round(at(Math.max(from, to)) - at(Math.min(from, to))),
    slot,
    title: `${series.length > 1 ? `${label}, ${series[slot - 1].name}` : label}: ${fmt(to - from)}`,
  });
  const end = (v: number) => ({ text: fmt(v), at: at(v), below: v < 0 });

  const bands = labels.map((label, i): Band => {
    if (!stacked) {
      return {
        label,
        tracks: series.flatMap(({ values }, s) => {
          const v = values[i];
          return v === null ? [] : [{ bars: v === 0 ? [] : [bar(label, s + 1, 0, v)], value: end(v) }];
        }),
      };
    }
    let floor = 0;
    const bars = series.flatMap(({ values }, s) => {
      const v = values[i];
      if (!v) return [];
      floor += v;
      return [bar(label, s + 1, floor - v, floor)];
    });
    return { label, tracks: [{ bars, value: end(totals[i]) }] };
  });
  const ends = bands.flatMap(({ tracks }) => tracks.map(({ value }) => value));
  return {
    form: 'bar',
    bands,
    zero: at(0),
    startChars: longest(ends.filter(({ below }) => below).map(({ text }) => text)),
    endChars: longest(ends.filter(({ below }) => !below).map(({ text }) => text)),
  };
}

function lineModel({ labels, series, unit, axisLabel, startAtZero }: ChartBlock, fmt: (v: number) => string, locale: ChartLocale): LineModel {
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const scale = valueScale(Math.min(...all), Math.max(...all), startAtZero !== false);
  const ticks = scale.values.map((value, i): Tick => {
    const label = formatValue(value, scale.decimals, i === scale.values.length - 1 && !axisLabel ? unit : undefined, locale);
    return { value, top: round(scale.toTop(value)), label, zero: value === 0 };
  });

  const step = PLOT_WIDTH / (labels.length - 1);
  const lastOf = (values: (number | null)[]) => values.findLastIndex((v) => v !== null);
  const lines = series.map(({ values }, s) => {
    let path = '';
    let pen = false;
    values.forEach((v, i) => {
      if (v === null) return void (pen = false);
      path += `${pen ? 'L' : 'M'}${round(i * step)} ${round(scale.toTop(v))}`;
      pen = true;
    });
    return { slot: s + 1, path };
  });
  const everyPoint = labels.length <= 8;
  const dots = series.flatMap(({ values }, s) =>
    values.flatMap((v, i) => (v !== null && (everyPoint || i === lastOf(values)) ? [{ left: percent(i * step), top: round(scale.toTop(v)), slot: s + 1 }] : [])),
  );
  const hits = labels.map((label, i) => {
    const values = series.flatMap(({ name, values }) => (values[i] === null ? [] : [series.length > 1 ? `${name} ${fmt(values[i] as number)}` : fmt(values[i] as number)]));
    const x = Math.max(0, (i - 0.5) * step);
    return { x: round(x), width: round(Math.min(PLOT_WIDTH, (i + 0.5) * step) - x), title: `${label}: ${values.join(', ') || '–'}` };
  });

  const wanted = series.map(({ name, values }): LineEnd => {
    const last = values[lastOf(values)] as number;
    return { top: round(scale.toTop(last)), text: fmt(last), name };
  });
  const reachTheEdge = series.every(({ values }) => lastOf(values) === labels.length - 1);
  const ends = reachTheEdge ? withoutCollisions(wanted) : [];
  const wide = shownLabels(labels, LABEL_ROOM.wide);
  const narrow = shownLabels(labels, LABEL_ROOM.narrow);
  return {
    form: 'line',
    ticks,
    lines,
    dots,
    hits,
    ends,
    named: series.length > 1 && ends.length === series.length && longest(series.map(({ name }) => name)) <= LONGEST_NAME_AT_THE_END,
    xLabels: labels.map((text, i) => ({ left: percent(i * step), text, hidden: wide[i] ? (narrow[i] ? undefined : 'narrow') : 'always' })),
    tickChars: longest(ticks.map(({ label }) => label)),
    endChars: longest(ends.map(({ text }) => text)),
    namedChars: longest(ends.map(({ name, text }) => `${name} ${text}`)),
  };
}

export function chartModel(chart: ChartBlock, locale: ChartLocale): ChartModel {
  const { labels, series, unit } = chart;
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const decimals = chart.decimals ?? Math.min(2, Math.max(0, ...all.map(decimalsIn)));
  const fmt = (v: number) => formatValue(v, decimals, unit, locale);
  const shared = {
    legend: series.length > 1 ? series.map(({ name }, i) => ({ name, slot: i + 1 })) : [],
    table: {
      head: series.map(({ name }) => name),
      rows: labels.map((label, i) => ({ label, cells: series.map(({ values }) => (values[i] === null ? '–' : fmt(values[i] as number))) })),
    },
  };
  return { ...shared, ...(chart.form === 'line' ? lineModel(chart, fmt, locale) : barModel(chart, fmt)) };
}
