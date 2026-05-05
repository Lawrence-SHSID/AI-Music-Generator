const dom = {
  keywords: document.getElementById("keywords"),
  seedNotes: document.getElementById("seedNotes"),
  seedPresetSelect: document.getElementById("seedPresetSelect"),
  btnSeedPreview: document.getElementById("btnSeedPreview"),
  mappingOutput: document.getElementById("mappingOutput"),
  promptOutput: document.getElementById("promptOutput"),
  error: document.getElementById("error"),
  fullGenProgress: document.getElementById("fullGenProgress"),
  fullGenRingBar: document.getElementById("fullGenRingBar"),
  fullGenPct: document.getElementById("fullGenPct"),
  fullGenLabel: document.getElementById("fullGenLabel"),
  player: document.getElementById("player"),
  downloadLink: document.getElementById("downloadLink"),
  btnGenerateFull: document.getElementById("btnGenerateFull"),
  playerProgressTrack: document.getElementById("playerProgressTrack"),
  playerProgressFill: document.getElementById("playerProgressFill"),
  playerProgressTime: document.getElementById("playerProgressTime"),
  btnPlayerPlayPause: document.getElementById("btnPlayerPlayPause"),
  fullTrackOutput: document.getElementById("fullTrackOutput"),
  wizardStep1: document.getElementById("wizardStep1"),
  wizardStep2: document.getElementById("wizardStep2"),
  wizardStep3: document.getElementById("wizardStep3"),
  btnStep1Next: document.getElementById("btnStep1Next"),
  btnStep2Next: document.getElementById("btnStep2Next"),
  btnWizardHome: document.getElementById("btnWizardHome"),
  keywordTaxonomy: document.getElementById("keywordTaxonomy"),
};

function showWizardStep(step) {
  const steps = [dom.wizardStep1, dom.wizardStep2, dom.wizardStep3];
  steps.forEach((el, i) => {
    if (!el) return;
    const n = i + 1;
    if (n === step) {
      el.hidden = false;
      el.classList.add("wizard-step-active");
    } else {
      el.hidden = true;
      el.classList.remove("wizard-step-active");
    }
  });
}

let latestPrompt = "";
let latestMapping = null;
let latestSeedNotes = [];

const POLL_INTERVAL_MS = 2000;
const MAX_FULL_TRACK_POLL_COUNT = 600;
/** 短音频生成时长（秒）；已移除 UI 输入，固定为 25 */
const DEFAULT_CLIP_DURATION = 25;

/** 与 docs/keyword_taxonomy.md 一致；D3 含「现代」以匹配默认 profile。 */
const KEYWORD_TAXONOMY_GROUPS = [
  {
    label: "情绪 (D1)",
    terms: [
      "快乐",
      "悲伤",
      "平静",
      "激动",
      "紧张",
      "浪漫",
      "神秘",
      "怀旧",
      "希望",
      "孤独",
      "庄严",
      "俏皮",
      "忧郁",
      "温暖",
      "冷峻",
      "史诗感",
    ],
  },
  {
    label: "场景 / 画面 (D2)",
    terms: [
      "草原",
      "城市",
      "夜晚",
      "雨天",
      "海边",
      "森林",
      "沙漠",
      "雪山",
      "节日",
      "校园",
      "太空",
      "咖啡厅",
      "公路",
      "山谷",
      "古堡",
      "田园",
    ],
  },
  {
    label: "风格 / 文化 (D3)",
    terms: [
      "中国风",
      "古风",
      "爵士",
      "电子",
      "古典",
      "民谣",
      "摇滚",
      "蓝调",
      "流行",
      "民族",
      "日系",
      "拉丁",
      "教堂",
      "赛博朋克",
      "电影感",
      "新世纪",
      "现代",
    ],
  },
  {
    label: "强度 / 速度倾向 (D4)",
    terms: [
      "轻快",
      "舒缓",
      "强烈",
      "轻柔",
      "激烈",
      "慢板",
      "快板",
      "渐强",
      "静谧",
      "动感",
      "厚重",
      "空灵",
      "紧凑",
      "自由",
      "规整",
    ],
  },
];

