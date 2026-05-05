# AI Music Generator MVP

关键词与起始三音驱动的 AI 音乐生成最小实现版本：

- 输入：关键词（首屏默认为空，可点选词表或手输；词表见 `docs/keyword_taxonomy.md`，服务端从 `data/keyword_profiles.json` 加载）+ 起始三音（默认 `C4 E4 G4`）
- 处理：映射到音乐参数并组装 Stable Audio prompt
- 输出：20-30 秒音频（通过 Replicate 生成）

## 1. 环境要求

- Node.js 18+
- Replicate 账号与 API Token
- ffmpeg（用于每段云端下载后的时长裁剪）
  - 若系统 PATH 未配置，可在 `.env` 设置 `FFMPEG_PATH`（Windows 示例：`D:/tools/ffmpeg/bin/ffmpeg.exe`）
- Python 3.10+（用于四段合并：`scripts/merge_four_segments.py`）
  - 安装依赖：`pip install -r requirements.txt`
  - 若命令行中 `python` 不可用，可在 `.env` 设置 `PYTHON_PATH` 指向解释器

## 2. 安装与启动

```bash
npm install
```

复制环境变量模板并填写：

```bash
copy .env.example .env
```

启动服务：

```bash
npm run dev
```

Phase 1 映射验收（无需 Replicate）：

```bash
npm run verify:mapping
```

浏览器访问：`http://localhost:3000`

排障：在浏览器打开 `http://localhost:3000/api/debug-env` 可查看 `REPLICATE_MODEL`、ffmpeg 等是否已从 `.env` 加载（不返回 token 明文）。`debugApiVersion` 为 `3` 表示当前服务版本较新。

## 3. 最小演示流程

1. 在第一步输入关键词（或点词表 chip）与起始三音。
2. 点击 **「下一步：生成参数」** 生成 mapping 与 prompt 并进入第二步预览。
3. 第二步点击「下一步」进入第三步，再点击 **一键生成完整曲目**。
4. 任务成功后，在播放器试听并通过下载链接保存音频。
5. 完整曲目：云端依次生成 Intro/A/B/Outro 四段 WAV，本地 **Python**（`scripts/merge_four_segments.py`）用 librosa / pydub 拼接；参数与验收见 **`docs/merge_pipeline.md`**。本地回归：`python scripts/test_merge_four_segments.py`。

## 4. 项目结构

- `server.js`: 后端 API、prompt 组装、Replicate 调用
- `lib/keywordMerge.js`: 关键词规范化与合并（供服务与 `npm run verify:mapping` 共用）
- `lib/harmonyTables.js`: 阶段 2 风格/场景默认调式与和弦族表（见 `docs/harmony_rules.md`）
- `public/index.html`: 单页 UI
- `public/app.js`: 前端交互逻辑（映射、生成、轮询、播放下载）
- `public/styles.css`: 页面样式
- `outputs/`: 生成任务 metadata 与音频输出
- `scripts/merge_four_segments.py`: 四段拼接（librosa + numpy + pydub）；`scripts/test_merge_four_segments.py` 无网回归
- `docs/`: 规划与规格文档（含 `mapping_spec.md`、`harmony_rules.md`、`merge_pipeline.md` 拼接与验收）
- `data/keyword_profiles.json`、`data/keyword_aliases.json`: 关键词 profile 与别名（含中英文近义词；`node scripts/seed_keyword_data.js` 批量写出；规范化后同规范词会去重）
- `scripts/seed_keyword_data.js`: 根据词表生成上述 JSON

## 5. 当前实现范围（MVP）

- 已完成（Phase 1 词表 / 合并 / 可解释性 / 验收）：
  - 关键词参数映射（`docs/keyword_taxonomy.md` + `data/*.json`；合并逻辑在 `lib/keywordMerge.js`）
  - 合并权重、`fieldSources`、`mergeLog`；规格与算例见 `docs/mapping_spec.md`；`npm run verify:mapping` 锁定回归
  - Phase 2（已闭合）：`harmonyTables` + `merge`（`modeHint`/`scaleHint`、`harmonyHint`、风格/场景表）；`fieldSources`（`tagLineage`、`byInstrument`）；`buildPrompt` / `buildSectionPrompt`；别名与 **`normalizeKeywords` 去重**；见 `docs/mapping_spec.md`、`docs/harmony_rules.md`
  - 起始三音输入与旋律预览占位
  - prompt 自动生成与展示
  - Replicate 异步任务创建与状态轮询
  - 完整曲目：四段云端生成 + ffmpeg 逐段裁剪 + Python（librosa/pydub）智能重叠拼接；小节网格吸附、chroma 半音对齐、可配置重叠/能量阈值、失败时回退微交叉拼接（见 `docs/merge_pipeline.md`）
- 未完成 / 可增强：
  - 更重的频谱包络匹配、时间伸缩对齐 BPM
  - 高级冲突优化和后期混音

## 6. 常见问题

- `REPLICATE_API_TOKEN is missing`：
  - 未设置 `.env` 或 token 无效。
- `Failed to start generation request` 且 `detail` 含 422/unknown field：
  - 不同模型输入字段不同。`stackadoc/stable-audio-open-1.0` 使用 `seconds_total`（本仓库已自动映射 UI 中的“时长”）；不要使用错误的 `duration`/`output_format` 组合。
- `404 Not Found` 且 URL 含 `stability-ai/stable-audio-open-1.0`：
  - 该路径在 Replicate 上可能不存在或对你不可用。请在 `.env` 中设置可用的模型（如 `stackadoc/stable-audio-open-1.0` 或带版本号的完整 slug），并确认服务从项目根目录启动以便加载 `.env`。
- 生成超时：
  - 网络波动或模型队列拥堵，重试即可。
- 任务成功但无 `audioUrl`：
  - 模型返回结构变化，需根据返回数据字段适配。
