const dom = {
  keywords: document.getElementById("keywords"),
  seedNotes: document.getElementById("seedNotes"),
  mappingOutput: document.getElementById("mappingOutput"),
  promptOutput: document.getElementById("promptOutput"),
  status: document.getElementById("status"),
  error: document.getElementById("error"),
  player: document.getElementById("player"),
  downloadLink: document.getElementById("downloadLink"),
  btnMapping: document.getElementById("btnMapping"),
  btnGenerate: document.getElementById("btnGenerate"),
  btnGenerateFull: document.getElementById("btnGenerateFull"),
  fullTrackOutput: document.getElementById("fullTrackOutput"),
};

let latestPrompt = "";
let latestMapping = null;
let latestSeedNotes = [];

const MAX_POLL_COUNT = 45;
const POLL_INTERVAL_MS = 2000;
const MAX_FULL_TRACK_POLL_COUNT = 600;
/** 短音频生成时长（秒）；已移除 UI 输入，固定为 25 */
const DEFAULT_CLIP_DURATION = 25;

function setStatus(text) {
  dom.status.textContent = text;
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

async function generateMapping() {
  setError("");
  setStatus("mapping");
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
  setStatus("mapped");
}

async function waitForResult(jobId) {
  for (let i = 0; i < MAX_POLL_COUNT; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    const response = await fetch(`/api/generate/${jobId}`);
    const data = await response.json();
    if (!response.ok) {
      const parts = [data.error, data.detail].filter(Boolean);
      throw new Error(parts.length ? parts.join(" — ") : "获取任务状态失败");
    }
    setStatus(data.status);

    if (data.status === "succeeded") {
      if (!data.audioUrl) {
        throw new Error("任务完成但音频链接为空");
      }
      return data.audioUrl;
    }
    if (data.status === "failed" || data.status === "canceled") {
      throw new Error(data.error || "生成失败");
    }
  }
  throw new Error("轮询超时，请重试");
}

async function generateMusic() {
  setError("");
  dom.btnGenerate.disabled = true;
  try {
    if (!latestPrompt) {
      await generateMapping();
    }

    setStatus("queued");
    const keywords = parseKeywords();
    const duration = DEFAULT_CLIP_DURATION;
    const seed = 1234;

    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: latestPrompt,
        duration,
        seed,
        metadata: {
          keywords,
          seedNotes: latestSeedNotes,
          mapping: latestMapping,
        },
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      const parts = [data.error, data.detail].filter(Boolean);
      throw new Error(parts.length ? parts.join(" — ") : "提交任务失败");
    }

    setStatus("generating");
    const audioUrl = await waitForResult(data.jobId);
    dom.player.src = audioUrl;
    dom.downloadLink.href = audioUrl;
    dom.downloadLink.textContent = "下载音频";
    lockDownload(false);
    setStatus("succeeded");
  } catch (error) {
    setStatus("failed");
    setError(error.message);
  } finally {
    dom.btnGenerate.disabled = false;
  }
}

async function pollFullTrack(trackJobId) {
  for (let i = 0; i < MAX_FULL_TRACK_POLL_COUNT; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    const response = await fetch(`/api/generate-full/${trackJobId}`);
    const data = await response.json();
    if (!response.ok) {
      const parts = [data.error, data.detail].filter(Boolean);
      throw new Error(parts.length ? parts.join(" — ") : "完整曲目任务状态获取失败");
    }
    setStatus(`full:${data.status}:${data.progress}%`);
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
  try {
    if (!latestPrompt) {
      await generateMapping();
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

    setStatus("full:queued");
    const finalJob = await pollFullTrack(data.trackJobId);
    if (finalJob.outputUrl) {
      dom.player.src = finalJob.outputUrl;
      dom.downloadLink.href = finalJob.outputUrl;
      dom.downloadLink.textContent = "下载完整曲目";
      lockDownload(false);
    }
    if (finalJob.status === "failed") {
      setError(finalJob.error || "完整曲目失败（常见：Python 依赖未安装或合并脚本报错）。");
    } else if (finalJob.status === "partial") {
      setError(finalJob.error || "分段已生成，但未完成后续处理。");
    } else {
      setStatus("full:succeeded");
      setError(finalJob.durationNotice ? `[提示] ${finalJob.durationNotice}` : "");
    }
  } catch (error) {
    setStatus("full:failed");
    setError(error.message);
  } finally {
    dom.btnGenerateFull.disabled = false;
  }
}

dom.btnMapping.addEventListener("click", async () => {
  try {
    await generateMapping();
  } catch (error) {
    setStatus("failed");
    setError(error.message);
  }
});

dom.btnGenerate.addEventListener("click", generateMusic);
dom.btnGenerateFull.addEventListener("click", generateFullTrack);

lockDownload(true);
setStatus("idle");
