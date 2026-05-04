const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const fs = require("fs/promises");
const path = require("path");
const Replicate = require("replicate");
const { execFile } = require("child_process");
const { promisify } = require("util");

dotenv.config({ override: true });

const app = express();
const PORT = process.env.PORT || 3000;
/** Replicate 上 stability-ai/stable-audio-open-1.0 常返回 404；默认用社区可用版本。 */
const DEFAULT_REPLICATE_MODEL = "stackadoc/stable-audio-open-1.0";
const execFileAsync = promisify(execFile);
const fullTrackJobs = new Map();
const DEFAULT_POLL_INTERVAL_MS = Number(process.env.REPLICATE_POLL_INTERVAL_MS || 2000);
const DEFAULT_PREDICTION_MAX_POLLS = Number(process.env.REPLICATE_MAX_POLLS || 300);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/outputs", express.static(path.join(__dirname, "outputs")));

const keywordProfiles = {
  快乐: {
    mood: ["happy", "bright", "uplifting"],
    bpmRange: [110, 128],
    contourBias: "ascending",
    rhythmDensity: 0.55,
    notes: "Prefer stepwise motion and positive energy.",
  },
  草原: {
    scene: ["grassland", "open air", "spacious"],
    modeHint: "major pentatonic",
    rhythmDensity: 0.42,
    instruments: ["flute-like lead", "plucked strings", "soft pad"],
    notes: "Longer notes near phrase endings, gentle descending cadence.",
  },
  现代: {
    style: ["modern", "light electronic", "cinematic pop"],
    bpmRange: [108, 122],
    instruments: ["light electronic drums", "soft bass", "ambient texture"],
    notes: "Blend clean electronic layers with acoustic flavor.",
  },
};

const keywordAliases = {
  happy: "快乐",
  joy: "快乐",
  grassland: "草原",
  prairie: "草原",
  modern: "现代",
};

function getReplicateToken() {
  const raw =
    process.env.REPLICATE_API_TOKEN ||
    process.env["\uFEFFREPLICATE_API_TOKEN"] ||
    process.env.REPLICATE_TOKEN ||
    "";
  return String(raw).trim();
}

function ensureThreeSeedNotes(seedNotes) {
  if (!Array.isArray(seedNotes) || seedNotes.length !== 3) {
    return ["C4", "E4", "G4"];
  }
  return seedNotes.map((note) => String(note).trim().toUpperCase());
}

function normalizeKeywords(inputKeywords) {
  let list = [];
  if (Array.isArray(inputKeywords)) list = inputKeywords;
  if (typeof inputKeywords === "string") {
    list = inputKeywords.split(",").map((x) => x.trim());
  }

  return list
    .map((k) => String(k).trim())
    .filter(Boolean)
    .map((k) => keywordAliases[k.toLowerCase()] || k);
}

function mergeKeywordConfig(keywords) {
  const validKeywords = keywords.filter((k) => keywordProfiles[k]);
  const moods = [];
  const scenes = [];
  const styles = [];
  const instruments = new Set();
  const notes = [];
  const bpmRanges = [];
  const densities = [];

  for (const keyword of validKeywords) {
    const profile = keywordProfiles[keyword];
    if (profile.mood) moods.push(...profile.mood);
    if (profile.scene) scenes.push(...profile.scene);
    if (profile.style) styles.push(...profile.style);
    if (profile.instruments) {
      for (const inst of profile.instruments) instruments.add(inst);
    }
    if (profile.notes) notes.push(`[${keyword}] ${profile.notes}`);
    if (profile.bpmRange) bpmRanges.push(profile.bpmRange);
    if (typeof profile.rhythmDensity === "number") densities.push(profile.rhythmDensity);
  }

  const mergedBpm = bpmRanges.length
    ? Math.round(
        bpmRanges.reduce((sum, [min, max]) => sum + (min + max) / 2, 0) / bpmRanges.length
      )
    : 116;

  const rhythmDensity = densities.length
    ? Number((densities.reduce((a, b) => a + b, 0) / densities.length).toFixed(2))
    : 0.45;

  return {
    keywords: validKeywords,
    moodTags: moods.length ? [...new Set(moods)] : ["balanced", "emotional"],
    sceneTags: scenes.length ? [...new Set(scenes)] : ["open", "cinematic"],
    styleTags: styles.length ? [...new Set(styles)] : ["modern instrumental"],
    bpm: mergedBpm,
    mode: "C major pentatonic",
    chordProgression: ["C", "G", "Am", "F"],
    rhythmDensity,
    melodyContour: "gentle_up_down",
    instrumentation: [...instruments].length
      ? [...instruments]
      : ["flute-like lead", "soft pad", "light electronic drums"],
    phraseStructure: "A4+A4",
    explainNotes: notes,
  };
}