/** 无关键词或未命中词表时的通用推荐 */
const DEFAULT_SEED_PRESETS = [
  { label: "C 大调主和弦", value: "C4 E4 G4" },
  { label: "A 自然小调", value: "A3 C4 E4" },
  { label: "五声宫起音", value: "C4 D4 E4" },
  { label: "属和弦分解", value: "G3 B3 D4" },
  { label: "柔和下行", value: "E4 D4 C4" },
  { label: "明亮 D 调", value: "D4 F#4 A4" },
];

/** 未单独配置的关键词用稳定哈希从池中取两条，保证「随词变化」 */
const SEED_POOL_THEMED = [
  { label: "C 大调主和弦", value: "C4 E4 G4" },
  { label: "F 大调", value: "F3 A3 C4" },
  { label: "G 大调", value: "G3 B3 D4" },
  { label: "A 小调", value: "A3 C4 E4" },
  { label: "E 小调", value: "E4 G4 B4" },
  { label: "五声羽式", value: "A3 C4 D4" },
  { label: "大六度上扬", value: "C4 A4 E5" },
  { label: "小三和弦", value: "D4 F4 A4" },
  { label: "蓝调三音", value: "C4 Eb4 G4" },
  { label: "下八度 G", value: "G2 B2 D3" },
  { label: "暧昧半音", value: "E4 F4 G4" },
  { label: "B♭ 大调", value: "Bb3 D4 F4" },
];

