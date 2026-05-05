# Mapping Spec

阶段 1 词表与四维标签见：[keyword_taxonomy.md](./keyword_taxonomy.md)。

## 数据文件（服务端加载）

- `data/keyword_profiles.json`：每个中文关键词的 profile（`mood` / `scene` / `style`、`bpmRange`、`rhythmDensity`、`instruments`、`notes` 等；可含 `dimension`、`modeHint` 等说明字段，合并逻辑只读取上述映射字段）。
- `data/keyword_aliases.json`：英文 / 拼写 / **中文近义词** → 中文规范词（批量维护于 `scripts/seed_keyword_data.js` 内 `keywordAliases`）。  
- 规范化时会将别名解析为规范词后 **按顺序去重**（避免 `开心` 与 `pleasure` 同指 `快乐` 时重复参与 BPM 加权）。  
- 重新生成（词表或脚本变更后）：`node scripts/seed_keyword_data.js`

`/api/mapping` 响应中的 `unrecognizedKeywords` 为已规范化但词库中无 profile 的词（不影响其余已识别词的合并）。

## 关键词参数

- 快乐
  - 大调倾向
  - BPM 110-128
  - 上行概率提升、级进优先
- 草原
  - 五声音阶优先
  - 节奏舒展、留白稍多
  - 木管/拨弦/Pad 组合
- 现代
  - 轻电子节奏
  - 软低频与氛围纹理

## 合并规则（已实现于 [`lib/keywordMerge.js`](../lib/keywordMerge.js) 中 `mergeKeywordConfig`）

### 维度与权重

每个关键词的 `dimension` 为：`style` | `scene` | `emotion` | `intensity`（见 `keyword_profiles.json`）。

1. **标签与乐器收集顺序**（风格 > 场景 > 情绪 > 强度；同维度内保持用户输入顺序）  
   先按维度排序关键词，再依次把各 profile 的 `mood` / `scene` / `style` 展开；去重时保留**先出现**的条目（即高优先级维度与用户顺序）。  
   `instruments` 同样按该关键词顺序去重追加；超过 **12** 条时截断，并写入 `mapping.mergeLog`。

2. **BPM 与 rhythmDensity（数值冲突）**  
   对有关键词取其中点 \((min+max)/2\) 或 `rhythmDensity` 标量，按维度加权平均：  
   **intensity : style : scene : emotion = 4 : 3 : 2 : 1**  
   BPM 结果再夹紧到 **[52, 180]**。无任一 `bpmRange` 时使用默认 **116**；无密度时使用 **0.45**。

3. **调式提示 `modeHint`**  
   在合并排序后的关键词中，取**第一个**非空 `modeHint`，生成 `mapping.mode` 为 `C {modeHint}`；若皆无则 **`C major pentatonic`**。来源关键词记在 `mapping.mergeMeta.modeSourceKeyword`。

4. **Prompt 行顺序**  
   与映射优先级一致：**Style → Scene → Mood**（其余字段不变）。

### 冲突处理算例（与当前权重一致）

| 算例 | 参与词（维度） | 计算 | 结果 |
|------|----------------|------|------|
| A. BPM：快乐 vs 舒缓 | 快乐 emotion，中点 119，权 1；舒缓 intensity，中点 79，权 4 | \((119×1 + 79×4) / 5\) | **87 BPM** |
| B. rhythmDensity：激烈 vs 平静 | 激烈 intensity 0.67 权 4；平静 emotion 0.34 权 1 | \((0.67×4 + 0.34×1) / 5\) | **0.60** |
| C. 乐器过多 | 输入多个含 `instruments` 的风格/场景词 | 按上表顺序去重，超过 12 条截断 | `mergeLog` 含 `instruments: capped …` |

映射结果中的 **`mergeLog`**（字符串数组）与 **`mergeMeta`**（权重表、`modeSourceKeyword`、截断前乐器条数）为合并规则轨迹。

### 可解释输出 `fieldSources`（Phase 1）

`mapping.fieldSources` 描述**各输出字段由哪些关键词贡献**，以及是否使用固定 MVP 默认值：

| 键 | 含义 |
|----|------|
| `moodTags` / `sceneTags` / `styleTags` | `contributingKeywords`：曾提供对应数组 profile 的词；`defaulted`：无贡献时用占位标签；**`tagLineage`**：每个最终英文标签 → 引入该标签的中文关键词数组（占位标签对应 `[]`） |
| `bpm` | `contributions`：每项含 `keyword`、`dimension`、`weight`、`bpmRange`、`midpoint`；`clampApplied`；`defaulted` |
| `rhythmDensity` | 同上结构，`contributions` 含 `rhythmDensity` |
| `mode` | `contributingKeywords`、`rule`（`first_modeHint` \| `first_scaleHint` \| `style_table` \| `scene_table` \| `default`）、`defaulted` |
| `instrumentation` | `profilesTried`；`contributingKeywords`：最终列表中至少贡献过一件乐器的词；**`byInstrument`**：`[{ instrument, sourceKeyword }]` 与输出顺序一致（默认占位乐器时 `sourceKeyword` 为 `null`）；`capApplied` / `defaulted` |
| `explainNotes` | 提供过 `notes` 的词 |
| `chordProgression` | Phase 2：`rule` 为 `first_harmonyHint` \| `style_family` \| `scene_family` \| `default_mvp`；`contributingKeywords` 为命中规则的关键词（默认时为空） |
| `melodyContour` / `phraseStructure` | 仍为全局固定 MVP，`contributingKeywords: []`，`defaulted: true` |