function rhythmDensityToText(value) {
  if (value < 0.4) return "low density with notable breathing space";
  if (value < 0.6) return "medium-low density with breathing space";
  return "medium density and more movement";
}

function buildPrompt(mapping, seedNotes, duration) {
  return `Generate a ${duration}s instrumental music clip.

Mood: ${mapping.moodTags.join(", ")}.
Style: ${mapping.styleTags.join(", ")}.
Scene: ${mapping.sceneTags.join(", ")}.

Tempo: ${mapping.bpm} BPM.
Scale/Mode: ${mapping.mode}.
Harmony: ${mapping.chordProgression.join(" - ")}.
Rhythm density: ${rhythmDensityToText(mapping.rhythmDensity)}.
Melodic contour: gentle up-and-down, phrase-end slight descending.

Instrumentation: ${mapping.instrumentation.join(", ")}.
Melodic seed notes (must be recognizable near the beginning): ${seedNotes.join(" ")}.
Structure: ${mapping.phraseStructure}.
Overall mix: clean, balanced, wide stereo, no vocals.

Make it coherent, catchy, and emotionally aligned with the mood and scene.`;
}

function buildMelodyPreview(seedNotes) {
  return [
    { pitch: seedNotes[0], duration: "q", bar: 1, beat: 1 },
    { pitch: seedNotes[1], duration: "q", bar: 1, beat: 2 },
    { pitch: seedNotes[2], duration: "q", bar: 1, beat: 3 },
    { pitch: "A4", duration: "q", bar: 1, beat: 4 },
    { pitch: "G4", duration: "h", bar: 2, beat: 1 },
    { pitch: "E4", duration: "h", bar: 2, beat: 3 },
  ];
}

/** Stable Audio Open on Replicate uses seconds_total, not duration. */
function isStableAudioOpenModel(model) {
  if (!model) return false;
  const m = String(model).toLowerCase();
  return m.includes("stable-audio-open") || m.includes("stable_audio_open");
}

function clampSecondsTotal(seconds) {
  const n = Math.round(Number(seconds));
  if (Number.isNaN(n)) return 25;
  return Math.max(1, Math.min(47, n));
}

function buildReplicateModelInput(model, { prompt, duration, seed, output_format, inputOverrides = {} }) {
  if (isStableAudioOpenModel(model)) {
    const secondsTotal = clampSecondsTotal(duration);
    const seedNum = Number(seed);
    const defaultSteps = Number.isFinite(Number(process.env.REPLICATE_STEPS))
      ? Math.max(20, Math.min(120, Math.floor(Number(process.env.REPLICATE_STEPS))))
      : 60;
    return {
      prompt,
      seconds_start: 0,
      seconds_total: secondsTotal,
      seed: Number.isFinite(seedNum) ? Math.floor(seedNum) : 1234,
      steps: defaultSteps,
      cfg_scale: 6,
      sigma_max: 500,
      sigma_min: 0.03,
      batch_size: 1,
      sampler_type: "dpmpp-3m-sde",
      negative_prompt: "",
      init_noise_level: 1,
      ...inputOverrides,
    };
  }

  return {
    prompt,
    duration: clampSecondsTotal(duration),
    seed: Number.isFinite(Number(seed)) ? Math.floor(Number(seed)) : 1234,
    output_format: output_format || "mp3",
    ...inputOverrides,
  };
}

function parseReplicateModelRef(modelRef) {
  const ref = String(modelRef || "").trim();
  const idx = ref.indexOf(":");
  if (idx === -1) {
    return { model: ref, version: null };
  }
  const ownerAndName = ref.slice(0, idx).trim();
  const version = ref.slice(idx + 1).trim();
  if (!ownerAndName || !version) {
    return { model: ref, version: null };
  }
  return { model: ownerAndName, version };
}

async function startPrediction({
  token,
  model,
  prompt,
  duration,
  seed,
  output_format = "mp3",
  inputOverrides = {},
}) {
  const replicate = new Replicate({ auth: token });
  const parsedRef = parseReplicateModelRef(model);
  const modelInput = buildReplicateModelInput(model, {
    prompt,
    duration,
    seed,
    output_format,
    inputOverrides,
  });
  const payload = parsedRef.version
    ? { version: parsedRef.version, input: modelInput }
    : { model: parsedRef.model, input: modelInput };
  const prediction = await replicate.predictions.create(payload);
  return { prediction, modelInput, parsedRef };
}