/** 与词表、情绪场景相关的显式推荐（每项 2～3 条） */
const SEED_SUGGESTIONS_BY_KEYWORD = {
  快乐: [
    { label: "大调明亮 C–E–G", value: "C4 E4 G4" },
    { label: "大调上行 D–F#–A", value: "D4 F#4 A4" },
  ],
  悲伤: [
    { label: "小调 A–C–E", value: "A3 C4 E4" },
    { label: "下行 E–D–C", value: "E4 D4 C4" },
  ],
  平静: [
    { label: "五声宫 C–D–E", value: "C4 D4 E4" },
    { label: "柔和 G–B–D", value: "G3 B3 D4" },
  ],
  激动: [
    { label: "明亮 D–F#–A", value: "D4 F#4 A4" },
    { label: "高区 C–E–G", value: "C5 E5 G5" },
  ],
  紧张: [
    { label: "半音张力 E–F–G", value: "E4 F4 G4" },
    { label: "小三 D–F–A", value: "D4 F4 A4" },
  ],
  浪漫: [
    { label: "大六 C–A–E", value: "C4 A4 E5" },
    { label: "柔和 E–G–B", value: "E4 G4 B4" },
  ],
  神秘: [
    { label: "减和声 B–D–F", value: "B3 D4 F4" },
    { label: "小调 E–G–B", value: "E4 G4 B4" },
  ],
  怀旧: [
    { label: "柔和下行 E–D–C", value: "E4 D4 C4" },
    { label: "A 小调", value: "A3 C4 E4" },
  ],
  希望: [
    { label: "大调上行 C–E–G", value: "C4 E4 G4" },
    { label: "明亮 G–B–D", value: "G4 B4 D5" },
  ],
  孤独: [
    { label: "小调 A–C–E", value: "A3 C4 E4" },
    { label: "空旷 E–G–B", value: "E3 G3 B3" },
  ],
  庄严: [
    { label: "大三和弦 F–A–C", value: "F3 A3 C4" },
    { label: "低区 C–E–G", value: "C3 E3 G3" },
  ],
  俏皮: [
    { label: "跳跃 G–B–D", value: "G4 B4 D5" },
    { label: "大调 C–E–G", value: "C4 E4 G4" },
  ],
  忧郁: [
    { label: "蓝调 C–Eb–G", value: "C4 Eb4 G4" },
    { label: "小调 D–F–A", value: "D4 F4 A4" },
  ],
  温暖: [
    { label: "大调 C–E–G", value: "C4 E4 G4" },
    { label: "柔和 F–A–C", value: "F3 A3 C4" },
  ],
  冷峻: [
    { label: "小调 E–G–B", value: "E4 G4 B4" },
    { label: "B♭ 大调", value: "Bb3 D4 F4" },
  ],
  史诗感: [
    { label: "低区 G–B–D", value: "G2 B2 D3" },
    { label: "庄严 F–A–C", value: "F3 A3 C4" },
  ],
  草原: [
    { label: "五声宫 C–D–E", value: "C4 D4 E4" },
    { label: "开阔 G–B–D", value: "G3 B3 D4" },
  ],
  城市: [
    { label: "现代小三 D–F–A", value: "D4 F4 A4" },
    { label: "属 G–B–D", value: "G3 B3 D4" },
  ],
  夜晚: [
    { label: "小调 E–G–B", value: "E4 G4 B4" },
    { label: "神秘 B–D–F", value: "B3 D4 F4" },
  ],
  雨天: [
    { label: "下行 E–D–C", value: "E4 D4 C4" },
    { label: "A 小调", value: "A3 C4 E4" },
  ],
  海边: [
    { label: "柔和 E–G–B", value: "E4 G4 B4" },
    { label: "大六 C–A–E", value: "C4 A4 E5" },
  ],
  森林: [
    { label: "五声羽 A–C–D", value: "A3 C4 D4" },
    { label: "自然小 E–G–B", value: "E3 G3 B3" },
  ],
  沙漠: [
    { label: "空旷 E–G–B", value: "E3 G3 B3" },
    { label: "蓝调 C–Eb–G", value: "C4 Eb4 G4" },
  ],
  雪山: [
    { label: "明亮 C–E–G", value: "C5 E5 G5" },
    { label: "大调 F–A–C", value: "F4 A4 C5" },
  ],
  节日: [
    { label: "欢快 C–E–G", value: "C4 E4 G4" },
    { label: "明亮 D–F#–A", value: "D4 F#4 A4" },
  ],
  校园: [
    { label: "大调 C–E–G", value: "C4 E4 G4" },
    { label: "柔和 G–B–D", value: "G3 B3 D4" },
  ],
  太空: [
    { label: "神秘 B–D–F", value: "B3 D4 F4" },
    { label: "高区 E–G–B", value: "E5 G5 B5" },
  ],
  咖啡厅: [
    { label: "爵士七音省略 C–E–G", value: "C4 E4 G4" },
    { label: "柔和 F–A–C", value: "F3 A3 C4" },
  ],
  公路: [
    { label: "属 G–B–D", value: "G3 B3 D4" },
    { label: "大调 C–E–G", value: "C4 E4 G4" },
  ],
  山谷: [
    { label: "五声 C–D–E", value: "C4 D4 E4" },
    { label: "开阔 G–B–D", value: "G2 B2 D3" },
  ],
  古堡: [
    { label: "小调 D–F–A", value: "D3 F3 A3" },
    { label: "减 B–D–F", value: "B3 D4 F4" },
  ],
  田园: [
    { label: "五声宫 C–D–E", value: "C4 D4 E4" },
    { label: "大调 F–A–C", value: "F3 A3 C4" },
  ],
  中国风: [
    { label: "五声宫 C–D–E", value: "C4 D4 E4" },
    { label: "羽调 A–C–D", value: "A3 C4 D4" },
  ],
  古风: [
    { label: "五声 C–D–E", value: "C4 D4 E4" },
    { label: "柔和 A–C–E", value: "A3 C4 E4" },
  ],
  爵士: [
    { label: "蓝调 C–Eb–G", value: "C4 Eb4 G4" },
    { label: "属七根 G–B–D", value: "G3 B3 D4" },
  ],
  电子: [
    { label: "小三 D–F–A", value: "D4 F4 A4" },
    { label: "属 G–B–D", value: "G3 B3 D4" },
  ],
  古典: [
    { label: "主和弦 C–E–G", value: "C4 E4 G4" },
    { label: "分解 F–A–C", value: "F3 A3 C4" },
  ],
  民谣: [
    { label: "大调 G–B–D", value: "G3 B3 D4" },
    { label: "自然小 A–C–E", value: "A3 C4 E4" },
  ],
  摇滚: [
    { label: "强力和弦 E–G–B", value: "E3 G3 B3" },
    { label: "属 G–B–D", value: "G3 B3 D4" },
  ],
  蓝调: [
    { label: "蓝调三音 C–Eb–G", value: "C4 Eb4 G4" },
    { label: "属 G–Bb–D", value: "G3 Bb3 D4" },
  ],
  流行: [
    { label: "大调 C–E–G", value: "C4 E4 G4" },
    { label: "明亮 A–C#–E", value: "A3 C#4 E4" },
  ],
  民族: [
    { label: "五声 C–D–E", value: "C4 D4 E4" },
    { label: "羽 A–C–D", value: "A3 C4 D4" },
  ],
  日系: [
    { label: "柔和 E–G–B", value: "E4 G4 B4" },
    { label: "大六 C–A–E", value: "C4 A4 E5" },
  ],
  拉丁: [
    { label: "小三 A–C–E", value: "A3 C4 E4" },
    { label: "属 D–F#–A", value: "D3 F#3 A3" },
  ],
  教堂: [
    { label: "大三 C–E–G", value: "C3 E3 G3" },
    { label: "F 大调", value: "F3 A3 C4" },
  ],
  赛博朋克: [
    { label: "小三 D–F–A", value: "D4 F4 A4" },
    { label: "半音 E–F–G", value: "E4 F4 G4" },
  ],
  电影感: [
    { label: "小调 A–C–E", value: "A3 C4 E4" },
    { label: "大六 C–A–E", value: "C4 A4 E5" },
  ],
  新世纪: [
    { label: "柔和 G–B–D", value: "G3 B3 D4" },
    { label: "大六 C–A–E", value: "C4 A4 E5" },
  ],
  现代: [
    { label: "小三 D–F–A", value: "D4 F4 A4" },
    { label: "属 G–B–D", value: "G3 B3 D4" },
  ],
  轻快: [
    { label: "明亮 C–E–G", value: "C4 E4 G4" },
    { label: "跳跃 G–B–D", value: "G4 B4 D5" },
  ],
  舒缓: [
    { label: "柔和 F–A–C", value: "F3 A3 C4" },
    { label: "五声 C–D–E", value: "C4 D4 E4" },
  ],
  强烈: [
    { label: "低区 G–B–D", value: "G2 B2 D3" },
    { label: "大三 C–E–G", value: "C4 E4 G4" },
  ],
  轻柔: [
    { label: "高区 E–G–B", value: "E5 G5 B5" },
    { label: "柔和 A–C–E", value: "A4 C5 E5" },
  ],
  激烈: [
    { label: "属 G–B–D", value: "G3 B3 D4" },
    { label: "明亮 D–F#–A", value: "D4 F#4 A4" },
  ],
  慢板: [
    { label: "下行 E–D–C", value: "E4 D4 C4" },
    { label: "A 小调", value: "A3 C4 E4" },
  ],
  快板: [
    { label: "明亮 D–F#–A", value: "D4 F#4 A4" },
    { label: "C 大调", value: "C5 E5 G5" },
  ],
  渐强: [
    { label: "上行 C–E–G", value: "C4 E4 G4" },
    { label: "大六 C–A–E", value: "C4 A4 E5" },
  ],
  静谧: [
    { label: "柔和 G–B–D", value: "G3 B3 D4" },
    { label: "五声 C–D–E", value: "C4 D4 E4" },
  ],
  动感: [
    { label: "属 G–B–D", value: "G3 B3 D4" },
    { label: "大调 C–E–G", value: "C4 E4 G4" },
  ],
  厚重: [
    { label: "低区 C–E–G", value: "C2 E2 G2" },
    { label: "F 大调", value: "F2 A2 C3" },
  ],
  空灵: [
    { label: "高区 E–G–B", value: "E5 G5 B5" },
    { label: "大六 C–A–E", value: "C5 A5 E6" },
  ],
  紧凑: [
    { label: "半音 E–F–G", value: "E4 F4 G4" },
    { label: "小三 D–F–A", value: "D4 F4 A4" },
  ],
  自由: [
    { label: "蓝调 C–Eb–G", value: "C4 Eb4 G4" },
    { label: "五声 A–C–D", value: "A3 C4 D4" },
  ],
  规整: [
    { label: "主和弦 C–E–G", value: "C4 E4 G4" },
    { label: "分解 F–A–C", value: "F3 A3 C4" },
  ],
};

