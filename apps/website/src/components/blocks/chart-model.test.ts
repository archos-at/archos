import { describe, expect, test } from 'bun:test';
import { PLOT_HEIGHT, chartModel, decimalsIn, formatValue, shownLabels, valueScale, type BarModel, type ChartModel, type LineModel } from './chart-model';
import type { ChartBlock } from './contracts';

const bar = (over: Partial<ChartBlock> = {}): ChartBlock => ({
  form: 'bar',
  title: 'Mit jedem Planstand ändern sich weniger Räume.',
  labels: ['Rev. A', 'Rev. B', 'Rev. C'],
  series: [{ name: 'Räume', values: [14, 9, 6] }],
  source: 'Beispielwerte',
  ...over,
});

describe('valueScale', () => {
  test('rounds the domain out to nice ticks and starts bars at zero', () => {
    const scale = valueScale(6, 14, true);
    expect(scale.min).toBe(0);
    expect(scale.max).toBe(15);
    expect(scale.values).toEqual([0, 5, 10, 15]);
    expect(scale.toTop(0)).toBe(PLOT_HEIGHT);
    expect(scale.toTop(15)).toBe(0);
  });

  test('a line may leave zero out', () => {
    const scale = valueScale(41, 58, false);
    expect(scale.min).toBeGreaterThan(0);
    expect(scale.values[0]).toBeGreaterThanOrEqual(scale.min);
    expect(scale.max).toBeGreaterThanOrEqual(58);
  });

  test('takes negative values and keeps zero inside', () => {
    const scale = valueScale(-3, 8, true);
    expect(scale.min).toBeLessThanOrEqual(-3);
    expect(scale.values).toContain(0);
  });

  test('never collapses to a point', () => {
    expect(valueScale(0, 0, true).max).toBe(1);
    expect(valueScale(5, 5, true).max).toBeGreaterThanOrEqual(5);
    expect(valueScale(5, 5, true).min).toBe(0);
  });

  test('gives ticks the decimals of their step', () => {
    expect(valueScale(0, 1.2, true).decimals).toBe(1);
    expect(valueScale(0, 120, true).decimals).toBe(0);
  });
});

describe('numbers', () => {
  test('decimalsIn ignores floating-point noise', () => {
    expect(decimalsIn(0.25)).toBe(2);
    expect(decimalsIn(0.1 + 0.2)).toBe(1);
    expect(decimalsIn(12)).toBe(0);
    expect(decimalsIn(1e-7)).toBe(7);
  });

  test('writes values in the reader’s language, unit attached without a break', () => {
    expect(formatValue(12.5, 1, 'h', 'de')).toBe('12,5 h');
    expect(formatValue(12.5, 1, 'h', 'en')).toBe('12.5 h');
    expect(formatValue(40, 0, '%', 'de')).toBe('40 %');
    expect(formatValue(40, 0, '%', 'en')).toBe('40%');
    expect(formatValue(1200, 0, undefined, 'de')).toBe('1 200');
    expect(formatValue(-3, 0, undefined, 'en')).toBe('−3');
  });
});

const bars = (chart: ChartBlock) => chartModel(chart, 'de') as ChartModel & BarModel;
const line = (over: Partial<ChartBlock> = {}) => chartModel({ ...bar(), form: 'line', ...over }, 'de') as ChartModel & LineModel;
const weeks = (count: number) => Array.from({ length: count }, (_, i) => `KW ${30 + i}`);

describe('bars', () => {
  test('a single series: one bar for each label from zero, its value at the end, no legend', () => {
    const model = bars(bar());
    expect(model.bands.map(({ label }) => label)).toEqual(['Rev. A', 'Rev. B', 'Rev. C']);
    expect(model.bands.map(({ tracks }) => tracks.length)).toEqual([1, 1, 1]);
    const first = model.bands[0].tracks[0];
    expect(first.bars).toEqual([{ from: 0, span: 100, slot: 1, title: 'Rev. A: 14' }]);
    expect(first.value).toEqual({ text: '14', at: 100, below: false });
    expect(model.legend).toEqual([]);
    expect(model.zero).toBe(0);
  });

  test('stacked parts rest on each other and carry their total', () => {
    const { bands } = bars(bar({ stacking: 'stacked', series: [{ name: 'A', values: [5, 7, 4] }, { name: 'B', values: [2, 0, 2] }] }));
    const [low, high] = bands[0].tracks[0].bars;
    expect(high.from).toBeCloseTo(low.from + low.span, 1);
    expect(bands.map(({ tracks }) => tracks[0].value.text)).toEqual(['7', '7', '6']);
    expect(bands[1].tracks[0].bars).toHaveLength(1);
  });

  test('a grouped series that has no value for a label leaves its place out', () => {
    const { bands, legend } = bars(bar({ series: [{ name: 'A', values: [5, null, 4] }, { name: 'B', values: [2, 3, 2] }] }));
    expect(bands.map(({ tracks }) => tracks.length)).toEqual([2, 1, 2]);
    expect(legend).toEqual([{ name: 'A', slot: 1 }, { name: 'B', slot: 2 }]);
  });

  test('a negative bar ends at zero and its value stands on the other side', () => {
    const model = bars(bar({ series: [{ name: 'Δ', values: [3, -2, 1] }] }));
    const { bars: [negative], value } = model.bands[1].tracks[0];
    expect(negative.from + negative.span).toBeCloseTo(model.zero, 1);
    expect(value).toEqual({ text: '−2', at: 0, below: true });
    expect([model.startChars, model.endChars]).toEqual([2, 1]);
  });
});

describe('lines', () => {
  test('a line breaks at a missing value and names its last one', () => {
    const model = line({ labels: weeks(4), series: [{ name: 'Offen', values: [8, null, 5, 3] }] });
    expect(model.lines[0].path.match(/M/g)).toHaveLength(2);
    expect(model.ends.map(({ text }) => text)).toEqual(['3']);
    expect(model.dots).toHaveLength(3);
    expect(model.named).toBe(false);
  });

  test('two ends that keep apart carry their names, two that would overlap do not', () => {
    const labels = weeks(3);
    expect(line({ labels, series: [{ name: 'Offen', values: [18, 12, 9] }, { name: 'Neu', values: [6, 3, 0] }] }).named).toBe(true);
    const close = line({ labels, series: [{ name: 'Offen', values: [18, 12, 9] }, { name: 'Neu', values: [6, 3, 9] }] });
    expect(close.named).toBe(false);
    expect(close.ends).toHaveLength(1);
  });

  test('labels thin out with the room, always keep the last one and never stand closer than their width', () => {
    const labels = weeks(12);
    for (const room of [480, 220]) {
      const shown = shownLabels(labels, room).flatMap((on, i) => (on ? [i] : []));
      expect(shown.at(-1)).toBe(11);
      const step = room / 11;
      for (let i = 1; i < shown.length; i += 1) expect((shown[i] - shown[i - 1]) * step).toBeGreaterThan(5 * 7.5);
    }
    expect(shownLabels(weeks(4), 480)).toEqual([true, true, true, true]);
    expect(new Set(line({ labels, series: [{ name: 'Offen', values: labels.map((_, i) => i) }] }).xLabels.map(({ hidden }) => hidden))).toContain('narrow');
  });
});

test('the table holds every value, a missing one as a dash', () => {
  const { table } = chartModel(bar({ unit: 'h', series: [{ name: 'Zeit', values: [1.5, null, 2] }] }), 'de');
  expect(table.head).toEqual(['Zeit']);
  expect(table.rows.map((r) => r.cells[0])).toEqual(['1,5 h', '–', '2,0 h']);
});
