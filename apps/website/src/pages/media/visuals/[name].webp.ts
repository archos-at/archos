import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { POSTERS, posterSvg, type PosterName } from '../../../lib/building/posters';
import { withTokens } from '../../../lib/token-values';

export const prerender = true;

export function getStaticPaths() {
  return Object.keys(POSTERS).map((name) => ({ params: { name } }));
}

export const GET: APIRoute = async ({ params }) => {
  const svg = posterSvg(params.name as PosterName, (token) => withTokens(`var(${token})`));
  const image = await sharp(Buffer.from(svg), { density: 144 }).webp({ quality: 82, effort: 6 }).toBuffer();
  return new Response(new Uint8Array(image), { headers: { 'Content-Type': 'image/webp' } });
};
