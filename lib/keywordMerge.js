/**
 * Keyword normalization + merge (Phase 1–2). Shared by server and acceptance script.
 */
const path = require("path");

const keywordProfiles = require(path.join(__dirname, "..", "data", "keyword_profiles.json"));
const keywordAliases = require(path.join(__dirname, "..", "data", "keyword_aliases.json"));
const {
  CHORDS_FROM_STYLE_KEYWORD,
  MODE_FROM_STYLE_KEYWORD,
  CHORDS_FROM_SCENE_KEYWORD,
  MODE_FROM_SCENE_KEYWORD,
} = require(path.join(__dirname, "harmonyTables.js"));

function normalizeKeywords(inputKeywords) {
  let list = [];
  if (Array.isArray(inputKeywords)) list = inputKeywords;
  if (typeof inputKeywords === "string") {
    list = inputKeywords.split(",").map((x) => x.trim());
  }

  const mapped = list
    .map((k) => String(k).trim())
    .filter(Boolean)
    .map((k) => keywordAliases[k.toLowerCase()] || k);
  const seen = new Set();
  const deduped = [];
  for (const k of mapped) {
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(k);
  }
  return deduped;
}

const MERGE_DIMENSION_WEIGHTS = { style: 3, scene: 2, emotion: 1, intensity: 4 };
const MERGE_DIMENSION_ORDER = { style: 0, scene: 1, emotion: 2, intensity: 3 };
const MAX_INSTRUMENTATION_SLOTS = 12;

function profileDimension(keyword) {
  const d = keywordProfiles[keyword]?.dimension;
  return typeof d === "string" ? d : "emotion";
}

function mergeWeightForKeyword(keyword) {
  const d = profileDimension(keyword);
  return MERGE_DIMENSION_WEIGHTS[d] ?? 1;
}

function sortKeywordsForMerge(validKeywords) {
  const orderIndex = new Map(validKeywords.map((k, i) => [k, i]));
  return [...validKeywords].sort((a, b) => {
    const pa = MERGE_DIMENSION_ORDER[profileDimension(a)] ?? 99;
    const pb = MERGE_DIMENSION_ORDER[profileDimension(b)] ?? 99;
    if (pa !== pb) return pa - pb;
    return (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0);
  });
}

/** Phase 2: docs/harmony_rules.md — 全局首个 modeHint → 全局首个 scaleHint → style / scene 表 → default。 */
function resolveModeFull(sortedKeywords) {
  for (const keyword of sortedKeywords) {
    const hint = keywordProfiles[keyword]?.modeHint;
    if (typeof hint === "string" && hint.trim()) {
      return { mode: `C ${hint.trim()}`, sourceKeyword: keyword, rule: "first_modeHint" };
    }
  }
  for (const keyword of sortedKeywords) {
    const scale = keywordProfiles[keyword]?.scaleHint;
    if (typeof scale === "string" && scale.trim()) {
      return { mode: `C ${scale.trim()}`, sourceKeyword: keyword, rule: "first_scaleHint" };
    }
  }
  for (const keyword of sortedKeywords) {
    if (profileDimension(keyword) === "style" && MODE_FROM_STYLE_KEYWORD[keyword]) {
      return {
        mode: MODE_FROM_STYLE_KEYWORD[keyword],
        sourceKeyword: keyword,
        rule: "style_table",
      };
    }
  }
  for (const keyword of sortedKeywords) {
    if (profileDimension(keyword) === "scene" && MODE_FROM_SCENE_KEYWORD[keyword]) {
      return {
        mode: MODE_FROM_SCENE_KEYWORD[keyword],
        sourceKeyword: keyword,
        rule: "scene_table",
      };
    }
  }
  return { mode: "C major pentatonic", sourceKeyword: null, rule: "default" };
}

