# Keyword taxonomy (Phase 1 — Todo 1)

This document fixes **tag dimensions** and a **first batch** of Chinese keywords per dimension (10–20 each).  
Implementation (profiles, merge rules, `fieldSources`) is **not** part of this todo; it only defines the vocabulary and structure for later todos.

---

## 1. Tag dimensions (four layers)

| ID | Dimension (EN) | Dimension (ZH) | Role in mapping |
|----|------------------|------------------|------------------|
| D1 | Emotion | 情绪 | Mood words, valence, energy in feeling |
| D2 | Scene / imagery | 场景 / 画面 | Spatial, temporal, environmental imagery |
| D3 | Style / culture | 风格 / 文化 | Genre, tradition, production idiom |
| D4 | Intensity / tempo tendency | 强度 / 速度倾向 | How fast, dense, or “heavy” the music should feel |

A user phrase may mix several dimensions (e.g. `快乐` + `草原` + `中国风` + `舒缓`). Later rules will merge profiles; this file only lists **allowed first-batch keywords** per dimension.

---

## 2. First-batch keyword lists (Chinese)

### D1 — Emotion (情绪) — 16 terms

快乐，悲伤，平静，激动，紧张，浪漫，神秘，怀旧，希望，孤独，庄严，俏皮，忧郁，温暖，冷峻，史诗感

### D2 — Scene / imagery (场景 / 画面) — 16 terms

草原，城市，夜晚，雨天，海边，森林，沙漠，雪山，节日，校园，太空，咖啡厅，公路，山谷，古堡，田园

### D3 — Style / culture (风格 / 文化) — 16 terms

中国风，古风，爵士，电子，古典，民谣，摇滚，蓝调，流行，民族，日系，拉丁，教堂，赛博朋克，电影感，新世纪

### D4 — Intensity / tempo tendency (强度 / 速度倾向) — 15 terms

轻快，舒缓，强烈，轻柔，激烈，慢板，快板，渐强，静谧，动感，厚重，空灵，紧凑，自由，规整

---

## 3. Notes for later todos (not implemented here)

- **Overlap across dimensions:** Some words could fit two layers (e.g. `静谧` as emotion or intensity). For implementation, pick **one primary dimension** per token in `keywordProfiles` and optionally add `secondaryTags` later.
- **Existing MVP words:** `快乐` (D1), `草原` (D2), `现代` (D3) remain valid; `现代` can be treated as D3 “production / era style” alongside the list above.
- **Implementation (Phase 2 done):** Canonical profiles and optional `harmonyHint` / `scaleHint` / `modeHint` live in `data/keyword_profiles.json` (source: `scripts/seed_keyword_data.js`). Near-synonyms and English aliases → `data/keyword_aliases.json`. Merge and harmony rules: [mapping_spec.md](./mapping_spec.md), [harmony_rules.md](./harmony_rules.md).

---

## 4. How to verify this todo (English)

1. **Dimension completeness:** Open this file and confirm there are **exactly four** documented dimensions (D1–D4), each with a clear English + Chinese name and a one-line role description.
2. **Batch size:** Count keywords in each list; each list must contain **at least 10 and at most 20** Chinese terms (D1: 16, D2: 16, D3: 16, D4: 15 — all within range).
3. **No duplicates inside one list:** Scan each list; the same Chinese character sequence should not appear twice in the same dimension.
4. **Cross-list sanity (manual):** Spot-check that obvious genre words sit under D3, obvious place/time words under D2, and pure feeling words under D1; adjust if you disagree before coding profiles.
5. **Traceability to next phase:** For any keyword you plan to support in code, it should appear in **exactly one** primary dimension here (or you add an explicit note if you intentionally place it in two dimensions later).

If all five checks pass, **Todo 1 is done**; proceed to Todo 2 (define per-keyword `keywordProfiles` fields for each new term).
