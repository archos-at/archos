import type { APIRoute } from 'astro';
import { GLOSSARY_SLUGS, type GlossarySlug } from '../../../i18n/knowledge-paths';
import { topicMarkdownResponse } from '../../../lib/topic-markdown';

export const getStaticPaths = () => GLOSSARY_SLUGS.map((slug) => ({ params: { slug } }));

export const GET: APIRoute = ({ params, site }) => topicMarkdownResponse(`glossary/${params.slug as GlossarySlug}`, 'en', site);