/** harmonyHint array → style chord table → scene chord table → MVP default. */
function resolveChordProgressionFull(sortedKeywords) {
  for (const keyword of sortedKeywords) {
    const hint = keywordProfiles[keyword]?.harmonyHint;
    if (
      Array.isArray(hint) &&
      hint.length >= 2 &&
      hint.every((x) => typeof x === "string" && String(x).trim())
    ) {
      return {
        chords: hint.map((x) => String(x).trim()),
        sourceKeyword: keyword,
        rule: "first_harmonyHint",
      };
    }
  }
  for (const keyword of sortedKeywords) {
    if (profileDimension(keyword) === "style" && CHORDS_FROM_STYLE_KEYWORD[keyword]) {
      return {
        chords: [...CHORDS_FROM_STYLE_KEYWORD[keyword]],
        sourceKeyword: keyword,
        rule: "style_family",
      };
    }
  }
  for (const keyword of sortedKeywords) {
    if (profileDimension(keyword) === "scene" && CHORDS_FROM_SCENE_KEYWORD[keyword]) {
      return {
        chords: [...CHORDS_FROM_SCENE_KEYWORD[keyword]],
        sourceKeyword: keyword,
        rule: "scene_family",
      };
    }
  }
  return { chords: ["C", "G", "Am", "F"], sourceKeyword: null, rule: "default_mvp" };
}

