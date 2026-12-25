import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_posts_cover" ADD VALUE 'three-houses' BEFORE 'welcome';
  ALTER TYPE "public"."enum__posts_v_version_cover" ADD VALUE 'three-houses' BEFORE 'welcome';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "posts" ALTER COLUMN "cover" SET DATA TYPE text;
  DROP TYPE "public"."enum_posts_cover";
  CREATE TYPE "public"."enum_posts_cover" AS ENUM('answer-pipeline', 'general-models', 'lesson-loop', 'office-archive', 'review-round', 'six-questions', 'welcome');
  ALTER TABLE "posts" ALTER COLUMN "cover" SET DATA TYPE "public"."enum_posts_cover" USING "cover"::"public"."enum_posts_cover";
  ALTER TABLE "_posts_v" ALTER COLUMN "version_cover" SET DATA TYPE text;
  DROP TYPE "public"."enum__posts_v_version_cover";
  CREATE TYPE "public"."enum__posts_v_version_cover" AS ENUM('answer-pipeline', 'general-models', 'lesson-loop', 'office-archive', 'review-round', 'six-questions', 'welcome');
  ALTER TABLE "_posts_v" ALTER COLUMN "version_cover" SET DATA TYPE "public"."enum__posts_v_version_cover" USING "version_cover"::"public"."enum__posts_v_version_cover";`)
}