async function waitForPrediction({
  token,
  predictionId,
  maxPolls = DEFAULT_PREDICTION_MAX_POLLS,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
}) {
  const replicate = new Replicate({ auth: token });
  for (let i = 0; i < maxPolls; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    const prediction = await replicate.predictions.get(predictionId);
    if (prediction.status === "succeeded") {
      const audioUrl = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
      if (!audioUrl) throw new Error(`Prediction ${predictionId} succeeded but no output URL.`);
      return { status: "succeeded", audioUrl };
    }
    if (prediction.status === "failed" || prediction.status === "canceled") {
      throw new Error(prediction.error || `Prediction ${predictionId} failed.`);
    }
  }
  throw new Error(
    `Prediction ${predictionId} timed out after ${maxPolls} polls (${Math.round(
      (maxPolls * pollIntervalMs) / 1000
    )}s).`
  );
}

async function downloadFileToPath(url, filePath) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to download audio: HTTP ${response.status}`);
  const arrayBuffer = await response.arrayBuffer();
  await fs.writeFile(filePath, Buffer.from(arrayBuffer));
}

async function ensureFfmpegAvailable() {
  const ffmpegCmd = String(process.env.FFMPEG_PATH || "").trim() || "ffmpeg";
  try {
    await execFileAsync(ffmpegCmd, ["-version"]);
    return { ok: true, ffmpegCmd };
  } catch (error) {
    return {
      ok: false,
      ffmpegCmd,
      reason: error?.message || String(error),
    };
  }
}

async function trimAudioWithFfmpeg(inputPath, outputPath, durationSeconds) {
  const ffmpegCmd = String(process.env.FFMPEG_PATH || "").trim() || "ffmpeg";
  const duration = Math.max(1, Math.round(Number(durationSeconds)));
  await execFileAsync(ffmpegCmd, [
    "-y",
    "-i",
    inputPath,
    "-t",
    String(duration),
    "-af",
    "atrim=0:" + duration + ",asetpts=N/SR/TB",
    "-c:a",
    "pcm_s16le",
    outputPath,
  ]);
}

function buildSectionPrompt(basePrompt, sectionName) {
  const sectionHints = {
    intro: "Section role: Intro. Keep it sparse, atmospheric, and gently establishing motif.",
    a: "Section role: Main A. Present the main motif clearly with moderate energy.",
    b: "Section role: Variation B. Add slight rhythmic variation and texture layers.",
    outro: "Section role: Outro. Resolve softly and reduce density near the end.",
  };
  return `${basePrompt}\n\n${sectionHints[sectionName] || ""}`;
}

async function runPythonMerge(inputPaths, outputPath) {
  const scriptPath = path.join(__dirname, "scripts", "merge_four_segments.py");
  const pythonCmd = String(process.env.PYTHON_PATH || "").trim() || "python";
  await execFileAsync(pythonCmd, [scriptPath, ...inputPaths, outputPath], {
    cwd: __dirname,
    maxBuffer: 20 * 1024 * 1024,
  });
}

function createTrackJob() {
  const id = `track_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const job = {
    id,
    status: "queued",
    progress: 0,
    createdAt: new Date().toISOString(),
    segmentResults: [],
    outputUrl: null,
    error: null,
    durationNotice: null,
  };
  fullTrackJobs.set(id, job);
  return job;
}

