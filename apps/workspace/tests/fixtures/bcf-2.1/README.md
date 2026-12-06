# BCF 2.1 schemas (vendored, unmodified)

The XML schemas of BCF-XML 2.1 by buildingSMART International, copied byte for
byte from https://github.com/buildingSMART/BCF-XML/tree/release_2_1/Schemas
(commit 92fdcf4bfaa8f0576e7562730f341fc7781e2065, fetched 2026-12-05):
`markup.xsd`, `visinfo.xsd`, `version.xsd`, `project.xsd`.

(c) buildingSMART International Ltd. The release_2_1 branch carries no licence
file of its own (see LICENSE). Do not edit these files: the point is to test
against the standard as published. To update, fetch them again from the same
place.

Used by `bff/bcf/write.spec.ts`, which validates every file of an exported
2.1 archive with libxml2's schema check (`xmllint-wasm`).
