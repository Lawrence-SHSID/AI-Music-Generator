#!/usr/bin/env node
/**
 * Mapping acceptance vs docs/mapping_spec.md §验收（Phase 1 + Phase 2 含 scaleHint/harmonyHint）.
 * Run from repo root: node scripts/verify_mapping_acceptance.js
 */
const assert = require("assert");
const path = require("path");
const {
  keywordProfiles,
  normalizeKeywords,
  mergeKeywordConfig,
} = require(path.join(__dirname, "..", "lib", "keywordMerge.js"));

function stripKeywords(mapping) {
  const { keywords, ...rest } = mapping;
  return rest;
}

let failed = 0;

function run(name, fn) {
  try {
    fn();
    console.log(`ok  ${name}`);
  } catch (e) {
    failed += 1;
    console.error(`FAIL ${name}`);
    console.error(e instanceof assert.AssertionError ? e.message : e);
  }
}

run("1 baseline: 快乐 + 草原 + 现代", () => {
  const kw = normalizeKeywords(["快乐", "草原", "现代"]);
  const m = mergeKeywordConfig(kw);
  assert.strictEqual(m.bpm, 116, "bpm");
  assert.strictEqual(m.rhythmDensity, 0.49, "rhythmDensity");
  assert.strictEqual(m.mode, "C major pentatonic", "mode");
  assert.strictEqual(m.mergeMeta.modeSourceKeyword, "草原", "modeHint from 草原 after style 现代");
  assert.strictEqual(m.mergeMeta.modeRule, "first_modeHint");
  assert.deepStrictEqual(m.chordProgression, ["C", "G", "Am", "F"]);
  assert.strictEqual(m.mergeMeta.chordSourceKeyword, "现代");
  assert.strictEqual(m.mergeMeta.chordRule, "style_family");
  assert.deepStrictEqual(m.keywords, ["快乐", "草原", "现代"], "keywords preserve normalized order");
  assert.strictEqual(m.fieldSources.moodTags.defaulted, false);
  assert.strictEqual(m.fieldSources.sceneTags.defaulted, false);
  assert.strictEqual(m.fieldSources.styleTags.defaulted, false);
  assert.ok(m.mergeLog.some((line) => line.startsWith("mode: rule=first_modeHint")));
  assert.deepStrictEqual(m.fieldSources.moodTags.tagLineage.happy, ["快乐"]);
  assert.strictEqual(
    m.fieldSources.instrumentation.byInstrument[0].instrument,
    "light electronic drums"
  );
  assert.strictEqual(m.fieldSources.instrumentation.byInstrument[0].sourceKeyword, "现代");
});

run("2 BPM conflict: 快乐 + 舒缓 (intensity pulls down)", () => {
  const m = mergeKeywordConfig(normalizeKeywords(["快乐", "舒缓"]));
  assert.strictEqual(m.bpm, 87);
  assert.strictEqual(m.fieldSources.bpm.clampApplied, false);
});

run("3 rhythm conflict: 激烈 + 平静", () => {
  const m = mergeKeywordConfig(normalizeKeywords(["激烈", "平静"]));
  assert.strictEqual(m.rhythmDensity, 0.6);
  assert.strictEqual(m.bpm, 130);
});

run("4 unknown token + English alias", () => {
  const raw = ["happy", "草原", "虚构词ABC"];
  const n = normalizeKeywords(raw);
  assert.deepStrictEqual(n, ["快乐", "草原", "虚构词ABC"]);
  const unrecognized = n.filter((k) => !keywordProfiles[k]);
  assert.deepStrictEqual(unrecognized, ["虚构词ABC"]);
  const m = mergeKeywordConfig(n);
  assert.strictEqual(m.keywords.length, 2);
  assert.ok(new Set(m.keywords).has("快乐") && new Set(m.keywords).has("草原"));
});

run("5 stability: reorder same multiset → same merge (except keywords array)", () => {
  const a = mergeKeywordConfig(normalizeKeywords(["舒缓", "快乐", "现代"]));
  const b = mergeKeywordConfig(normalizeKeywords(["现代", "快乐", "舒缓"]));
  assert.deepStrictEqual(stripKeywords(a), stripKeywords(b));
  assert.notDeepStrictEqual(a.keywords, b.keywords);
});

run("6 modeHint: 中国风 before 草原 → style wins", () => {
  const m = mergeKeywordConfig(normalizeKeywords(["草原", "中国风"]));
  assert.strictEqual(m.mode, "C pentatonic");
  assert.strictEqual(m.mergeMeta.modeSourceKeyword, "中国风");
  assert.deepStrictEqual(m.fieldSources.mode.contributingKeywords, ["中国风"]);
});

run("7 爵士 + 中国风 (爵士先): 和弦随先出现的风格族；mode 仍取全局首个 modeHint)", () => {
  const m = mergeKeywordConfig(normalizeKeywords(["爵士", "中国风"]));
  assert.deepStrictEqual(m.chordProgression, ["Dm7", "G7", "Cmaj7", "A7"]);
  assert.strictEqual(m.mergeMeta.chordRule, "style_family");
  assert.strictEqual(m.mergeMeta.chordSourceKeyword, "爵士");
  assert.strictEqual(m.mode, "C pentatonic");
  assert.strictEqual(m.mergeMeta.modeSourceKeyword, "中国风");
  assert.ok(m.mergeLog.some((line) => line.includes("unused_style_chord_families=中国风")));
});

run("8 中国风 + 爵士 (中国风先): 中国风主导和弦；爵士未用于和弦族", () => {
  const m = mergeKeywordConfig(normalizeKeywords(["中国风", "爵士"]));
  assert.deepStrictEqual(m.chordProgression, ["C", "G", "Am", "Em"]);
  assert.strictEqual(m.mergeMeta.chordSourceKeyword, "中国风");
  assert.ok(m.mergeLog.some((line) => line.includes("unused_style_chord_families=爵士")));
});

run("9 中文/英文近义词别名 → 快乐（规范化后同词去重）", () => {
  const n = normalizeKeywords(["开心", "pleasure", "草原"]);
  assert.deepStrictEqual(n, ["快乐", "草原"]);
  const m = mergeKeywordConfig(n);
  assert.deepStrictEqual(m.keywords, ["快乐", "草原"]);
  assert.ok(m.fieldSources.moodTags.tagLineage.happy.includes("快乐"));
});

run("10 仅爵士: scaleHint（无 modeHint）+ 和弦来自风格族表", () => {
  const m = mergeKeywordConfig(normalizeKeywords(["爵士"]));
  assert.deepStrictEqual(m.chordProgression, ["Dm7", "G7", "Cmaj7", "A7"]);
  assert.strictEqual(m.mergeMeta.chordRule, "style_family");
  assert.strictEqual(m.mergeMeta.modeRule, "first_scaleHint");
  assert.strictEqual(m.mergeMeta.modeSourceKeyword, "爵士");
  assert.ok(String(m.mode).includes("major"));
});

run("11 仅教堂: harmonyHint 覆盖风格族表", () => {
  const m = mergeKeywordConfig(normalizeKeywords(["教堂"]));
  assert.deepStrictEqual(m.chordProgression, ["Am", "Dm", "G", "C"]);
  assert.strictEqual(m.mergeMeta.chordRule, "first_harmonyHint");
  assert.strictEqual(m.mergeMeta.chordSourceKeyword, "教堂");
});

if (failed) {
  console.error(`\n${failed} case(s) failed.`);
  process.exit(1);
}
console.log("\nAll mapping acceptance checks passed (Phase 1 + Phase 2 harmony).");
