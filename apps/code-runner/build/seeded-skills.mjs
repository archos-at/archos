import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const MIGRATIONS = new URL("../../workspace/migrations/", import.meta.url);
const FOLDER = /^-- ([a-z0-9-]+): \d+ files, revision [0-9a-f]+$/m;
const FILE = /\(\s*'([^']+)',\s*convert_to\(\$(f_[0-9a-f]+)\$([\s\S]*?)\$\2\$, 'UTF8'\), \d+, '[0-9a-f]+', (?:true|false)\)/g;
const RENAME = /^UPDATE "platform_skills"\s+SET[\s\S]*?"name" = '([a-z0-9-]+)'[\s\S]*?WHERE "name" = '([a-z0-9-]+)'/;

const EDIT = /\('([a-z0-9-]+)', '([^']+)', \$(o\d+)\$([\s\S]*?)\$\3\$, \$(n\d+)\$([\s\S]*?)\$\5\$\)/g;

function edit(skills, sql) {
  for (const [, skill, path, , before, , after] of sql.matchAll(EDIT)) {
    const files = skills.get(skill);
    if (files?.has(path)) files.set(path, Buffer.from(files.get(path).toString("utf8").replaceAll(before, () => after)));
  }
}

function filesOf(block) {
  const files = new Map();
  for (const [, path, tag, raw] of block.matchAll(FILE)) {
    const splice = new RegExp(`\\$${tag}\\$ \\|\\| chr\\((\\d+)\\) \\|\\| \\$${tag}\\$`, "g");
    files.set(path, Buffer.from(raw.replace(splice, (_, code) => String.fromCodePoint(Number(code)))));
  }
  return files;
}

function seededSkills() {
  const journal = JSON.parse(readFileSync(new URL("meta/_journal.json", MIGRATIONS), "utf8"));
  const skills = new Map();
  for (const { tag } of journal.entries) {
    const sql = readFileSync(new URL(`${tag}.sql`, MIGRATIONS), "utf8");
    if (!sql.includes("platform_skill")) continue;
    for (const statement of sql.split("--> statement-breakpoint")) {
      const renamed = statement.replace(/^\s*(--.*\n\s*)*/, "").match(RENAME);
      if (!renamed || !skills.has(renamed[2])) continue;
      if (!skills.has(renamed[1])) skills.set(renamed[1], skills.get(renamed[2]));
      skills.delete(renamed[2]);
    }
    edit(skills, sql);
    const parts = sql.split(FOLDER);
    for (let i = 1; i < parts.length; i += 2) skills.set(parts[i], filesOf(parts[i + 1]));
  }
  return skills;
}

const [out] = process.argv.slice(2);
if (!out) {
  console.error("usage: node build/seeded-skills.mjs <dir>  writes every skill folder the migrations seed into <dir>");
  process.exit(2);
}
for (const [name, files] of seededSkills()) {
  for (const [path, bytes] of files) {
    mkdirSync(dirname(join(out, name, path)), { recursive: true });
    writeFileSync(join(out, name, path), bytes);
  }
}