function hashKeyword(s) {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h << 5) - h + s.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

function presetsForUnknownKeyword(kw) {
  const h = hashKeyword(kw);
  const a = SEED_POOL_THEMED[h % SEED_POOL_THEMED.length];
  const b = SEED_POOL_THEMED[(h + 5) % SEED_POOL_THEMED.length];
  return a.value === b.value ? [a] : [a, b];
}

function buildSeedSuggestionList() {
  const kws = getKeywordsFromInputRaw();
  const seen = new Set();
  const out = [];
  function add(p) {
    if (!p || !p.value || seen.has(p.value)) return;
    seen.add(p.value);
    out.push(p);
  }
  for (const kw of kws) {
    const list = SEED_SUGGESTIONS_BY_KEYWORD[kw];
    if (list) {
      for (const p of list) add(p);
    } else {
      for (const p of presetsForUnknownKeyword(kw)) add(p);
    }
  }
  if (out.length < 5) {
    for (const p of DEFAULT_SEED_PRESETS) add(p);
  }
  return out.slice(0, 10);
}

function refreshSeedPresetSelect() {
  const sel = dom.seedPresetSelect;
  if (!sel) return;
  const kws = getKeywordsFromInputRaw();
  const list = buildSeedSuggestionList();
  sel.replaceChildren();
  const ph = document.createElement("option");
  ph.value = "";
  ph.textContent = kws.length
    ? "推荐起始三音（随关键词）"
    : "推荐起始三音（输入关键词后更新）";
  sel.appendChild(ph);
  for (const p of list) {
    const o = document.createElement("option");
    o.value = p.value;
    o.textContent = `${p.label} · ${p.value}`;
    sel.appendChild(o);
  }
  sel.value = "";
}

