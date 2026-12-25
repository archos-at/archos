import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { COVER_IDS, SHARE_BAND, renderCover } from '../../../lib/covers';
import { withTokens } from '../../../lib/token-values';
import coversCss from '../../../styles/brand/covers.css?raw';

export const prerender = true;

export function getStaticPaths() {
  return COVER_IDS.map((id) => ({ params: { id } }));
}

export const GET: APIRoute = async ({ params }) => {
  const id = params.id as string;
  const idPrefix = 'share';
  const style = `<style>${withTokens(coversCss, { '--hatch': `url(#${idPrefix}-hatch)` })}</style>`;
  const svg = renderCover(id, { idPrefix, band: true }).replace(/(<svg\b[^>]*>)/, `$1${style}`)
    .replace(/<svg\b/, `<svg width="${SHARE_BAND.width}" height="${SHARE_BAND.height}"`);
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
