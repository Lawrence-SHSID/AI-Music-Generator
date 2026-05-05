# 四段拼接管线（阶段 3）

## 概述

[`scripts/merge_four_segments.py`](../scripts/merge_four_segments.py) 在本地将四段 WAV（Intro / A / B / Outro）合并为整轨：节拍与小节网格、chroma 半音对齐、对数交叉淡化与能量匹配。服务端通过 `runPythonMerge` 调用该脚本。

## 验收标准

1. **回归脚本通过**（不依赖 Replicate）  
   ```bash
   python scripts/test_merge_four_segments.py
   ```  
   应输出 `OK` 并退出码 0；生成临时 WAV，校验 stderr 中含 `merge_meta` JSON，且输出文件时长与样本合法。

2. **主脚本 CLI**  
   ```bash
   python scripts/merge_four_segments.py a.wav b.wav c.wav d.wav out.wav --overlap-sec 2.5
   ```  
   成功导出 `out.wav`，stderr 最后一行仍为单行 JSON：`{"merge_meta": {...}}`。

3. **失败回退**  
   若主流程（beat/chroma/crossfade）抛错，脚本会回退为「微交叉拼接」并仍写出 `out.wav`；stderr 会出现 `merge_log` 事件 `fallback_concat`，便于排查。

4. **环境变量（可选）**  
   与 CLI 二选一；CLI 优先。未设置时使用脚本内默认值。

| 变量 | 含义 | 默认 |
|------|------|------|
| `MERGE_OVERLAP_SEC` | 交叉淡化时长（秒） | `3.0` |
| `MERGE_MICRO_MS` | 重叠块两侧微淡化（毫秒） | `50` |
| `MERGE_ENERGY_RATIO` | 下一段 RMS 高于前段尾部该倍数时衰减 | `1.15` |
| `MERGE_CHROMA_MAX_SEMI` | chroma 对齐最大半音移位 | `3` |

## 行为摘要

- **节拍**：四段 BPM 中位数定义小节长；在尾部 25% 窗口内吸附 downbeat 切割点。  
- **调性**：CQT 平均 chroma 点积 + 循环移位，整段 `pitch_shift`（限幅）。  
- **过渡**：对数淡入淡出交叉 + 微淡化；能量门控缩放下一段开头。  
- **日志**：结构化 JSON 行写入 stderr（`merge_meta`、`merge_log`），勿与 stdout 混用。

## 与前端/任务的关系

完整曲目任务在 `server.js` 中在四段都落盘后再调用 Python；拼接失败时任务标记失败并带错误信息。设置上述环境变量后需重启 Node 进程以生效。