async function runFullTrackJob(job, payload) {
  const token = getReplicateToken();
  const envModel = String(process.env.REPLICATE_MODEL || "").trim();
  const model = String(payload.model || "").trim() || envModel || DEFAULT_REPLICATE_MODEL;
  const seedBase = Number.isFinite(Number(payload.seed)) ? Math.floor(Number(payload.seed)) : 1234;
  const keywords = normalizeKeywords(payload.keywords);
  const seedNotes = ensureThreeSeedNotes(payload.seedNotes);
  const mapping = mergeKeywordConfig(keywords);
  const totalDuration = Math.max(60, Math.min(180, Number(payload.totalDuration) || 90));
  const plan = [
    { name: "intro", ratio: 0.2 },
    { name: "a", ratio: 0.3 },
    { name: "b", ratio: 0.3 },
    { name: "outro", ratio: 0.2 },
  ];
  const firstThree = plan.slice(0, 3).map((seg) => Math.max(8, Math.round(totalDuration * seg.ratio)));
  const durations = [...firstThree, Math.max(8, totalDuration - firstThree.reduce((s, n) => s + n, 0))];

  const outputsDir = path.join(__dirname, "outputs");
  await fs.mkdir(outputsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jobDir = path.join(outputsDir, `${stamp}_${job.id}`);
  await fs.mkdir(jobDir, { recursive: true });

  job.status = "generating";
  job.progress = 5;
  const localSegmentFiles = [];

  for (let i = 0; i < plan.length; i += 1) {
    const section = plan[i];
    const sectionDuration = durations[i];
    const prompt = buildSectionPrompt(buildPrompt(mapping, seedNotes, sectionDuration), section.name);
    const seed = seedBase + i;
    let predictionInfo;
    let result;
    let lastError = null;
    const attempts = [
      { duration: sectionDuration, inputOverrides: {} },
      {
        duration: Math.max(8, sectionDuration - 4),
        inputOverrides: isStableAudioOpenModel(model) ? { steps: 40 } : {},
      },
    ];
    for (let attempt = 0; attempt < attempts.length; attempt += 1) {
      try {
        predictionInfo = await startPrediction({
          token,
          model,
          prompt,
          duration: attempts[attempt].duration,
          seed,
          output_format: "wav",
          inputOverrides: attempts[attempt].inputOverrides,
        });
        result = await waitForPrediction({
          token,
          predictionId: predictionInfo.prediction.id,
          maxPolls: DEFAULT_PREDICTION_MAX_POLLS,
          pollIntervalMs: DEFAULT_POLL_INTERVAL_MS,
        });
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!result || !predictionInfo) {
      throw lastError || new Error("Full-track segment generation failed.");
    }

    const rawSegmentFileName = `${String(i + 1).padStart(2, "0")}_${section.name}_raw.wav`;
    const rawLocalPath = path.join(jobDir, rawSegmentFileName);
    await downloadFileToPath(result.audioUrl, rawLocalPath);
    const segmentFileName = `${String(i + 1).padStart(2, "0")}_${section.name}.wav`;
    const localPath = path.join(jobDir, segmentFileName);
    const ffmpegCheck = await ensureFfmpegAvailable();
    if (ffmpegCheck.ok) {
      await trimAudioWithFfmpeg(rawLocalPath, localPath, sectionDuration);
      await fs.unlink(rawLocalPath).catch(() => {});
    } else {
      await fs.rename(rawLocalPath, localPath).catch(async () => {
        await fs.copyFile(rawLocalPath, localPath);
        await fs.unlink(rawLocalPath).catch(() => {});
      });
    }
    localSegmentFiles.push(localPath);
    job.segmentResults.push({
      section: section.name,
      duration: sectionDuration,
      predictionId: predictionInfo.prediction.id,
      audioUrl: result.audioUrl,
      localFile: `/outputs/${path.basename(jobDir)}/${segmentFileName}`,
      request: { model, parsedRef: predictionInfo.parsedRef, modelInput: predictionInfo.modelInput, seed },
    });
    job.progress = 15 + Math.round(((i + 1) / plan.length) * 55);
  }

  job.progress = 75;
  const mergedName = `full_track_${stamp}.wav`;
  const mergedPath = path.join(jobDir, mergedName);
  try {
    await runPythonMerge(localSegmentFiles, mergedPath);
    job.outputUrl = `/outputs/${path.basename(jobDir)}/${mergedName}`;
    job.status = "succeeded";
    job.progress = 100;
    job.error = null;
    job.durationNotice = null;
  } catch (error) {
    job.status = "failed";
    job.progress = 100;
    job.error = `Python merge failed: ${error?.message || String(error)}. Install: pip install -r requirements.txt; set PYTHON_PATH if python is not on PATH.`;
  }

  const manifest = {
    id: job.id,
    createdAt: job.createdAt,
    mapping,
    seedNotes,
    keywords,
    totalDuration,
    model,
    status: job.status,
    progress: job.progress,
    outputUrl: job.outputUrl,
    segmentResults: job.segmentResults,
    note: job.error || null,
    stitchMode: "librosa_pydub_overlap",
  };
  await fs.writeFile(path.join(jobDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf-8");
}

app.post("/api/mapping", (req, res) => {
  const keywords = normalizeKeywords(req.body.keywords);
  const seedNotes = ensureThreeSeedNotes(req.body.seedNotes);
  const mapping = mergeKeywordConfig(keywords);
  const duration = Number(req.body.duration) || 25;
  const prompt = buildPrompt(mapping, seedNotes, duration);

  res.json({
    mapping,
    seedNotes,
    duration,
    prompt,
    melodyPreview: buildMelodyPreview(seedNotes),
  });
});

app.post("/api/generate", async (req, res) => {
  const token = getReplicateToken();
  if (!token) {
    return res.status(400).json({
      error: "REPLICATE_API_TOKEN is missing. Add it in .env before generation.",
    });
  }

  const {
    prompt,
    duration = 25,
    seed = 1234,
    metadata = {},
    output_format = "mp3",
    model: bodyModelRaw,
  } = req.body;

  const bodyModel =
    bodyModelRaw !== undefined && bodyModelRaw !== null
      ? String(bodyModelRaw).trim()
      : "";
  const envModel = String(process.env.REPLICATE_MODEL || "").trim();
  const model = bodyModel || envModel || DEFAULT_REPLICATE_MODEL;

  if (!prompt) {
    return res.status(400).json({ error: "Prompt is required." });
  }

  try {
    const { prediction, modelInput, parsedRef } = await startPrediction({
      token,
      model,
      prompt,
      duration,
      seed,
      output_format,
    });

    const jobRecord = {
      createdAt: new Date().toISOString(),
      metadata,
      request: {
        prompt,
        duration,
        seed,
        output_format,
        model,
        parsedModelRef: parsedRef,
        modelInput,
      },
      predictionId: prediction.id,
    };

    const outputsDir = path.join(__dirname, "outputs");
    await fs.mkdir(outputsDir, { recursive: true });
    await fs.writeFile(
      path.join(outputsDir, `${prediction.id}.json`),
      JSON.stringify(jobRecord, null, 2),
      "utf-8"
    );

    return res.json({ jobId: prediction.id, status: prediction.status });
  } catch (error) {
    const detail = error?.message || String(error);
    return res.status(500).json({
      error: "Failed to start generation request.",
      detail,
    });
  }
});

app.post("/api/generate-full", async (req, res) => {
  const token = getReplicateToken();
  if (!token) {
    return res.status(400).json({
      error: "REPLICATE_API_TOKEN is missing. Add it in .env before generation.",
    });
  }

  const job = createTrackJob();
  runFullTrackJob(job, req.body).catch((error) => {
    job.status = "failed";
    job.error = error?.message || String(error);
    job.progress = 100;
  });

  return res.json({
    trackJobId: job.id,
    status: job.status,
  });
});

app.get("/api/generate-full/:trackJobId", (req, res) => {
  const job = fullTrackJobs.get(req.params.trackJobId);
  if (!job) {
    return res.status(404).json({ error: "Track job not found." });
  }
  return res.json(job);
});

app.get("/api/generate/:jobId", async (req, res) => {
  const token = getReplicateToken();
  if (!token) {
    return res.status(400).json({
      error: "REPLICATE_API_TOKEN is missing. Add it in .env before polling status.",
    });
  }

  try {
    const replicate = new Replicate({ auth: token });
    const prediction = await replicate.predictions.get(req.params.jobId);

    const output = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
    return res.json({
      status: prediction.status,
      audioUrl: output || null,
      error: prediction.error || null,
    });
  } catch (error) {
    return res.status(500).json({
      error: "Failed to fetch prediction status.",
      detail: error.message,
    });
  }
});

app.listen(PORT, () => {
  console.log(`Music Generator server running at http://localhost:${PORT}`);
  console.log(`Replicate token loaded: ${getReplicateToken() ? "yes" : "no"}`);
});

app.get("/api/debug-env", (_req, res) => {
  const hasToken = Boolean(getReplicateToken());
  const envTokenLikeKeys = Object.keys(process.env).filter((key) =>
    key.toUpperCase().includes("REPLICATE")
  );
  const envModel = String(process.env.REPLICATE_MODEL || "").trim();
  ensureFfmpegAvailable().then((ffmpegCheck) => {
    res.json({
      debugApiVersion: 3,
      hasToken,
      envTokenLikeKeys,
      envModel: envModel || null,
      defaultModel: DEFAULT_REPLICATE_MODEL,
      effectiveModelIfNoBody: envModel || DEFAULT_REPLICATE_MODEL,
      ffmpegPath: String(process.env.FFMPEG_PATH || "").trim() || null,
      hasFfmpeg: ffmpegCheck.ok,
      ffmpegReason: ffmpegCheck.ok ? null : ffmpegCheck.reason,
    });
  });
});