function mergeKeywordConfig(keywords) {
  const validKeywords = keywords.filter((k) => keywordProfiles[k]);
  const sortedKw = sortKeywordsForMerge(validKeywords);
  const moods = [];
  const scenes = [];
  const styles = [];
  const instruments = [];
  const seenInst = new Set();
  const firstInstrumentKeyword = new Map();
  const notes = [];
  const bpmWeighted = [];
  const densityWeighted = [];
  const moodSourceKeywords = [];
  const sceneSourceKeywords = [];
  const styleSourceKeywords = [];
  const instrumentProfileKeywords = [];
  /** @type {Map<string, string[]>} English tag -> Chinese keywords that emitted it (merge order). */
  const moodTagToKeywords = new Map();
  const sceneTagToKeywords = new Map();
  const styleTagToKeywords = new Map();

  function recordTagSources(map, tags, kw) {
    for (const t of tags) {
      if (typeof t !== "string" || !t.trim()) continue;
      const tag = t.trim();
      if (!map.has(tag)) map.set(tag, []);
      const arr = map.get(tag);
      if (!arr.includes(kw)) arr.push(kw);
    }
  }

  for (const keyword of sortedKw) {
    const profile = keywordProfiles[keyword];
    const w = mergeWeightForKeyword(keyword);
    const dim = profileDimension(keyword);
    if (profile.mood?.length) {
      moods.push(...profile.mood);
      recordTagSources(moodTagToKeywords, profile.mood, keyword);
      if (!moodSourceKeywords.includes(keyword)) moodSourceKeywords.push(keyword);
    }
    if (profile.scene?.length) {
      scenes.push(...profile.scene);
      recordTagSources(sceneTagToKeywords, profile.scene, keyword);
      if (!sceneSourceKeywords.includes(keyword)) sceneSourceKeywords.push(keyword);
    }
    if (profile.style?.length) {
      styles.push(...profile.style);
      recordTagSources(styleTagToKeywords, profile.style, keyword);
      if (!styleSourceKeywords.includes(keyword)) styleSourceKeywords.push(keyword);
    }
    if (profile.instruments) {
      if (!instrumentProfileKeywords.includes(keyword)) instrumentProfileKeywords.push(keyword);
      for (const inst of profile.instruments) {
        if (!firstInstrumentKeyword.has(inst)) firstInstrumentKeyword.set(inst, keyword);
        if (!seenInst.has(inst)) {
          seenInst.add(inst);
          instruments.push(inst);
        }
      }
    }
    if (profile.notes) notes.push(`[${keyword}] ${profile.notes}`);
    if (Array.isArray(profile.bpmRange) && profile.bpmRange.length >= 2) {
      const min = Number(profile.bpmRange[0]);
      const max = Number(profile.bpmRange[1]);
      const mid = (min + max) / 2;
      if (Number.isFinite(mid)) {
        bpmWeighted.push({ mid, w, keyword, dimension: dim, bpmRange: [min, max] });
      }
    }
    if (typeof profile.rhythmDensity === "number" && Number.isFinite(profile.rhythmDensity)) {
      densityWeighted.push({ v: profile.rhythmDensity, w, keyword, dimension: dim });
    }
  }

  let mergedBpm = 116;
  let bpmClamped = false;
  if (bpmWeighted.length) {
    const tw = bpmWeighted.reduce((s, x) => s + x.w, 0);
    const raw = Math.round(bpmWeighted.reduce((s, x) => s + x.mid * x.w, 0) / tw);
    const clamped = Math.max(52, Math.min(180, raw));
    mergedBpm = clamped;
    bpmClamped = clamped !== raw;
  }

  let rhythmDensity = 0.45;
  if (densityWeighted.length) {
    const tw = densityWeighted.reduce((s, x) => s + x.w, 0);
    rhythmDensity = Number(
      (densityWeighted.reduce((s, x) => s + x.v * x.w, 0) / tw).toFixed(2)
    );
  }

  const modeRes = resolveModeFull(sortedKw);
  const mode = modeRes.mode;
  const modeSourceKeyword = modeRes.sourceKeyword;
  const modeRule = modeRes.rule;

  const chordRes = resolveChordProgressionFull(sortedKw);
  const chordProgression = chordRes.chords;
  const chordSourceKeyword = chordRes.sourceKeyword;
  const chordRule = chordRes.rule;

  const instrumentCountBeforeCap = instruments.length;
  let instrumentation = [...instruments];
  const mergeLog = [
    "bpm_rhythm: weighted_by_dimension(intensity:4,style:3,scene:2,emotion:1)",
    "tags_instruments: collect_order style→scene→emotion→intensity (input order within same dimension)",
    `mode: rule=${modeRule} source=${modeSourceKeyword || "none"}`,
    `chordProgression: rule=${chordRule} source=${chordSourceKeyword || "none"}`,
  ];

  const otherChordStyles = chordSourceKeyword
    ? sortedKw.filter(
        (k) =>
          profileDimension(k) === "style" &&
          CHORDS_FROM_STYLE_KEYWORD[k] &&
          k !== chordSourceKeyword
      )
    : [];
  if (otherChordStyles.length) {
    mergeLog.push(
      `harmony: chord_style_dominant="${chordSourceKeyword || "none"}"; unused_style_chord_families=${otherChordStyles.join(",")}`
    );
  }

  let instrumentCapApplied = false;
  if (instrumentation.length > MAX_INSTRUMENTATION_SLOTS) {
    instrumentCapApplied = true;
    mergeLog.push(
      `instruments: capped ${instrumentation.length}→${MAX_INSTRUMENTATION_SLOTS} (priority order preserved)`
    );
    instrumentation = instrumentation.slice(0, MAX_INSTRUMENTATION_SLOTS);
  }

  let instrumentationDefaulted = false;
  if (!instrumentation.length) {
    instrumentationDefaulted = true;
    mergeLog.push("instruments: fallback defaults (no profile instruments)");
    instrumentation = ["flute-like lead", "soft pad", "light electronic drums"];
  }

  const instrumentationKeywordsInOutput = instrumentationDefaulted
    ? []
    : [...new Set(instrumentation.map((inst) => firstInstrumentKeyword.get(inst)).filter(Boolean))];

  const explainNoteKeywords = sortedKw.filter((k) => keywordProfiles[k]?.notes);

  const moodTagsFinal = moods.length ? [...new Set(moods)] : ["balanced", "emotional"];
  const sceneTagsFinal = scenes.length ? [...new Set(scenes)] : ["open", "cinematic"];
  const styleTagsFinal = styles.length ? [...new Set(styles)] : ["modern instrumental"];

  const tagLineageMood = {};
  for (const tag of moodTagsFinal) {
    tagLineageMood[tag] = moodTagToKeywords.has(tag) ? [...moodTagToKeywords.get(tag)] : [];
  }
  const tagLineageScene = {};
  for (const tag of sceneTagsFinal) {
    tagLineageScene[tag] = sceneTagToKeywords.has(tag) ? [...sceneTagToKeywords.get(tag)] : [];
  }
  const tagLineageStyle = {};
  for (const tag of styleTagsFinal) {
    tagLineageStyle[tag] = styleTagToKeywords.has(tag) ? [...styleTagToKeywords.get(tag)] : [];
  }

  const instrumentationByInstrument = instrumentation.map((inst) => ({
    instrument: inst,
    sourceKeyword: instrumentationDefaulted ? null : firstInstrumentKeyword.get(inst) || null,
  }));

  const fieldSources = {
    moodTags: {
      contributingKeywords: moodSourceKeywords,
      defaulted: !moodSourceKeywords.length,
      tagLineage: tagLineageMood,
    },
    sceneTags: {
      contributingKeywords: sceneSourceKeywords,
      defaulted: !sceneSourceKeywords.length,
      tagLineage: tagLineageScene,
    },
    styleTags: {
      contributingKeywords: styleSourceKeywords,
      defaulted: !styleSourceKeywords.length,
      tagLineage: tagLineageStyle,
    },
    bpm: {
      method: "weighted_midpoint_by_dimension",
      contributions: bpmWeighted.map(({ keyword, dimension, w, bpmRange, mid }) => ({
        keyword,
        dimension,
        weight: w,
        bpmRange,
        midpoint: Math.round(mid * 10) / 10,
      })),
      contributingKeywords: [...new Set(bpmWeighted.map((x) => x.keyword))],
      defaulted: !bpmWeighted.length,
      clampApplied: bpmClamped,
    },
    rhythmDensity: {
      method: "weighted_average_by_dimension",
      contributions: densityWeighted.map(({ keyword, dimension, w, v }) => ({
        keyword,
        dimension,
        weight: w,
        rhythmDensity: v,
      })),
      contributingKeywords: [...new Set(densityWeighted.map((x) => x.keyword))],
      defaulted: !densityWeighted.length,
    },
    mode: {
      contributingKeywords: modeSourceKeyword ? [modeSourceKeyword] : [],
      defaulted: modeRule === "default",
      rule: modeRule,
    },
    instrumentation: {
      profilesTried: instrumentProfileKeywords,
      contributingKeywords: instrumentationKeywordsInOutput,
      byInstrument: instrumentationByInstrument,
      capApplied: instrumentCapApplied,
      defaulted: instrumentationDefaulted,
    },
    explainNotes: {
      contributingKeywords: explainNoteKeywords,
      defaulted: !explainNoteKeywords.length,
    },
    chordProgression: {
      contributingKeywords: chordSourceKeyword ? [chordSourceKeyword] : [],
      defaulted: chordRule === "default_mvp",
      rule: chordRule,
    },
    melodyContour: { contributingKeywords: [], defaulted: true, rule: "fixed_mvp_gentle_up_down" },
    phraseStructure: { contributingKeywords: [], defaulted: true, rule: "fixed_mvp_A4_A4" },
  };

  return {
    keywords: validKeywords,
    moodTags: moodTagsFinal,
    sceneTags: sceneTagsFinal,
    styleTags: styleTagsFinal,
    bpm: mergedBpm,
    mode,
    chordProgression,
    rhythmDensity,
    melodyContour: "gentle_up_down",
    instrumentation,
    phraseStructure: "A4+A4",
    explainNotes: notes,
    fieldSources,
    mergeLog,
    mergeMeta: {
      dimensionWeights: { ...MERGE_DIMENSION_WEIGHTS },
      modeSourceKeyword,
      modeRule,
      chordSourceKeyword,
      chordRule,
      instrumentCountBeforeCap,
    },
  };
}

module.exports = {
  keywordProfiles,
  keywordAliases,
  normalizeKeywords,
  mergeKeywordConfig,
};