未识别词仅出现在 API 顶层 `unrecognizedKeywords`，不进入 `fieldSources`。

## Phase 1 验收（输出稳定性）

在仓库根目录执行：

```bash
npm run verify:mapping
```

脚本 `scripts/verify_mapping_acceptance.js` 使用与 `server.js` 相同的 **`lib/keywordMerge.js`**，对下列用例做断言（**`data/keyword_profiles.json` 变更时需同步更新脚本中的期望值**）。

| # | 用例 | 断言要点 |
|---|------|-----------|
| 1 | `快乐, 草原, 现代` | 同上；`modeRule=first_modeHint`（草原）；`chordProgression` 来自先出现的风格 **现代**（`style_family`）；`mergeLog` 含 `mode:` / `chordProgression:` 行 |
| 2 | `快乐, 舒缓` | BPM 加权冲突 → **87** |
| 3 | `激烈, 平静` | `rhythmDensity=0.6`，BPM **130** |
| 4 | `happy, 草原, 虚构词ABC` | 别名 → `快乐`；`unrecognizedKeywords` 等价于无 profile 项；合并仅使用合法词 |
| 5 | `舒缓,快乐,现代` vs `现代,快乐,舒缓` | 去掉 `keywords` 后的整段 **`mapping` 深度一致**（同 multiset 重排不改变合并结果）；`keywords` 数组本身可不同 |
| 6 | `草原, 中国风` | 合并序下风格在前 → `mode=C pentatonic`，`modeSourceKeyword=中国风` |
| 7 | `爵士, 中国风`（爵士在前） | 和弦取 **爵士**；`mode` 仍取合并序首个 `modeHint` → **中国风**；`mergeLog` 含未用于和弦族的风格 |
| 8 | `中国风, 爵士`（中国风在前） | 和弦取 **中国风**；`mergeLog` 标记爵士未用于和弦族 |
| 9 | `开心, pleasure, 草原` | 别名 → 两个均映射 **快乐** 后与 `草原` 去重 → `["快乐","草原"]`；`tagLineage.happy` 含 `快乐` |
| 10 | 仅 `爵士` | `modeRule=first_scaleHint`（profile `scaleHint`）；和弦为爵士 **风格族表** |
| 11 | 仅 `教堂` | `chordRule=first_harmonyHint`（profile `harmonyHint` 数组） |

**稳定性约定：** 除 `mapping.keywords`（保留用户输入的合法词顺序）外，同一组合法关键词任意排列应得到相同的 BPM、密度、标签集合、乐器顺序、`fieldSources` 与 `mergeLog` 结构。

## 输出结构

统一输出：关键词、seed notes、mode、bpm、和弦进行（`chordProgression` 数组）、节奏密度、旋律走势、乐器组合、乐句结构、prompt 标签；以及 **`fieldSources`**、**`mergeLog` / `mergeMeta`**（含 `modeRule`、`chordRule`、`chordSourceKeyword` 等）。

---

**Phase 1（词表 → profile → 合并 → 可解释性 → 验收）已闭合。**

### 阶段 2（和声 / 调式）

和声进行、调式与风格冲突的**优先级与验收约定**见：[harmony_rules.md](./harmony_rules.md)。

- **第一步（已完成）**：`harmony_rules.md` 规则文档。  
- **第二步（已完成）**：[`lib/harmonyTables.js`](../lib/harmonyTables.js) 风格/场景表 + [`lib/keywordMerge.js`](../lib/keywordMerge.js) 中 `resolveModeFull` / `resolveChordProgressionFull`；`mergeMeta` 增加 `modeRule`、`chordRule`、`chordSourceKeyword`；`mergeLog` 增加 `harmony:` 行（多风格和弦竞争时）。  
- **第三步（已完成）**：[`server.js`](../server.js) 中 `buildPrompt` 使用 `mapping.melodyContour` 与 `mapping.mergeMeta` 生成和声脚注；`buildSectionPrompt` 接收 `mapping` 并追加 **Continuity**（BPM / mode / 和弦骨架与基座 prompt 一致）。  
- **第四步（已完成）**：`fieldSources` 中 `moodTags` / `sceneTags` / `styleTags` 增加 **`tagLineage`**（按标签溯源）；`instrumentation` 增加 **`byInstrument`**（逐件乐器溯源）。  
- **第五步（已完成）**：`scripts/seed_keyword_data.js` 中扩展 **`keywordAliases`**（英文同义词 + 中文口语近义词）；`lib/keywordMerge.js` 的 **`normalizeKeywords`** 在别名展开后 **去重**；`npm run verify:mapping` 用例 9 覆盖。  
- **第六步（已完成）**：profile 可选 **`harmonyHint`**（和弦数组）、**`scaleHint`**（调式补充文案）；`resolveModeFull` 为「全局 `modeHint` → 全局 `scaleHint` → 表 → 默认」；示例见 `爵士`（`scaleHint`）、`教堂`（`harmonyHint`）；验收用例 10–11。

**阶段 2 已闭合**（和声表、合并、Prompt、细粒度 `fieldSources`、别名、`harmonyHint`/`scaleHint` 与文档验收）。情绪层和弦微调等可另起阶段。
