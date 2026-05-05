# 和声与调式规则（阶段 2 — 设计说明）

本文档定义 **阶段 2** 中 `mapping.mode`、`mapping.chordProgression` 及 `fieldSources` 的**优先级与冲突处理**约定。  
**当前代码（已实现）**：[`lib/keywordMerge.js`](../lib/keywordMerge.js) + [`lib/harmonyTables.js`](../lib/harmonyTables.js) — `mode` 为「首个 `modeHint` → 风格表 → 场景表 → 默认」；`chordProgression` 为「首个 `harmonyHint` 数组 → 风格族表 → 场景族表 → 默认 `["C","G","Am","F"]`」；多风格时和弦仅取合并序中**第一个**命中风格族表的词，其余记入 `mergeLog` 的 `harmony: … unused_style_chord_families=…`。

---

## 1. 设计目标

- **可预测**：同一组合法关键词、同一版本 `keyword_profiles.json`，输出稳定（与阶段 1 的稳定性约定一致）。
- **可解释**：`fieldSources` 能说明 `mode` / `chordProgression` 来自哪条规则、哪些关键词参与竞争。
- **与现有维度体系一致**：继续沿用四维 `style` / `scene` / `emotion` / `intensity` 及合并排序 **风格 → 场景 → 情绪 → 强度**（见 [mapping_spec.md](./mapping_spec.md)）。

---

## 2. 谁影响「调式文案」`mode`

| 信息来源 | 优先级（高 → 低） | 说明 |
|----------|-------------------|------|
| Profile 可选字段 **`modeHint`** | 合并排序后 **第一轮**：全局取 **第一个非空** `modeHint`（仍按 style→scene→emotion→intensity 序遍历） | 与阶段 1 兼容。 |
| Profile 可选字段 **`scaleHint`** | **第二轮**：若全组均无 `modeHint`，再全局取 **第一个非空** `scaleHint` | 例：`爵士` 仅有 `scaleHint` 时用于 `mapping.mode`。 |
| **风格层规则表**（按 D3 关键词） | 当全组 **均无** `modeHint` 且 **均无** `scaleHint` 时启用 | 例如：爵士、中国风、教堂等见 `lib/harmonyTables.js` 中 `MODE_FROM_STYLE_KEYWORD`。 |
| **场景层规则表**（可选） | 风格层无命中时 | 弱于风格；如「太空」「夜晚」偏中性/小调色彩描述，不抢中国风等强风格。 |
| **全局默认** | 以上皆无 | **`C major pentatonic`**，与阶段 1 默认一致。 |

**冲突原则**：`mode` 为 **单字符串** 输出，同一轮只保留 **一条** 最终调式描述；不尝试在 prompt 里并列两种互斥调式（避免模型混淆）。

---

## 3. 谁影响「和弦进行」`chordProgression`

`chordProgression` 为 **和弦符号数组**（如 `["C","Am","F","G"]`），用于 prompt 与可解释输出。

| 信息来源 | 优先级（高 → 低） | 说明 |
|----------|-------------------|------|
| Profile 可选字段 **`harmonyHint`**（`string[]`，至少 2 个和弦符号） | 合并序下 **第一个非空** | 覆盖该关键词所在维度的风格/场景族预设（例：`教堂` 在 `keyword_profiles.json` 中配置）。 |
| **风格族规则表** | 无 `harmonyHint` 时 | 按主导 **style**（合并序中第一个带 style profile 的关键词，或其 `styleTags` 命中表）查预设进行：如流行 I–V–vi–IV、爵士 ii–V–I 变体、中国风主–属–主类五声框架等。 |
| **情绪层修正**（可选、保守） | 在风格进行确定后 | 仅允许 **同调内** 替换或增减 **一个** 和弦位置（如悲伤 → 多一个 minor subdominant），**不改变** 风格族已定的调性中心，除非 `fieldSources` 明确标记为「情绪修正」。 |
| **全局默认** | 以上皆无 | **`["C","G","Am","F"]`**，与当前 MVP 一致。 |

**冲突原则**：

1. **风格 vs 场景**：与标签合并一致，**风格优先**；场景只在风格未给出和弦族时补充。
2. **风格 vs 风格**：合并序中 **第一个** 带 `harmonyHint` 或命中风格族表的 **style 维度关键词** 主导；其后同维度词不改变和弦族，除非后续阶段引入「加权投票」并单独成文。
3. **爵士/蓝调 vs 中国风/古风**：视为 **强风格互斥**；按合并序取 **先出现** 的强风格族定义的进行与调式；另一族不混入和弦级数（可在 `explainNotes` 或 `mergeLog` 中记一行「后者未应用于和声」）。

---

## 4. 与 `mode` / `chordProgression` 的一致性

- **调性中心**：阶段 2 应约定主音（如统一 **C** 为占位根音，或从 `harmonyHint` 解析），使 `mode` 字符串与 `chordProgression` 根音 **不自相矛盾**。
- **Prompt（已实现于 `server.js`）**：`buildPrompt` 中 Tempo / Scale·Mode / Harmony / Melodic contour 均取自 **`mapping`**（`melodyContour` 经 `melodyContourToText`）；并追加一行 **`mergeMeta` 脚注**（`modeRule` / `chordRule` 与来源关键词），便于模型与人工核对。整轨分段时 **`buildSectionPrompt(..., mapping)`** 追加 Continuity 段，要求各段保持同一 BPM、mode 与和弦骨架。

---

## 5. `fieldSources` 约定（阶段 2）

实现时建议扩展：

- **`fieldSources.mode`**：`contributingKeywords`、`rule`（如 `first_modeHint` | `style_table` | `default`）、`defaulted`。
- **`fieldSources.chordProgression`**：`contributingKeywords`、`rule`（如 `first_harmonyHint` | `style_family` | `emotion_tweak` | `default_mvp`）、`defaulted`。
- **`fieldSources.moodTags` / `sceneTags` / `styleTags`**：已含 **`tagLineage`**（各英文标签 → 来源中文词列表）。
- **`fieldSources.instrumentation`**：已含 **`byInstrument`**（各乐器 → `sourceKeyword`）。

---

## 6. 验收

仓库根目录执行 `npm run verify:mapping`（`scripts/verify_mapping_acceptance.js`）。当前已覆盖：

- 风格族和弦 + 首个 `modeHint` 并存（`快乐, 草原, 现代`）。
- **爵士 + 中国风**（爵士在前）：和弦随先出现之风格；`mode` 仍取合并序首个 `modeHint`（中国风）。
- **中国风 + 爵士**（中国风在前）：和弦随中国风；`mergeLog` 标记爵士未用于和弦族。

调整 **`lib/harmonyTables.js`** 或 profile 中 `harmonyHint` 时，请同步更新验收脚本中的期望值。

---

## 7. 与阶段 1 文档的关系

- 数值合并（BPM、rhythmDensity、乐器截断）仍以 [mapping_spec.md](./mapping_spec.md) 为准。  
- **本文档**专管和声与调式相关的**优先级与冲突**，阶段 2 实现 `lib/keywordMerge.js` 时以此为准。
