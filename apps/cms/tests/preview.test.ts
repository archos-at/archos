import { expect, test } from 'vitest';
import { previewUrl, verifyPreview, type PreviewSettings } from '../src/preview';

const settings: PreviewSettings = { websiteUrl: 'https://example.com', secret: 'preview-secret' }; // pragma: allowlist secret
const at = (time: string) => Date.parse(`2026-12-23T${time}:00Z`);
const query = (url: string) => Object.fromEntries(new URL(url).searchParams);

test('the preview keeps one address while a person works, so the panel does not load it anew on every save', () => {
  expect(previewUrl(settings, '8', 'de', at('09:00'))).toBe(previewUrl(settings, '8', 'de', at('15:59')));
  expect(new URL(previewUrl(settings, '8', 'en', at('09:00'))).pathname).toBe('/en/blog/preview/');
});

test('a preview link holds for a working day and no longer than two', () => {
  for (const time of ['00:00', '07:59', '08:00', '23:59']) {
    const link = query(previewUrl(settings, '8', 'de', at(time)));
    expect(verifyPreview(settings.secret, link, at(time) + 8 * 3_600_000 - 1)).toBe(true);
    expect(verifyPreview(settings.secret, link, at(time) + 16 * 3_600_000 + 1)).toBe(false);
  }
});

test('a preview link opens the post and language it was signed for, and no other', () => {
  const link = query(previewUrl(settings, '8', 'de', at('09:00')));
  expect(verifyPreview(settings.secret, { ...link, id: '9' }, at('09:00'))).toBe(false);
  expect(verifyPreview(settings.secret, { ...link, locale: 'en' }, at('09:00'))).toBe(false);
  expect(verifyPreview('another-secret', link, at('09:00'))).toBe(false);
});
