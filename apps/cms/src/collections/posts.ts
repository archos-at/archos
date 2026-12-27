import type { CollectionConfig } from 'payload';
import { deletePosts, draftsUnlessPublisher, readPosts, readPostVersions, writePosts } from '../access/editorial';
import { CATEGORIES, COVER_DRAWINGS, options } from '../fields/choices';
import { postBodyEditor } from '../fields/post-body';
import { keepAddress } from '../hooks/post-address';
import { revalidateAfterChange, revalidateAfterDelete } from '../hooks/revalidate-website';
import { queueSocialDrafts } from '../jobs/draft-social-posts';
import { livePreviewUrl, previewEndpoint } from '../preview';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY = 'dd.MM.yyyy';
const notCopied = { beforeDuplicate: [() => null] };

export const Posts: CollectionConfig = {
  slug: 'posts',
  labels: { singular: 'Blog post', plural: 'Blog posts' },
  admin: {
    group: 'Content',
    useAsTitle: 'title',
    pagination: { defaultLimit: 25 },
    defaultColumns: ['title', 'category', 'publishedAt', 'stage', '_status'],
    listSearchableFields: ['title', 'slug'],
    livePreview: { url: livePreviewUrl },
    preview: (doc, { locale }) => livePreviewUrl({ data: doc as { id?: number | string }, locale }),
  },
  defaultSort: '-publishedAt',
  access: {
    read: readPosts,
    readVersions: readPostVersions,
    create: writePosts,
    update: writePosts,
    delete: deletePosts,
  },
  versions: {
    maxPerDoc: 100,
    drafts: { autosave: { interval: 2000 }, schedulePublish: true },
  },
  endpoints: [previewEndpoint],
  hooks: {
    beforeOperation: [draftsUnlessPublisher],
    beforeValidate: [keepAddress],
    afterChange: [revalidateAfterChange, queueSocialDrafts],
    afterDelete: [revalidateAfterDelete],
  },
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Content',
          fields: [
            {
              name: 'title',
              type: 'text',
              required: true,
              localized: true,
              admin: { description: 'The heading of the post. The address follows it until the post is live.' },
            },
            {
              name: 'description',
              type: 'textarea',
              required: true,
              localized: true,
              admin: { description: 'One or two sentences. They stand under the heading, in the blog list and in search results.' },
            },
            {
              name: 'body',
              type: 'richText',
              required: true,
              localized: true,
              editor: postBodyEditor,
              admin: { description: 'Type / on an empty line, or use +, to add an image, a chart, a figure or another block.' },
            },
          ],
        },
        {
          label: 'Cover',
          fields: [
            { name: 'coverType', label: 'Kind of cover', type: 'radio', required: true, defaultValue: 'drawing', options: options(['drawing', 'image']) },
            {
              name: 'cover',
              label: 'Drawing',
              type: 'select',
              required: true,
              options: options(COVER_DRAWINGS),
              admin: {
                condition: (_, sibling) => sibling?.coverType !== 'image',
                description: 'The preview shows it. A new drawing is made in the code of the website.',
              },
            },
            {
              name: 'coverImage',
              label: 'Image',
              type: 'upload',
              required: true,
              relationTo: 'media',
              admin: {
                condition: (_, sibling) => sibling?.coverType === 'image',
                description: 'At least 1600 x 1067 px. The website crops it, so set its focal point on what must stay visible.',
              },
            },
            {
              name: 'coverAlt',
              label: 'What the image shows',
              type: 'text',
              required: true,
              localized: true,
              admin: { condition: (_, sibling) => sibling?.coverType === 'image', description: 'One sentence for people who cannot see it.' },
            },
          ],
        },
        {
          label: 'Search engines',
          fields: [
            {
              name: 'seo',
              label: false,
              type: 'group',
              fields: [
                { name: 'title', type: 'text', localized: true, admin: { description: 'Only if the title is too long for a search result (about 60 characters).' } },
                { name: 'description', type: 'textarea', localized: true, admin: { description: 'Only if search results should show another text than the description.' } },
                { name: 'noindex', label: 'Hide from search engines', type: 'checkbox', localized: true, defaultValue: false, admin: { description: 'For this language only. The post stays in the blog.' } },
              ],
            },
            {
              name: 'previousSlugs',
              label: 'Earlier addresses',
              type: 'text',
              hasMany: true,
              localized: true,
              hooks: notCopied,
              admin: { description: 'They lead to the current address. When you change the address of a live post, the old one is added here.' },
            },
          ],
        },
      ],
    },
    {
      name: 'slug',
      label: 'Address',
      type: 'text',
      required: true,
      localized: true,
      unique: true,
      index: true,
      hooks: notCopied,
      validate: (value: unknown) =>
        value === undefined || value === null || (typeof value === 'string' && SLUG.test(value)) || 'Lower-case words joined by hyphens, without umlauts.',
      admin: { position: 'sidebar', description: 'The last part of the link: /blog/address/. It comes from the title; type your own to replace it.' },
    },
    {
      name: 'publishedAt',
      type: 'date',
      required: true,
      defaultValue: () => new Date().toISOString(),
      label: 'Date',
      admin: { position: 'sidebar', date: { displayFormat: DAY }, description: 'Shown on the post. With a date in the future, a published post appears on that day.' },
    },
    { name: 'category', type: 'select', required: true, options: options(CATEGORIES), admin: { position: 'sidebar' } },
    { name: 'author', type: 'relationship', relationTo: 'authors', admin: { position: 'sidebar' } },
    {
      name: 'importHash',
      type: 'text',
      admin: { hidden: true },
      access: { create: () => false, update: () => false },
    },
    {
      name: 'stage',
      type: 'select',
      defaultValue: 'writing',
      hooks: { beforeChange: [({ siblingData, value }) => (siblingData._status === 'published' ? null : value)] },
      options: [
        { label: 'Writing', value: 'writing' },
        { label: 'Ready for review', value: 'in_review' },
      ],
      admin: { position: 'sidebar', description: 'Set "Ready for review" when a publisher should read it. Publishing clears it.' },
    },
  ],
};