const NOTE_LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteStringToMidi(noteStr) {
  const m = /^([A-Ga-g])([#b♯♭]?)(\d+)$/.exec(String(noteStr).trim());
  if (!m) return null;
  const letter = m[1].toUpperCase();
  let acc = m[2];
  if (acc === "♯") acc = "#";
  if (acc === "♭") acc = "b";
  const oct = parseInt(m[3], 10);
  if (!Number.isFinite(oct) || NOTE_LETTER_PC[letter] === undefined) return null;
  let pc = NOTE_LETTER_PC[letter];
  if (acc === "#") pc += 1;
  if (acc === "b") pc -= 1;
  pc = ((pc % 12) + 12) % 12;
  return 12 * (oct + 1) + pc;
}

function midiToFreq(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

function hasThreeValidSeedNotes() {
  const parts = parseSeedNotes();
  if (parts.length !== 3) return false;
  return parts.every((n) => noteStringToMidi(n) != null);
}

function updateSeedPreviewButton() {
  if (!dom.btnSeedPreview) return;
  dom.btnSeedPreview.disabled = !hasThreeValidSeedNotes();
}

let seedPreviewAudioCtx = null;

function playSeedNotesPreview() {
  const notes = parseSeedNotes();
  if (notes.length !== 3 || !hasThreeValidSeedNotes()) return;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return;
  if (!seedPreviewAudioCtx || seedPreviewAudioCtx.state === "closed") {
    seedPreviewAudioCtx = new Ctor();
  }
  const ctx = seedPreviewAudioCtx;
  if (ctx.state === "suspended") {
    ctx.resume();
  }
  const noteDur = 0.32;
  const gap = 0.12;
  let t = ctx.currentTime + 0.02;
  for (let i = 0; i < 3; i += 1) {
    const midi = noteStringToMidi(notes[i]);
    if (midi == null) continue;
    const freq = midiToFreq(midi);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + noteDur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + noteDur + 0.02);
    t += noteDur + gap;
  }
}

function getKeywordsFromInputRaw() {
  return dom.keywords.value
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

function appendKeywordChip(keyword) {
  const list = getKeywordsFromInputRaw();
  if (list.includes(keyword)) return;
  list.push(keyword);
  dom.keywords.value = list.join(",");
  refreshSeedPresetSelect();
  updateSeedPreviewButton();
}

function renderKeywordTaxonomy() {
  const root = dom.keywordTaxonomy;
  if (!root) return;
  root.replaceChildren();
  for (const group of KEYWORD_TAXONOMY_GROUPS) {
    const wrap = document.createElement("div");
    wrap.className = "taxonomy-group";
    const title = document.createElement("h3");
    title.className = "taxonomy-title";
    title.textContent = group.label;
    const chips = document.createElement("div");
    chips.className = "taxonomy-chips";
    for (const term of group.terms) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "keyword-chip";
      btn.textContent = term;
      btn.addEventListener("click", () => appendKeywordChip(term));
      chips.appendChild(btn);
    }
    wrap.appendChild(title);
    wrap.appendChild(chips);
    root.appendChild(wrap);
  }
}

const FULL_GEN_RING_R = 52;
const FULL_GEN_CIRC = 2 * Math.PI * FULL_GEN_RING_R;

function labelForFullTrackStatus(status) {
  switch (status) {
    case "preparing":
      return "PREPARING";
    case "mapping":
      return "PARAMETER MAP";
    case "queued":
      return "SYNTHESIS QUEUED";
    case "generating":
      return "AUDIO SYNTHESIS";
    case "succeeded":
      return "COMPLETE";
    case "failed":
      return "FAILED";
    case "partial":
      return "PARTIAL OUTPUT";
    default:
      return "AUDIO SYNTHESIS";
  }
}

function setFullGenRingPercent(percent) {
  const bar = dom.fullGenRingBar;
  if (!bar) return;
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  bar.style.strokeDasharray = `${FULL_GEN_CIRC} ${FULL_GEN_CIRC}`;
  bar.style.strokeDashoffset = String(FULL_GEN_CIRC * (1 - p / 100));
  if (dom.fullGenPct) dom.fullGenPct.textContent = `${Math.round(p)}%`;
  if (dom.fullGenProgress) dom.fullGenProgress.setAttribute("aria-valuenow", String(Math.round(p)));
}

function updateFullGenProgressUI(percent, status) {
  setFullGenRingPercent(percent);
  if (dom.fullGenLabel) {
    dom.fullGenLabel.textContent = labelForFullTrackStatus(status);
  }
}

function setFullGenProgressVisible(visible) {
  if (!dom.fullGenProgress) return;
  dom.fullGenProgress.hidden = !visible;
  dom.fullGenProgress.setAttribute("aria-busy", visible ? "true" : "false");
}

function setError(text = "") {
  dom.error.textContent = text;
}

function parseKeywords() {
  return dom.keywords.value
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

function parseSeedNotes() {
  return dom.seedNotes.value
    .split(/\s+/)
    .map((n) => n.trim())
    .filter(Boolean)
    .slice(0, 3);
}

function lockDownload(disabled) {
  if (disabled) {
    dom.downloadLink.classList.add("disabled");
    dom.downloadLink.removeAttribute("href");
    dom.downloadLink.textContent = "下载音频";
    return;
  }
  dom.downloadLink.classList.remove("disabled");
}

function formatPlaybackTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function resetPlaybackProgressBar() {
  if (dom.playerProgressFill) dom.playerProgressFill.style.width = "0%";
  if (dom.playerProgressTime) dom.playerProgressTime.textContent = "0:00 / 0:00";
  if (dom.playerProgressTrack) {
    dom.playerProgressTrack.setAttribute("aria-valuenow", "0");
    dom.playerProgressTrack.setAttribute("aria-valuetext", "0:00 / 0:00");
  }
}

function updatePlaybackProgressBar() {
  const audio = dom.player;
  if (!audio || !dom.playerProgressFill) return;
  let d = audio.duration;
  let t = audio.currentTime;
  if (audio.ended && Number.isFinite(d) && d > 0) {
    t = d;
  }
  let pct = 0;
  if (Number.isFinite(d) && d > 0 && Number.isFinite(t)) {
    pct = Math.min(100, Math.max(0, (t / d) * 100));
  }
  dom.playerProgressFill.style.width = `${pct}%`;
  const durLabel = Number.isFinite(d) && d > 0 ? d : 0;
  if (dom.playerProgressTime) {
    dom.playerProgressTime.textContent = `${formatPlaybackTime(t)} / ${formatPlaybackTime(durLabel)}`;
  }
  if (dom.playerProgressTrack) {
    dom.playerProgressTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
    dom.playerProgressTrack.setAttribute(
      "aria-valuetext",
      `${formatPlaybackTime(t)} / ${formatPlaybackTime(durLabel)}`,
    );
  }
}

function bindPlaybackProgressBar() {
  const audio = dom.player;
  const track = dom.playerProgressTrack;
  const playBtn = dom.btnPlayerPlayPause;
  if (!audio) return;

  function updatePlayerPlayButtonState() {
    if (!playBtn) return;
    const hasMedia = Boolean(audio.currentSrc);
    if (!hasMedia) {
      playBtn.disabled = true;
      playBtn.textContent = "▶";
      playBtn.setAttribute("aria-label", "播放（请先生成曲目）");
      return;
    }
    playBtn.disabled = false;
    if (audio.paused) {
      playBtn.textContent = "▶";
      playBtn.setAttribute("aria-label", "播放");
    } else {
      playBtn.textContent = "⏸";
      playBtn.setAttribute("aria-label", "暂停");
    }
  }

  let playbackProgressRafId = 0;
  function clearPlaybackProgressRaf() {
    if (playbackProgressRafId) {
      cancelAnimationFrame(playbackProgressRafId);
      playbackProgressRafId = 0;
    }
  }

  function schedulePlaybackProgressRaf() {
    clearPlaybackProgressRaf();
    function tick() {
      updatePlaybackProgressBar();
      if (!audio.paused && !audio.ended) {
        playbackProgressRafId = requestAnimationFrame(tick);
      } else {
        playbackProgressRafId = 0;
      }
    }
    playbackProgressRafId = requestAnimationFrame(tick);
  }

  audio.addEventListener("loadstart", () => {
    clearPlaybackProgressRaf();
    resetPlaybackProgressBar();
    updatePlayerPlayButtonState();
  });
  audio.addEventListener("loadedmetadata", () => {
    updatePlaybackProgressBar();
    updatePlayerPlayButtonState();
  });
  audio.addEventListener("durationchange", () => {
    updatePlaybackProgressBar();
    updatePlayerPlayButtonState();
  });
  audio.addEventListener("timeupdate", updatePlaybackProgressBar);
  audio.addEventListener("seeking", updatePlaybackProgressBar);
  audio.addEventListener("seeked", updatePlaybackProgressBar);
  audio.addEventListener("emptied", updatePlayerPlayButtonState);
  audio.addEventListener("ended", () => {
    clearPlaybackProgressRaf();
    updatePlaybackProgressBar();
    updatePlayerPlayButtonState();
  });
  audio.addEventListener("pause", () => {
    clearPlaybackProgressRaf();
    updatePlaybackProgressBar();
    updatePlayerPlayButtonState();
  });
  audio.addEventListener("play", () => {
    updatePlaybackProgressBar();
    updatePlayerPlayButtonState();
    schedulePlaybackProgressRaf();
  });

  if (playBtn) {
    playBtn.addEventListener("click", async () => {
      if (!audio.currentSrc) return;
      try {
        if (audio.paused) {
          await audio.play();
        } else {
          audio.pause();
        }
      } catch (err) {
        setError(err?.message || "无法播放音频");
      }
    });
  }

  if (!track) {
    updatePlayerPlayButtonState();
    return;
  }

  track.addEventListener("click", (e) => {
    const rect = track.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const dur = audio.duration;
    if (Number.isFinite(dur) && dur > 0) {
      audio.currentTime = ratio * dur;
    }
  });

  track.addEventListener("keydown", (e) => {
    const dur = audio.duration;
    if (!Number.isFinite(dur) || dur <= 0) return;
    const step = Math.min(5, dur * 0.05);
    if (e.key === "ArrowRight") {
      audio.currentTime = Math.min(dur, audio.currentTime + step);
      e.preventDefault();
    } else if (e.key === "ArrowLeft") {
      audio.currentTime = Math.max(0, audio.currentTime - step);
      e.preventDefault();
    } else if (e.key === "Home") {
      audio.currentTime = 0;
      e.preventDefault();
    } else if (e.key === "End") {
      audio.currentTime = dur;
      e.preventDefault();
    }
  });

  updatePlayerPlayButtonState();
}

async function generateMapping() {
  setError("");
  lockDownload(true);

  const body = {
    keywords: parseKeywords(),
    seedNotes: parseSeedNotes(),
    duration: DEFAULT_CLIP_DURATION,
  };

  const response = await fetch("/api/mapping", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error("参数映射失败");
  }

  const data = await response.json();
  latestPrompt = data.prompt;
  latestMapping = data.mapping;
  latestSeedNotes = data.seedNotes;
  dom.mappingOutput.textContent = JSON.stringify(data, null, 2);
  dom.promptOutput.textContent = data.prompt;
}

async function pollFullTrack(trackJobId, progressState) {
  for (let i = 0; i < MAX_FULL_TRACK_POLL_COUNT; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    const response = await fetch(`/api/generate-full/${trackJobId}`);
    const data = await response.json();
    if (!response.ok) {
      const parts = [data.error, data.detail].filter(Boolean);
      throw new Error(parts.length ? parts.join(" — ") : "完整曲目任务状态获取失败");
    }
    const p = data.progress ?? 0;
    updateFullGenProgressUI(p, data.status);
    if (progressState) progressState.last = p;
    dom.fullTrackOutput.textContent = JSON.stringify(data, null, 2);

    if (data.status === "succeeded") {
      return data;
    }
    if (data.status === "partial") {
      return data;
    }
    if (data.status === "failed") {
      return data;
    }
  }
  throw new Error(`完整曲目仍在后台生成，请稍后重试查询。任务ID: ${trackJobId}`);
}

async function generateFullTrack() {
  setError("");
  dom.btnGenerateFull.disabled = true;
  const progressState = { last: 0 };
  setFullGenProgressVisible(true);
  updateFullGenProgressUI(0, "preparing");
  try {
    if (!latestPrompt) {
      updateFullGenProgressUI(2, "mapping");
      await generateMapping();
      progressState.last = 8;
      updateFullGenProgressUI(8, "queued");
    }

    const response = await fetch("/api/generate-full", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        keywords: parseKeywords(),
        seedNotes: parseSeedNotes(),
        seed: 1234,
        totalDuration: 90,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      const parts = [data.error, data.detail].filter(Boolean);
      throw new Error(parts.length ? parts.join(" — ") : "完整曲目任务提交失败");
    }

    updateFullGenProgressUI(0, "queued");
    const finalJob = await pollFullTrack(data.trackJobId, progressState);
    if (finalJob.outputUrl) {
      dom.player.src = finalJob.outputUrl;
      dom.downloadLink.href = finalJob.outputUrl;
      dom.downloadLink.textContent = "下载完整曲目";
      lockDownload(false);
    }
    if (finalJob.status === "failed") {
      updateFullGenProgressUI(progressState.last, "failed");
      setError(finalJob.error || "完整曲目失败（常见：Python 依赖未安装或合并脚本报错）。");
      await new Promise((resolve) => setTimeout(resolve, 900));
    } else if (finalJob.status === "partial") {
      updateFullGenProgressUI(progressState.last, "partial");
      setError(finalJob.error || "分段已生成，但未完成后续处理。");
      await new Promise((resolve) => setTimeout(resolve, 900));
    } else {
      updateFullGenProgressUI(100, "succeeded");
      setError(finalJob.durationNotice ? `[提示] ${finalJob.durationNotice}` : "");
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  } catch (error) {
    updateFullGenProgressUI(progressState.last, "failed");
    setError(error.message);
    await new Promise((resolve) => setTimeout(resolve, 900));
  } finally {
    dom.btnGenerateFull.disabled = false;
    setFullGenProgressVisible(false);
  }
}

dom.btnStep1Next.addEventListener("click", async () => {
  try {
    dom.btnStep1Next.disabled = true;
    await generateMapping();
    showWizardStep(2);
  } catch (error) {
    setError(error.message);
  } finally {
    dom.btnStep1Next.disabled = false;
  }
});

dom.btnStep2Next.addEventListener("click", () => {
  showWizardStep(3);
});

dom.btnWizardHome.addEventListener("click", () => {
  setError("");
  showWizardStep(1);
});

dom.btnGenerateFull.addEventListener("click", generateFullTrack);
bindPlaybackProgressBar();

if (dom.keywords) {
  dom.keywords.addEventListener("input", () => {
    refreshSeedPresetSelect();
    updateSeedPreviewButton();
  });
}
if (dom.seedPresetSelect) {
  dom.seedPresetSelect.addEventListener("change", () => {
    const v = dom.seedPresetSelect.value;
    if (v) {
      dom.seedNotes.value = v;
      dom.seedPresetSelect.value = "";
    }
    updateSeedPreviewButton();
  });
}
if (dom.seedNotes) {
  dom.seedNotes.addEventListener("input", updateSeedPreviewButton);
}
if (dom.btnSeedPreview) {
  dom.btnSeedPreview.addEventListener("click", () => {
    playSeedNotesPreview();
  });
}

lockDownload(true);
renderKeywordTaxonomy();
refreshSeedPresetSelect();
updateSeedPreviewButton();
