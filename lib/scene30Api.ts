import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface ExpressionInput {
  id: string;
  expression: string;
  koreanMeaning: string;
  movie: string;
}

export interface SceneInput {
  place: string;
  characters: string;
  situation: string;
  style: string;
  styleNotes?: string;
}

export interface BeatInput {
  id: 'hook' | 'problem' | 'turn' | 'close';
  label: string;
  timeRange: string;
  startSec: number;
  endSec: number;
  sceneDescription: string;
  lines: Array<{ id: string; speaker: string; text: string; emotion?: string }>;
  expressionsUsed: string[];
  moviesUsed: string[];
}

const BEAT_META_MAP: Record<
  'hook' | 'problem' | 'turn' | 'close',
  { label: string; timeRange: string; startSec: number; endSec: number }
> = {
  hook: { label: 'Hook', timeRange: '0–7s', startSec: 0, endSec: 7 },
  problem: { label: 'Problem', timeRange: '7–15s', startSec: 7, endSec: 15 },
  turn: { label: 'Turn', timeRange: '15–23s', startSec: 15, endSec: 23 },
  close: { label: 'Close', timeRange: '23–30s', startSec: 23, endSec: 30 },
};

const ttsCache = new Map<string, { audioBase64: string; durationSec: number }>();
const planCache = new Map<string, Record<string, unknown>>();

function resolveServerApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

function getAiClient(): GoogleGenAI {
  const apiKey = resolveServerApiKey();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Vercel Settings > Environment Variables (Production & Preview), then Redeploy the project.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getInteractionsClient(): GoogleGenAI {
  const apiKey = resolveServerApiKey();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Vercel Settings > Environment Variables (Production & Preview), then Redeploy the project.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, retries = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('NOT_FOUND') ||
        msg.includes('INVALID_ARGUMENT') ||
        msg.includes('GEMINI_API_KEY is not configured')
      ) {
        throw err;
      }
      if (i < retries) {
        const isRateLimit =
          msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
        const delayMs = isRateLimit ? 2200 * (i + 1) : 700 * Math.pow(2, i);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

export function getFriendlyError(err: unknown): {
  status: number;
  message: string;
} {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY is not configured')) {
    return { status: 500, message: msg };
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 400,
      message:
        'Gemini API key is missing or invalid. Please verify GEMINI_API_KEY in your server environment variables.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message:
        'Rate limit reached for the Gemini API. Please wait a moment and try again.',
    };
  }
  return { status: 500, message: msg || 'Unexpected server error.' };
}

function buildWavFromPcm(
  pcmData: Buffer,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmData.length, 40);
  return Buffer.concat([header, pcmData]);
}

function extractPcmFromWav(wavBuffer: Buffer): {
  pcm: Buffer;
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
} {
  const numChannels =
    wavBuffer.length >= 24 ? wavBuffer.readUInt16LE(22) || 1 : 1;
  const sampleRate =
    wavBuffer.length >= 28 ? wavBuffer.readUInt32LE(24) || 24000 : 24000;
  const bitsPerSample =
    wavBuffer.length >= 36 ? wavBuffer.readUInt16LE(34) || 16 : 16;

  let offset = 12;
  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      const start = offset + 8;
      const end = Math.min(wavBuffer.length, start + chunkSize);
      return {
        pcm: wavBuffer.subarray(start, end),
        sampleRate,
        numChannels,
        bitsPerSample,
      };
    }
    offset += 8 + chunkSize;
  }
  return {
    pcm: wavBuffer.subarray(Math.min(44, wavBuffer.length)),
    sampleRate,
    numChannels,
    bitsPerSample,
  };
}

function parseWavDurationSec(wavBuffer: Buffer): number {
  try {
    if (wavBuffer.length < 44) return 2.5;
    const byteRate = wavBuffer.readUInt32LE(28) || 48000;
    let offset = 12;
    while (offset + 8 <= wavBuffer.length) {
      const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
      const chunkSize = wavBuffer.readUInt32LE(offset + 4);
      if (chunkId === 'data') {
        const dur = chunkSize / byteRate;
        return Math.max(0.4, Math.min(120, Number(dur.toFixed(2))));
      }
      offset += 8 + chunkSize;
    }
    return Math.max(
      0.8,
      Number(((wavBuffer.length - 44) / byteRate).toFixed(2))
    );
  } catch {
    return 2.5;
  }
}

function applyEdgeFadePcm(pcm: Buffer, sampleRate: number, numChannels: number) {
  const bytesPerSample = 2 * numChannels;
  const totalSamples = Math.floor(pcm.length / bytesPerSample);
  const fadeSamples = Math.min(Math.floor(totalSamples / 4), Math.round(sampleRate * 0.008));
  for (let i = 0; i < fadeSamples; i++) {
    const gain = i / Math.max(1, fadeSamples);
    for (let ch = 0; ch < numChannels; ch++) {
      const idxStart = (i * numChannels + ch) * 2;
      if (idxStart + 1 < pcm.length) {
        pcm.writeInt16LE(Math.round(pcm.readInt16LE(idxStart) * gain), idxStart);
      }
      const idxEnd = ((totalSamples - 1 - i) * numChannels + ch) * 2;
      if (idxEnd + 1 < pcm.length && idxEnd >= 0) {
        pcm.writeInt16LE(Math.round(pcm.readInt16LE(idxEnd) * gain), idxEnd);
      }
    }
  }
}

function trimStandaloneWavSilence(wavBuffer: Buffer): {
  audioBase64: string;
  durationSec: number;
} {
  const { pcm, sampleRate, numChannels, bitsPerSample } =
    extractPcmFromWav(wavBuffer);
  const bytesPerSample = (bitsPerSample / 8) * numChannels;
  const totalSamples = Math.floor(pcm.length / bytesPerSample);
  const winMs = 0.02;
  const winSamples = Math.max(1, Math.round(sampleRate * winMs));
  const numWins = Math.floor(totalSamples / winSamples);
  if (numWins < 4) {
    return {
      audioBase64: wavBuffer.toString('base64'),
      durationSec: parseWavDurationSec(wavBuffer),
    };
  }

  const rms: number[] = new Array(numWins);
  for (let w = 0; w < numWins; w++) {
    let sumSq = 0;
    const baseSample = w * winSamples;
    for (let s = 0; s < winSamples; s++) {
      const byteIdx = (baseSample + s) * bytesPerSample;
      const val = byteIdx + 1 < pcm.length ? pcm.readInt16LE(byteIdx) : 0;
      sumSq += val * val;
    }
    rms[w] = Math.sqrt(sumSq / winSamples);
  }

  const SILENCE_RMS = 240;
  let firstSpeech = 0;
  while (firstSpeech < numWins - 1 && rms[firstSpeech] < SILENCE_RMS) {
    firstSpeech++;
  }
  let lastSpeech = numWins - 1;
  while (lastSpeech > firstSpeech && rms[lastSpeech] < SILENCE_RMS) {
    lastSpeech--;
  }

  const trimStartWin = Math.max(0, firstSpeech - 1); // 20ms pre-roll
  const trimEndWin = Math.min(numWins, lastSpeech + 3); // 40ms tail
  const sStart = trimStartWin * winSamples * bytesPerSample;
  const sEnd = Math.max(
    sStart + bytesPerSample,
    Math.min(pcm.length, trimEndWin * winSamples * bytesPerSample)
  );
  const slicePcm = Buffer.from(pcm.subarray(sStart, sEnd));
  applyEdgeFadePcm(slicePcm, sampleRate, numChannels);
  const trimmedWav = buildWavFromPcm(
    slicePcm,
    sampleRate,
    numChannels,
    bitsPerSample
  );
  return {
    audioBase64: trimmedWav.toString('base64'),
    durationSec: parseWavDurationSec(trimmedWav),
  };
}

function splitWavIntoLineClips(
  wavBuffer: Buffer,
  lineTexts: string[]
): Array<{ audioBase64: string; durationSec: number }> {
  const n = lineTexts.length;
  const { pcm, sampleRate, numChannels, bitsPerSample } =
    extractPcmFromWav(wavBuffer);
  const bytesPerSample = (bitsPerSample / 8) * numChannels;
  const totalSamples = Math.floor(pcm.length / bytesPerSample);

  const winMs = 0.02;
  const winSamples = Math.max(1, Math.round(sampleRate * winMs));
  const numWins = Math.floor(totalSamples / winSamples);
  const rms: number[] = new Array(numWins);
  for (let w = 0; w < numWins; w++) {
    let sumSq = 0;
    const baseSample = w * winSamples;
    for (let s = 0; s < winSamples; s++) {
      const byteIdx = (baseSample + s) * bytesPerSample;
      const val = byteIdx + 1 < pcm.length ? pcm.readInt16LE(byteIdx) : 0;
      sumSq += val * val;
    }
    rms[w] = Math.sqrt(sumSq / winSamples);
  }

  const SILENCE_RMS = 260;

  // Helper to trim leading and trailing silence from a window span [startWin, endWin)
  const buildTrimmedClip = (startWin: number, endWin: number) => {
    const safeStart = Math.max(0, Math.min(numWins - 1, startWin));
    const safeEnd = Math.max(safeStart + 1, Math.min(numWins, endWin));

    let firstSpeech = safeStart;
    while (firstSpeech < safeEnd - 1 && rms[firstSpeech] < SILENCE_RMS) {
      firstSpeech++;
    }
    let lastSpeech = safeEnd - 1;
    while (lastSpeech > firstSpeech && rms[lastSpeech] < SILENCE_RMS) {
      lastSpeech--;
    }

    const trimStartWin = Math.max(safeStart, firstSpeech - 1); // 20ms pre-roll
    const trimEndWin = Math.min(safeEnd, lastSpeech + 3); // 40ms tail

    const sStart = trimStartWin * winSamples * bytesPerSample;
    const sEnd = Math.max(
      sStart + bytesPerSample,
      Math.min(pcm.length, trimEndWin * winSamples * bytesPerSample)
    );
    const slicePcm = Buffer.from(pcm.subarray(sStart, sEnd));
    applyEdgeFadePcm(slicePcm, sampleRate, numChannels);

    const sliceWav = buildWavFromPcm(
      slicePcm,
      sampleRate,
      numChannels,
      bitsPerSample
    );
    return {
      audioBase64: sliceWav.toString('base64'),
      durationSec: parseWavDurationSec(sliceWav),
    };
  };

  if (n <= 1) {
    return [buildTrimmedClip(0, numWins)];
  }

  // Prefix sum of active speech windows so we compare speech durations rather than raw silence+speech
  const speechPrefix = new Int32Array(numWins + 1);
  for (let w = 0; w < numWins; w++) {
    speechPrefix[w + 1] = speechPrefix[w] + (rms[w] >= SILENCE_RMS ? 1 : 0);
  }
  const totalSpeechWins = Math.max(1, speechPrefix[numWins]);

  // Detect silence intervals lasting >= 120ms (6 windows), bridging tiny <= 40ms micro-clicks
  const isSil = rms.map((r) => r < SILENCE_RMS);
  for (let w = 1; w < numWins - 2; w++) {
    if (isSil[w - 1] && !isSil[w] && (isSil[w + 1] || isSil[w + 2]) && rms[w] < 450) {
      isSil[w] = true;
    }
  }

  interface SilenceGap {
    startWin: number;
    endWin: number;
    midWin: number;
    durSec: number;
  }
  const gaps: SilenceGap[] = [];
  let inSil = false;
  let silStart = 0;
  for (let w = 0; w <= numWins; w++) {
    const silentNow = w < numWins ? isSil[w] : false;
    if (silentNow && !inSil) {
      inSil = true;
      silStart = w;
    } else if (!silentNow && inSil) {
      const len = w - silStart;
      // Ignore leading/trailing audio edges
      if (silStart > 8 && w < numWins - 8 && len >= 6) {
        gaps.push({
          startWin: silStart,
          endWin: w,
          midWin: Math.floor((silStart + w) / 2),
          durSec: len * winMs,
        });
      }
      inSil = false;
    }
  }

  // Expected cumulative speech weight per line (word count + char heuristic)
  const weights = lineTexts.map((t) => {
    const words = t.trim().split(/\s+/).filter(Boolean).length;
    return Math.max(4, words * 4 + t.trim().length * 0.45);
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const expectedFracs: number[] = [];
  let accW = 0;
  for (let i = 0; i < n - 1; i++) {
    accW += weights[i];
    expectedFracs.push(accW / totalWeight);
  }

  let splitWins: number[] | null = null;
  const boundariesNeeded = n - 1;

  // Dynamic Programming to pick the exact (n - 1) inter-block silence gaps
  if (gaps.length >= boundariesNeeded) {
    const G = gaps.length;
    const K = boundariesNeeded;
    const NEG_INF = -1e9;
    const dp: number[][] = Array.from({ length: K }, () =>
      new Array(G).fill(NEG_INF)
    );
    const parent: number[][] = Array.from({ length: K }, () =>
      new Array(G).fill(-1)
    );

    const scoreGap = (kIdx: number, gapIdx: number): number => {
      const g = gaps[gapIdx];
      const actualFrac = speechPrefix[g.startWin] / totalSpeechWins;
      const fracDiff = Math.abs(actualFrac - expectedFracs[kIdx]);
      // Strongly prefer long inter-turn TTS silences (1.2s–2.3s) and accurate cumulative position
      const durScore = Math.min(g.durSec, 2.4) * 16;
      const posPenalty = fracDiff * 28;
      return durScore - posPenalty;
    };

    for (let g = 0; g < G; g++) {
      const speechBefore = speechPrefix[gaps[g].startWin];
      if (speechBefore >= 12) {
        dp[0][g] = scoreGap(0, g);
      }
    }

    for (let k = 1; k < K; k++) {
      for (let g = k; g < G; g++) {
        const remainingSpeech = totalSpeechWins - speechPrefix[gaps[g].endWin];
        if (k === K - 1 && remainingSpeech < 12) continue;

        let bestPrevScore = NEG_INF;
        let bestPrevIdx = -1;
        for (let p = k - 1; p < g; p++) {
          if (dp[k - 1][p] <= NEG_INF / 2) continue;
          const segSpeech = speechPrefix[gaps[g].startWin] - speechPrefix[gaps[p].endWin];
          if (segSpeech < 12) continue; // require >= 0.24s real speech in every segment
          if (dp[k - 1][p] > bestPrevScore) {
            bestPrevScore = dp[k - 1][p];
            bestPrevIdx = p;
          }
        }
        if (bestPrevIdx !== -1) {
          dp[k][g] = bestPrevScore + scoreGap(k, g);
          parent[k][g] = bestPrevIdx;
        }
      }
    }

    let bestLastIdx = -1;
    let bestLastScore = NEG_INF;
    for (let g = K - 1; g < G; g++) {
      if (dp[K - 1][g] > bestLastScore) {
        bestLastScore = dp[K - 1][g];
        bestLastIdx = g;
      }
    }

    if (bestLastIdx !== -1) {
      const chosenGaps: number[] = new Array(K);
      let curr = bestLastIdx;
      for (let k = K - 1; k >= 0; k--) {
        chosenGaps[k] = gaps[curr].midWin;
        curr = parent[k][curr];
      }
      splitWins = [0, ...chosenGaps, numWins];
    }
  }

  // Fallback if fewer than (n - 1) distinct silence runs were found
  if (!splitWins) {
    splitWins = [0];
    for (let i = 0; i < boundariesNeeded; i++) {
      const targetWin = Math.round(expectedFracs[i] * numWins);
      const searchRadius = Math.max(12, Math.round(numWins * 0.14));
      const minWin = Math.max(
        splitWins[splitWins.length - 1] + 15,
        targetWin - searchRadius
      );
      const maxWin = Math.min(numWins - 15, targetWin + searchRadius);

      let bestWin = Math.min(Math.max(targetWin, minWin), maxWin);
      let bestScore = Infinity;
      for (let w = minWin; w <= maxWin; w++) {
        let localAvg = 0;
        let count = 0;
        for (let k = -2; k <= 2; k++) {
          if (w + k >= 0 && w + k < numWins) {
            localAvg += rms[w + k];
            count++;
          }
        }
        localAvg /= Math.max(1, count);
        const score = localAvg + Math.abs(w - targetWin) * 4;
        if (score < bestScore) {
          bestScore = score;
          bestWin = w;
        }
      }
      splitWins.push(bestWin);
    }
    splitWins.push(numWins);
  }

  const clips: Array<{ audioBase64: string; durationSec: number }> = [];
  for (let i = 0; i < n; i++) {
    clips.push(buildTrimmedClip(splitWins[i], splitWins[i + 1]));
  }
  return clips;
}

function splitWavAtTimestamps(
  wavBuffer: Buffer,
  bounds: Array<{ startSec: number; endSec: number }>
): Array<{ audioBase64: string; durationSec: number }> | null {
  const { pcm, sampleRate, numChannels, bitsPerSample } =
    extractPcmFromWav(wavBuffer);
  const bytesPerSample = (bitsPerSample / 8) * numChannels;
  const totalSamples = Math.floor(pcm.length / bytesPerSample);
  const winMs = 0.02;
  const winSamples = Math.max(1, Math.round(sampleRate * winMs));
  const numWins = Math.floor(totalSamples / winSamples);
  const totalDurSec = numWins * winMs;
  if (numWins < 10 || bounds.length === 0) return null;

  const rms: number[] = new Array(numWins);
  for (let w = 0; w < numWins; w++) {
    let sumSq = 0;
    const baseSample = w * winSamples;
    for (let s = 0; s < winSamples; s++) {
      const byteIdx = (baseSample + s) * bytesPerSample;
      const val = byteIdx + 1 < pcm.length ? pcm.readInt16LE(byteIdx) : 0;
      sumSq += val * val;
    }
    rms[w] = Math.sqrt(sumSq / winSamples);
  }

  const SILENCE_RMS = 260;

  // Snap a target time (e.g. boundary between line i and line i+1) to the best silence valley within +-0.55s
  const snapToSilenceBoundary = (targetSec: number, minWin: number, maxWin: number): number => {
    const centerWin = Math.round(targetSec / winMs);
    const radius = Math.round(0.55 / winMs);
    const lo = Math.max(minWin, centerWin - radius);
    const hi = Math.min(maxWin, centerWin + radius);
    if (lo >= hi) return Math.min(Math.max(centerWin, minWin), maxWin);

    let bestWin = Math.min(Math.max(centerWin, lo), hi);
    let bestScore = Infinity;
    for (let w = lo; w <= hi; w++) {
      let localRms = 0;
      let cnt = 0;
      for (let k = -1; k <= 1; k++) {
        if (w + k >= 0 && w + k < numWins) {
          localRms += rms[w + k];
          cnt++;
        }
      }
      localRms /= Math.max(1, cnt);
      const distSec = Math.abs(w - centerWin) * winMs;
      // Strongly prefer genuine silence (< 260 RMS), with mild preference for proximity to model timestamp
      const score = (localRms < SILENCE_RMS ? localRms * 0.2 : localRms) + distSec * 140;
      if (score < bestScore) {
        bestScore = score;
        bestWin = w;
      }
    }
    return bestWin;
  };

  // Validate bounds monotonically and build boundary windows [0, b1, b2, ..., numWins]
  const n = bounds.length;
  const cutWins: number[] = [0];
  for (let i = 0; i < n - 1; i++) {
    const currEnd = bounds[i].endSec;
    const nextStart = bounds[i + 1].startSec;
    if (
      !Number.isFinite(currEnd) ||
      !Number.isFinite(nextStart) ||
      currEnd <= 0.2 ||
      currEnd >= totalDurSec - 0.2
    ) {
      return null;
    }
    const midSec =
      nextStart >= currEnd ? (currEnd + nextStart) / 2 : currEnd;
    const prevWin = cutWins[cutWins.length - 1];
    const minWin = prevWin + 12; // >= 240ms per clip
    const maxWin = numWins - (n - 1 - i) * 12;
    if (minWin >= maxWin) return null;
    cutWins.push(snapToSilenceBoundary(midSec, minWin, maxWin));
  }
  cutWins.push(numWins);

  const clips: Array<{ audioBase64: string; durationSec: number }> = [];
  for (let i = 0; i < n; i++) {
    const safeStart = Math.max(0, Math.min(numWins - 1, cutWins[i]));
    const safeEnd = Math.max(safeStart + 1, Math.min(numWins, cutWins[i + 1]));

    let firstSpeech = safeStart;
    while (firstSpeech < safeEnd - 1 && rms[firstSpeech] < SILENCE_RMS) {
      firstSpeech++;
    }
    let lastSpeech = safeEnd - 1;
    while (lastSpeech > firstSpeech && rms[lastSpeech] < SILENCE_RMS) {
      lastSpeech--;
    }

    // Require every aligned clip to contain actual speech
    if (lastSpeech - firstSpeech < 5) {
      return null;
    }

    const trimStartWin = Math.max(safeStart, firstSpeech - 1);
    const trimEndWin = Math.min(safeEnd, lastSpeech + 3);
    const sStart = trimStartWin * winSamples * bytesPerSample;
    const sEnd = Math.max(
      sStart + bytesPerSample,
      Math.min(pcm.length, trimEndWin * winSamples * bytesPerSample)
    );
    const slicePcm = Buffer.from(pcm.subarray(sStart, sEnd));
    applyEdgeFadePcm(slicePcm, sampleRate, numChannels);
    const sliceWav = buildWavFromPcm(
      slicePcm,
      sampleRate,
      numChannels,
      bitsPerSample
    );
    clips.push({
      audioBase64: sliceWav.toString('base64'),
      durationSec: parseWavDurationSec(sliceWav),
    });
  }

  return clips;
}

async function alignAndSplitWavWithGemini(
  ai: GoogleGenAI,
  wavBuffer: Buffer,
  flatLines: Array<{ line: { speaker: string; text: string } }>
): Promise<Array<{ audioBase64: string; durationSec: number }>> {
  const lineTexts = flatLines.map((x) => x.line.text);
  if (lineTexts.length <= 1) {
    return splitWavIntoLineClips(wavBuffer, lineTexts);
  }

  try {
    const totalDur = parseWavDurationSec(wavBuffer);
    const numbered = flatLines
      .map(
        (x, i) =>
          `${i}: [${x.line.speaker}] "${x.line.text.trim()}"`
      )
      .join('\n');

    const resp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'audio/wav',
              data: wavBuffer.toString('base64'),
            },
          },
          {
            text: `Listen carefully to this ${totalDur.toFixed(2)}s English dialogue WAV file.
Find the exact startSec and endSec (in seconds) for EVERY one of the ${flatLines.length} lines below in order.
Make sure each line's endSec ends after ALL words of that line finish (for example, if a line ends with "Good luck!", endSec must be AFTER "Good luck!", not before it).

Lines:
${numbered}`,
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  index: { type: Type.INTEGER },
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                },
                required: ['index', 'startSec', 'endSec'],
              },
            },
          },
          required: ['segments'],
        },
      },
    });

    const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
      segments?: Array<{ index: number; startSec: number; endSec: number }>;
    };
    const segs = (parsed.segments || []).sort((a, b) => a.index - b.index);
    if (segs.length === flatLines.length) {
      const aligned = splitWavAtTimestamps(wavBuffer, segs);
      if (aligned) {
        return aligned;
      }
    }
  } catch {
    // Fall back gracefully to acoustic DP silence splitter
  }

  return splitWavIntoLineClips(wavBuffer, lineTexts);
}

function extractSpeakerNames(scene: SceneInput, beats?: BeatInput[]): [string, string] {
  const fromBeats = beats
    ? Array.from(
        new Set(
          beats
            .flatMap((b) => b.lines.map((l) => l.speaker.trim()))
            .filter(Boolean)
        )
      )
    : [];
  if (fromBeats.length >= 2) return [fromBeats[0], fromBeats[1]];
  if (fromBeats.length === 1) return [fromBeats[0], 'Mia'];

  const matches = scene.characters.match(/\b[A-Z][a-z]{1,15}\b/g) || [];
  const unique = Array.from(new Set(matches));
  return [unique[0] || 'Emma', unique[1] || 'Mia'];
}

function buildLocalStoryboard(
  expressions: ExpressionInput[],
  scene: SceneInput
): BeatInput[] {
  const lowerExprs = expressions.map((e) => e.expression.trim().toLowerCase());
  const isDefaultExprs =
    lowerExprs.includes('on edge') &&
    lowerExprs.includes('go south') &&
    lowerExprs.includes('tempting') &&
    lowerExprs.includes('on second thoughts') &&
    lowerExprs.includes('throw in');
  const isDefaultCafe =
    scene.place.toLowerCase().includes('dessert café') &&
    scene.characters.toLowerCase().includes('emma') &&
    scene.characters.toLowerCase().includes('mia');

  if (isDefaultExprs && isDefaultCafe) {
    const ts = Date.now();
    return [
      {
        id: 'hook',
        label: BEAT_META_MAP.hook.label,
        timeRange: BEAT_META_MAP.hook.timeRange,
        startSec: BEAT_META_MAP.hook.startSec,
        endSec: BEAT_META_MAP.hook.endSec,
        sceneDescription:
          'Emma enters the café with her presentation materials, looking nervous.',
        lines: [
          {
            id: `line-hook-1-${ts}`,
            speaker: 'Emma',
            text: "I'm a bit on edge today. I have a big presentation in twenty minutes.",
            emotion: 'nervous',
          },
        ],
        expressionsUsed: ['on edge'],
        moviesUsed: ['Inside Out 2'],
      },
      {
        id: 'problem',
        label: BEAT_META_MAP.problem.label,
        timeRange: BEAT_META_MAP.problem.timeRange,
        startSec: BEAT_META_MAP.problem.startSec,
        endSec: BEAT_META_MAP.problem.endSec,
        sceneDescription:
          'While worrying about her presentation, Emma notices a chocolate cake in the display case.',
        lines: [
          {
            id: `line-problem-1-${ts}`,
            speaker: 'Emma',
            text: "What if things go south? That chocolate cake looks tempting. Maybe I'll have a slice.",
            emotion: 'tempted',
          },
        ],
        expressionsUsed: ['go south', 'tempting'],
        moviesUsed: ['Inside Out 2', 'Notting Hill'],
      },
      {
        id: 'turn',
        label: BEAT_META_MAP.turn.label,
        timeRange: BEAT_META_MAP.turn.timeRange,
        startSec: BEAT_META_MAP.turn.startSec,
        endSec: BEAT_META_MAP.turn.endSec,
        sceneDescription:
          'Emma checks the time and orders only a coffee. Mia, the café worker, notices Emma and starts preparing something for her.',
        lines: [
          {
            id: `line-turn-1-${ts}`,
            speaker: 'Emma',
            text: "On second thoughts, just coffee, please. I don't have much time.",
            emotion: 'decisive',
          },
          {
            id: `line-turn-2-${ts}`,
            speaker: 'Mia',
            text: "Don't worry. I've got something for you.",
            emotion: 'warm',
          },
        ],
        expressionsUsed: ['on second thoughts'],
        moviesUsed: ['Notting Hill'],
      },
      {
        id: 'close',
        label: BEAT_META_MAP.close.label,
        timeRange: BEAT_META_MAP.close.timeRange,
        startSec: BEAT_META_MAP.close.startSec,
        endSec: BEAT_META_MAP.close.endSec,
        sceneDescription:
          'Mia hands Emma a cookie along with her coffee. Emma smiles brightly and thanks Mia.',
        lines: [
          {
            id: `line-close-1-${ts}`,
            speaker: 'Mia',
            text: "I'll throw in a cookie. Good luck!",
            emotion: 'cheerful',
          },
          {
            id: `line-close-2-${ts}`,
            speaker: 'Emma',
            text: "Thanks! Now that's what I call moral support.",
            emotion: 'happy',
          },
        ],
        expressionsUsed: ['throw in'],
        moviesUsed: ['Notting Hill'],
      },
    ];
  }

  const [spk1, spk2] = extractSpeakerNames(scene);
  const clean = expressions.filter((e) => e.expression.trim());
  const e0 = clean[0];
  const e1 = clean[1];
  const e2 = clean[2];
  const e3 = clean[3];
  const e4 = clean[4];
  const extras = clean.slice(5);
  const ts = Date.now();

  const extraLine =
    extras.length > 0
      ? ` Remember, ${extras.map((x) => x.expression.trim()).join(' and ')}!`
      : '';

  return [
    {
      id: 'hook',
      label: BEAT_META_MAP.hook.label,
      timeRange: BEAT_META_MAP.hook.timeRange,
      startSec: 0,
      endSec: 7,
      sceneDescription: `${spk1} arrives at ${scene.place.trim() || 'the café'}, feeling a little rushed.`,
      lines: [
        {
          id: `line-hook-1-${ts}`,
          speaker: spk1,
          text: `Honestly, ${e0.expression.trim()} describes my mood right now before this big moment.`,
          emotion: 'nervous',
        },
      ],
      expressionsUsed: [e0.expression.trim()],
      moviesUsed: [e0.movie.trim()].filter(Boolean),
    },
    {
      id: 'problem',
      label: BEAT_META_MAP.problem.label,
      timeRange: BEAT_META_MAP.problem.timeRange,
      startSec: 7,
      endSec: 15,
      sceneDescription: `${spk1} hesitates for a moment, weighing what might happen next.`,
      lines: [
        {
          id: `line-problem-1-${ts}`,
          speaker: spk1,
          text: `I keep worrying things could ${e1.expression.trim()}, even though that treat looks ${e2.expression.trim()} right now.`,
          emotion: 'tempted',
        },
      ],
      expressionsUsed: [e1.expression.trim(), e2.expression.trim()],
      moviesUsed: Array.from(
        new Set([e1.movie.trim(), e2.movie.trim()].filter(Boolean))
      ),
    },
    {
      id: 'turn',
      label: BEAT_META_MAP.turn.label,
      timeRange: BEAT_META_MAP.turn.timeRange,
      startSec: 15,
      endSec: 23,
      sceneDescription: `${spk1} makes a quick decision while ${spk2} steps in warmly to help.`,
      lines: [
        {
          id: `line-turn-1-${ts}`,
          speaker: spk1,
          text: `${e3.expression.trim()}, let me keep it simple and quick today.`,
          emotion: 'decisive',
        },
        {
          id: `line-turn-2-${ts}`,
          speaker: spk2,
          text: `No problem at all. I have a little surprise ready for you.`,
          emotion: 'warm',
        },
      ],
      expressionsUsed: [e3.expression.trim()],
      moviesUsed: [e3.movie.trim()].filter(Boolean),
    },
    {
      id: 'close',
      label: BEAT_META_MAP.close.label,
      timeRange: BEAT_META_MAP.close.timeRange,
      startSec: 23,
      endSec: 30,
      sceneDescription: `${spk2} cheers ${spk1} on, and ${spk1} smiles with renewed confidence.`,
      lines: [
        {
          id: `line-close-1-${ts}`,
          speaker: spk2,
          text: `Let me ${e4.expression.trim()} a sweet extra. You've got this!${extraLine}`,
          emotion: 'cheerful',
        },
        {
          id: `line-close-2-${ts}`,
          speaker: spk1,
          text: `Thank you so much! That really lifts my mood.`,
          emotion: 'happy',
        },
      ],
      expressionsUsed: [e4.expression.trim(), ...extras.map((x) => x.expression.trim())],
      moviesUsed: Array.from(
        new Set([e4.movie.trim(), ...extras.map((x) => x.movie.trim())].filter(Boolean))
      ),
    },
  ];
}

function buildLocalBeatVariation(
  beatId: 'hook' | 'problem' | 'turn' | 'close',
  beats: BeatInput[],
  expressions: ExpressionInput[],
  scene: SceneInput
): BeatInput {
  const targetBeat = beats.find((b) => b.id === beatId);
  if (!targetBeat) {
    throw new Error('Invalid beat selected.');
  }
  const [spk1, spk2] = extractSpeakerNames(scene, beats);
  const otherTextLower = beats
    .filter((b) => b.id !== beatId)
    .flatMap((b) => b.lines.map((l) => l.text))
    .join(' ')
    .toLowerCase();

  const mustInclude = expressions.filter(
    (e) =>
      targetBeat.expressionsUsed.some(
        (u) => u.toLowerCase() === e.expression.trim().toLowerCase()
      ) || !otherTextLower.includes(e.expression.trim().toLowerCase())
  );

  const exprList = mustInclude.map((e) => e.expression.trim()).filter(Boolean);
  const exprPhrase = exprList.join(' and ') || 'everything';
  const meta = BEAT_META_MAP[beatId];
  const ts = Date.now();
  const prevText = targetBeat.lines.map((l) => l.text).join(' ');

  const altLinesByBeat: Record<
    'hook' | 'problem' | 'turn' | 'close',
    Array<{ speaker: string; text: string; emotion: string }>
  > = {
    hook: [
      {
        speaker: spk1,
        text: prevText.includes('twenty minutes')
          ? `I'm feeling really ${exprPhrase} right now. My big presentation starts in just twenty minutes!`
          : `I'm a bit ${exprPhrase} today. I have a big presentation in twenty minutes.`,
        emotion: 'nervous',
      },
    ],
    problem: [
      {
        speaker: spk1,
        text: prevText.includes('slice')
          ? `What if my talk starts to ${exprList[0] || 'go south'}? Still, that rich cake looks so ${exprList[1] || 'tempting'}!`
          : `What if things ${exprList[0] || 'go south'}? That chocolate cake looks ${exprList[1] || 'tempting'}. Maybe I'll grab a quick slice.`,
        emotion: 'tempted',
      },
    ],
    turn: [
      {
        speaker: spk1,
        text: prevText.includes('please')
          ? `${exprPhrase}, just an iced coffee for me. I'm really short on time.`
          : `${exprPhrase}, just coffee, please. I don't have much time.`,
        emotion: 'decisive',
      },
      {
        speaker: spk2,
        text: prevText.includes('got something')
          ? `Hang in there! Let me make something special for you.`
          : `Don't worry. I've got something for you.`,
        emotion: 'warm',
      },
    ],
    close: [
      {
        speaker: spk2,
        text: prevText.includes('Good luck')
          ? `Here you go—I'll ${exprPhrase} a warm cookie on the house. Wishing you the best!`
          : `I'll ${exprPhrase} a cookie. Good luck!`,
        emotion: 'cheerful',
      },
      {
        speaker: spk1,
        text: prevText.includes('moral support')
          ? `You're the best! Thank you for the sweet boost before my talk.`
          : `Thanks! Now that's what I call moral support.`,
        emotion: 'happy',
      },
    ],
  };

  return {
    id: beatId,
    label: meta.label,
    timeRange: meta.timeRange,
    startSec: meta.startSec,
    endSec: meta.endSec,
    sceneDescription: targetBeat.sceneDescription,
    lines: altLinesByBeat[beatId].map((l, idx) => ({
      id: `line-${beatId}-${idx + 1}-${ts}`,
      speaker: l.speaker,
      text: l.text,
      emotion: l.emotion,
    })),
    expressionsUsed:
      exprList.length > 0 ? exprList : targetBeat.expressionsUsed,
    moviesUsed:
      mustInclude.length > 0
        ? Array.from(new Set(mustInclude.map((m) => m.movie.trim()).filter(Boolean)))
        : targetBeat.moviesUsed,
  };
}

function buildLocalProductionPlan(
  scene: SceneInput,
  beats: BeatInput[]
): Record<string, unknown> {
  const [spk1, spk2] = extractSpeakerNames(scene, beats);
  const placeLower = scene.place.toLowerCase();
  const settingType = placeLower.includes('campus')
    ? 'campus'
    : placeLower.includes('park')
      ? 'park'
      : placeLower.includes('room')
        ? 'room'
        : 'cafe';

  return {
    settingType,
    settingPalette: {
      wall: '#F7EFE5',
      counter: '#DFC5A7',
      accent: '#4F7A70',
      windowGlow: '#FFF4D9',
      wood: '#A67C5B',
    },
    characters: [
      {
        name: spk1,
        role: 'University student',
        hairStyle: 'Shoulder-length bob with side clip',
        hairColor: '#5B3A29',
        skinTone: '#F6D5BE',
        outfitTop: '#E9DFCF',
        outfitBottom: '#334155',
        apronOrOuterwear: '#8AA798',
        accessory: 'Presentation folder & wristwatch',
        voiceName: 'Kore',
      },
      {
        name: spk2,
        role: 'Friendly café worker',
        hairStyle: 'Warm ponytail with soft bangs',
        hairColor: '#2E221E',
        skinTone: '#F2CCB3',
        outfitTop: '#FAF6F0',
        outfitBottom: '#475569',
        apronOrOuterwear: '#7A5443',
        accessory: 'Warm smile & café apron',
        voiceName: 'Zephyr',
      },
    ],
    beats: [
      {
        beatId: 'hook',
        cameraShot: 'medium',
        settingZone: 'entrance',
        propFocus: 'notes',
        primaryCharacterMood: 'nervous',
        secondaryCharacterMood: 'observant',
        motionCue:
          beats.find((b) => b.id === 'hook')?.sceneDescription ||
          'Opening entrance',
      },
      {
        beatId: 'problem',
        cameraShot: 'close-up',
        settingZone: 'display-case',
        propFocus: 'cake',
        primaryCharacterMood: 'tempted',
        secondaryCharacterMood: 'warm',
        motionCue:
          beats.find((b) => b.id === 'problem')?.sceneDescription ||
          'Pause and temptation',
      },
      {
        beatId: 'turn',
        cameraShot: 'two-shot',
        settingZone: 'counter',
        propFocus: 'coffee',
        primaryCharacterMood: 'decisive',
        secondaryCharacterMood: 'helpful',
        motionCue:
          beats.find((b) => b.id === 'turn')?.sceneDescription ||
          'Decision at counter',
      },
      {
        beatId: 'close',
        cameraShot: 'two-shot',
        settingZone: 'counter',
        propFocus: 'cookie',
        primaryCharacterMood: 'happy',
        secondaryCharacterMood: 'cheerful',
        motionCue:
          beats.find((b) => b.id === 'close')?.sceneDescription ||
          'Warm encouragement',
      },
    ],
  };
}

function estimateNaturalSpeechDurationSec(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1.5, Number((words / 2.9 + 0.35).toFixed(2)));
}

export async function generateStoryboard(
  expressions: ExpressionInput[],
  scene: SceneInput
): Promise<BeatInput[]> {
  if (!Array.isArray(expressions) || expressions.length < 5) {
    throw new Error('Please provide at least 5 English expressions.');
  }

  if (!resolveServerApiKey()) {
    return buildLocalStoryboard(expressions, scene);
  }

  const ai = getAiClient();
  const exprSummary = expressions
    .map(
      (e, idx) =>
        `${idx + 1}. "${e.expression.trim()}" (Korean: ${e.koreanMeaning.trim()}, Movie: ${e.movie.trim()})`
    )
    .join('\n');

  const prompt = `You are a friendly short-film writer creating a 30-second animated English-learning clip for Korean university students.

Create a 4-beat storyboard (Hook 0-7s, Problem 7-15s, Turn 15-23s, Close 23-30s) based on:
Place: ${scene.place}
Characters: ${scene.characters}
Situation: ${scene.situation}

Required English expressions (EVERY single expression must appear VERBATIM — exact spelling and words — in the spoken lines across the 4 beats):
${exprSummary}

Strict rules:
1. Family-friendly, warm, everyday natural English. No real people, celebrities, copyrighted movie characters, or brand names.
2. Total spoken word count across ALL dialogue lines in all 4 beats combined MUST be between 60 and 70 words (aim for ~62-66 words). Do not count speaker names in the word count.
3. Spread the expressions naturally across the 4 beats so every beat feels purposeful and easy to follow.
4. Keep each spoken sentence concise so subtitles fit cleanly in max 2 lines at the bottom of the screen.
5. In each beat, list the exact expressionsUsed and moviesUsed that appear in that beat's dialogue.`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction:
          'You write crisp, warm 30-second English-learning film scripts. Strictly keep total spoken words across all 4 beats between 60 and 70 words, and include every required expression verbatim.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            beats: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: {
                    type: Type.STRING,
                    description: 'One of: hook, problem, turn, close',
                  },
                  sceneDescription: { type: Type.STRING },
                  lines: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        speaker: { type: Type.STRING },
                        text: { type: Type.STRING },
                        emotion: {
                          type: Type.STRING,
                          description:
                            'One word mood like nervous, tempted, decisive, warm, cheerful, happy',
                        },
                      },
                      required: ['speaker', 'text', 'emotion'],
                    },
                  },
                  expressionsUsed: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  moviesUsed: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: [
                  'id',
                  'sceneDescription',
                  'lines',
                  'expressionsUsed',
                  'moviesUsed',
                ],
              },
            },
          },
          required: ['beats'],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    beats?: Array<{
      id: string;
      sceneDescription: string;
      lines: Array<{ speaker: string; text: string; emotion?: string }>;
      expressionsUsed: string[];
      moviesUsed: string[];
    }>;
  };

  const order: Array<'hook' | 'problem' | 'turn' | 'close'> = [
    'hook',
    'problem',
    'turn',
    'close',
  ];
  const rawBeats = parsed.beats ?? [];
  return order.map((beatId, idx) => {
    const match = rawBeats.find((b) => b.id === beatId) || rawBeats[idx];
    const meta = BEAT_META_MAP[beatId];
    return {
      id: beatId,
      label: meta.label,
      timeRange: meta.timeRange,
      startSec: meta.startSec,
      endSec: meta.endSec,
      sceneDescription: match?.sceneDescription || 'Scene action continues.',
      lines: (match?.lines || []).map((l, li) => ({
        id: `line-${beatId}-${li + 1}-${Date.now()}`,
        speaker: l.speaker || 'Emma',
        text: l.text || '',
        emotion: l.emotion || 'warm',
      })),
      expressionsUsed: match?.expressionsUsed || [],
      moviesUsed: match?.moviesUsed || [],
    };
  });
}

export async function regenerateStoryboardBeat(
  beatId: 'hook' | 'problem' | 'turn' | 'close',
  beats: BeatInput[],
  expressions: ExpressionInput[],
  scene: SceneInput
): Promise<BeatInput> {
  const targetBeat = beats.find((b) => b.id === beatId);
  if (!targetBeat) {
    throw new Error('Invalid beat selected.');
  }

  const otherBeats = beats.filter((b) => b.id !== beatId);
  const otherWords = otherBeats.reduce(
    (sum, b) =>
      sum +
      b.lines.reduce(
        (ls, l) => ls + l.text.trim().split(/\s+/).filter(Boolean).length,
        0
      ),
    0
  );
  const minTargetWords = Math.max(8, 60 - otherWords);
  const maxTargetWords = Math.max(minTargetWords + 4, 70 - otherWords);

  const otherScript = otherBeats
    .map(
      (b) =>
        `${b.timeRange} ${b.label}: ${b.lines
          .map((l) => `${l.speaker}: ${l.text}`)
          .join(' / ')}`
    )
    .join('\n');

  const otherTextLower = otherBeats
    .flatMap((b) => b.lines.map((l) => l.text))
    .join(' ')
    .toLowerCase();

  const mustInclude = expressions.filter(
    (e) =>
      targetBeat.expressionsUsed.some(
        (u) => u.toLowerCase() === e.expression.trim().toLowerCase()
      ) || !otherTextLower.includes(e.expression.trim().toLowerCase())
  );

  const requiredExprText =
    mustInclude.length > 0
      ? mustInclude.map((e) => `"${e.expression}" (${e.movie})`).join(', ')
      : 'Any natural fit from the expression list';

  if (!resolveServerApiKey()) {
    return buildLocalBeatVariation(beatId, beats, expressions, scene);
  }

  const ai = getAiClient();
  const prompt = `Rewrite ONLY Beat "${targetBeat.label}" (${targetBeat.timeRange}) of this 30-second English-learning film.

Place: ${scene.place}
Characters: ${scene.characters}
Situation: ${scene.situation}

Other 3 beats for continuity:
${otherScript}

Previous version of ${targetBeat.label}:
Scene: ${targetBeat.sceneDescription}
Lines: ${targetBeat.lines.map((l) => `${l.speaker}: ${l.text}`).join(' / ')}

Requirements for the new ${targetBeat.label} beat:
1. Give a fresh, natural variation while staying faithful to the characters and story arc.
2. MUST include these expressions VERBATIM in the spoken lines: ${requiredExprText}
3. Spoken word count for THIS beat should be between ${minTargetWords} and ${maxTargetWords} words so the full film stays in 60–70 words.
4. Keep lines short and natural for 2-line English subtitles. Family-friendly, no real people or brand logos.`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sceneDescription: { type: Type.STRING },
            lines: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speaker: { type: Type.STRING },
                  text: { type: Type.STRING },
                  emotion: { type: Type.STRING },
                },
                required: ['speaker', 'text', 'emotion'],
              },
            },
            expressionsUsed: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            moviesUsed: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'sceneDescription',
            'lines',
            'expressionsUsed',
            'moviesUsed',
          ],
        },
      },
    })
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    sceneDescription?: string;
    lines?: Array<{ speaker: string; text: string; emotion?: string }>;
    expressionsUsed?: string[];
    moviesUsed?: string[];
  };

  const meta = BEAT_META_MAP[beatId];
  return {
    id: beatId,
    label: meta.label,
    timeRange: meta.timeRange,
    startSec: meta.startSec,
    endSec: meta.endSec,
    sceneDescription: parsed.sceneDescription || targetBeat.sceneDescription,
    lines: (parsed.lines && parsed.lines.length > 0
      ? parsed.lines
      : targetBeat.lines
    ).map((l, idx) => ({
      id: `line-${beatId}-${idx + 1}-${Date.now()}`,
      speaker: l.speaker || 'Emma',
      text: l.text || '',
      emotion: l.emotion || 'warm',
    })),
    expressionsUsed: parsed.expressionsUsed ?? targetBeat.expressionsUsed,
    moviesUsed: parsed.moviesUsed ?? targetBeat.moviesUsed,
  };
}

export async function prepareVideoProduction(
  scene: SceneInput,
  beats: BeatInput[]
) {
  const hasApiKey = Boolean(resolveServerApiKey());
  const ai = hasApiKey ? getAiClient() : null;
  const ttsAi = hasApiKey ? getInteractionsClient() : null;

  const speakerSet = Array.from(
    new Set(beats.flatMap((b) => b.lines.map((l) => l.speaker.trim())))
  ).filter(Boolean);

  const isDefaultCafe =
    scene.place.toLowerCase().includes('dessert café') &&
    scene.characters.toLowerCase().includes('emma') &&
    scene.characters.toLowerCase().includes('mia');

  const planCacheKey = `${scene.place}|${scene.characters}|${scene.situation}|${speakerSet.join(',')}`;
  let plan: Record<string, unknown>;

  if (isDefaultCafe) {
    plan = {
      settingType: 'cafe',
      settingPalette: {
        wall: '#F7EFE5',
        counter: '#DFC5A7',
        accent: '#4F7A70',
        windowGlow: '#FFF4D9',
        wood: '#A67C5B',
      },
      characters: [
        {
          name: 'Emma',
          role: 'University student',
          hairStyle: 'Shoulder-length bob with side clip',
          hairColor: '#5B3A29',
          skinTone: '#F6D5BE',
          outfitTop: '#E9DFCF',
          outfitBottom: '#334155',
          apronOrOuterwear: '#8AA798',
          accessory: 'Presentation folder & wristwatch',
          voiceName: 'Kore',
        },
        {
          name: 'Mia',
          role: 'Friendly café worker',
          hairStyle: 'Warm ponytail with soft bangs',
          hairColor: '#2E221E',
          skinTone: '#F2CCB3',
          outfitTop: '#FAF6F0',
          outfitBottom: '#475569',
          apronOrOuterwear: '#7A5443',
          accessory: 'Warm smile & café apron',
          voiceName: 'Zephyr',
        },
      ],
      beats: [
        {
          beatId: 'hook',
          cameraShot: 'medium',
          settingZone: 'entrance',
          propFocus: 'notes',
          primaryCharacterMood: 'nervous',
          secondaryCharacterMood: 'observant',
          motionCue:
            'Emma steps in holding her presentation notes and glances at her watch.',
        },
        {
          beatId: 'problem',
          cameraShot: 'close-up',
          settingZone: 'display-case',
          propFocus: 'cake',
          primaryCharacterMood: 'tempted',
          secondaryCharacterMood: 'warm',
          motionCue:
            'Emma pauses beside the glass pastry case eyeing the chocolate cake.',
        },
        {
          beatId: 'turn',
          cameraShot: 'two-shot',
          settingZone: 'counter',
          propFocus: 'coffee',
          primaryCharacterMood: 'decisive',
          secondaryCharacterMood: 'helpful',
          motionCue:
            'Emma orders coffee at the counter while Mia warmly prepares a surprise.',
        },
        {
          beatId: 'close',
          cameraShot: 'two-shot',
          settingZone: 'counter',
          propFocus: 'cookie',
          primaryCharacterMood: 'happy',
          secondaryCharacterMood: 'cheerful',
          motionCue:
            'Mia hands over a coffee cup and free cookie as Emma beams with relief.',
        },
      ],
    };
  } else if (planCache.has(planCacheKey)) {
    plan = planCache.get(planCacheKey)!;
  } else if (!ai) {
    plan = buildLocalProductionPlan(scene, beats);
  } else {
    const planPrompt = `Create a consistent visual production plan for a 30-second animated short film so the characters, outfits, and colors stay identical across all 4 beats.

Place: ${scene.place}
Characters: ${scene.characters}
Situation: ${scene.situation}
Style: ${scene.style} (${scene.styleNotes || ''})
Speakers in script: ${speakerSet.join(', ')}

Beats:
${beats
  .map(
    (b) =>
      `${b.id} (${b.timeRange}): ${b.sceneDescription} | Lines: ${b.lines
        .map((l) => `${l.speaker}: ${l.text}`)
        .join(' ')}`
  )
  .join('\n')}

Return calm pastel hex colors (no neon, no pure black #000000), consistent outfits and accessories for each character (up to 2 main characters matching the speakers), and choose voiceName from Kore, Zephyr, Puck, Charon, Fenrir (distinct voice per character).`;

    const planResp = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: planPrompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              settingType: {
                type: Type.STRING,
                description: 'One of: cafe, campus, park, room',
              },
              settingPalette: {
                type: Type.OBJECT,
                properties: {
                  wall: { type: Type.STRING },
                  counter: { type: Type.STRING },
                  accent: { type: Type.STRING },
                  windowGlow: { type: Type.STRING },
                  wood: { type: Type.STRING },
                },
                required: ['wall', 'counter', 'accent', 'windowGlow', 'wood'],
              },
              characters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    role: { type: Type.STRING },
                    hairStyle: { type: Type.STRING },
                    hairColor: { type: Type.STRING },
                    skinTone: { type: Type.STRING },
                    outfitTop: { type: Type.STRING },
                    outfitBottom: { type: Type.STRING },
                    apronOrOuterwear: { type: Type.STRING },
                    accessory: { type: Type.STRING },
                    voiceName: {
                      type: Type.STRING,
                      description: 'One of: Kore, Zephyr, Puck, Charon, Fenrir',
                    },
                  },
                  required: [
                    'name',
                    'role',
                    'hairStyle',
                    'hairColor',
                    'skinTone',
                    'outfitTop',
                    'outfitBottom',
                    'apronOrOuterwear',
                    'accessory',
                    'voiceName',
                  ],
                },
              },
              beats: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    beatId: { type: Type.STRING },
                    cameraShot: {
                      type: Type.STRING,
                      description: 'One of: wide, medium, close-up, two-shot',
                    },
                    settingZone: {
                      type: Type.STRING,
                      description:
                        'One of: entrance, display-case, counter, table',
                    },
                    propFocus: {
                      type: Type.STRING,
                      description: 'One of: notes, cake, coffee, cookie',
                    },
                    primaryCharacterMood: {
                      type: Type.STRING,
                      description: 'One of: nervous, tempted, decisive, happy',
                    },
                    secondaryCharacterMood: {
                      type: Type.STRING,
                      description:
                        'One of: observant, warm, helpful, cheerful',
                    },
                    motionCue: { type: Type.STRING },
                  },
                  required: [
                    'beatId',
                    'cameraShot',
                    'settingZone',
                    'propFocus',
                    'primaryCharacterMood',
                    'secondaryCharacterMood',
                    'motionCue',
                  ],
                },
              },
            },
            required: ['settingType', 'settingPalette', 'characters', 'beats'],
          },
        },
      })
    );

    plan = JSON.parse((planResp.text ?? '{}').trim());
    planCache.set(planCacheKey, plan);
  }

  const voiceMap = new Map<string, string>();
  const fallbackVoices = ['Kore', 'Zephyr', 'Puck', 'Charon'];
  const planCharacters =
    (plan.characters as Array<{ name: string; voiceName?: string }>) || [];
  planCharacters.forEach((c, idx) => {
    const valid = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'].includes(
      c.voiceName || ''
    )
      ? c.voiceName!
      : fallbackVoices[idx % fallbackVoices.length];
    voiceMap.set(c.name.toLowerCase(), valid);
  });

  const flatLines: Array<{
    beat: BeatInput;
    lineIndex: number;
    line: { id: string; speaker: string; text: string; emotion?: string };
  }> = [];
  for (const beat of beats) {
    beat.lines.forEach((line, idx) => {
      if (line.text.trim()) {
        flatLines.push({ beat, lineIndex: idx, line });
      }
    });
  }

  const synthesizedMap = new Map<
    string,
    { audioBase64: string; durationSec: number }
  >();

  if (flatLines.length > 0 && (!ai || !ttsAi)) {
    const rawEstimates = flatLines.map((item) =>
      estimateNaturalSpeechDurationSec(item.line.text)
    );
    const totalEst = rawEstimates.reduce((s, d) => s + d, 0);
    const maxBudget = Math.max(12, 27.2 - Math.max(0, flatLines.length - 1) * 0.22);
    const scale = totalEst > maxBudget ? maxBudget / totalEst : 1;
    flatLines.forEach((item, idx) => {
      synthesizedMap.set(item.line.id, {
        audioBase64: '',
        durationSec: Math.max(1.2, Number((rawEstimates[idx] * scale).toFixed(2))),
      });
    });
  } else if (flatLines.length > 0 && ai && ttsAi) {
    const styleForEmotion = (emotion?: string) =>
      emotion === 'nervous'
        ? 'Natural conversational English, slightly nervous and hurried university student tone'
        : emotion === 'tempted'
          ? 'Natural conversational English, thoughtful and gently tempted tone'
          : emotion === 'cheerful' || emotion === 'warm'
            ? 'Warm, friendly, encouraging everyday English tone'
            : emotion === 'happy'
              ? 'Bright, relieved, grateful natural English tone'
              : 'Natural, clear, friendly everyday English';

    const uniqueSpeakers = Array.from(
      new Set(flatLines.map((x) => x.line.speaker.trim() || 'Emma'))
    );
    const spk1 = uniqueSpeakers[0] || 'Emma';
    const spk2 = uniqueSpeakers[1] || spk1;

    const resolveVoice = (speakerName: string) => {
      const spkLower = speakerName.trim().toLowerCase();
      return (
        voiceMap.get(spkLower) ||
        (spkLower === spk2.toLowerCase() && spk2 !== spk1 ? 'Zephyr' : 'Kore')
      );
    };

    // 1. Primary path: synthesize each dialogue line individually via gemini-3.8-flash-lite-tts
    // so every WAV clip contains ONLY that line's exact spoken words (0% cross-line bleed).
    let perLineSucceeded = true;
    try {
      const batchSize = 3;
      for (let i = 0; i < flatLines.length; i += batchSize) {
        const batch = flatLines.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (item) => {
            const voiceName = resolveVoice(item.line.speaker);
            const emotion = item.line.emotion || 'warm';
            const cleanText = item.line.text.trim();
            const lineKey = `line:${voiceName}:${emotion}:${cleanText}`;
            const cached = ttsCache.get(lineKey);
            if (cached) {
              synthesizedMap.set(item.line.id, cached);
              return;
            }

            const response = await withRetry(
              () =>
                ai.models.generateContent({
                  model: 'gemini-3.8-flash-lite-tts',
                  contents: [
                    {
                      role: 'user',
                      parts: [
                        {
                          text: cleanText,
                          speechMetadata: {
                            style: styleForEmotion(item.line.emotion),
                          },
                        },
                      ],
                    },
                  ],
                  config: {
                    responseModalities: ['AUDIO'],
                    speechConfig: {
                      voiceConfig: {
                        prebuiltVoiceConfig: { voiceName },
                      },
                    },
                  },
                }),
              1
            );

            const b64 =
              response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data ??
              '';
            if (!b64) {
              throw new Error('Empty audio returned for line.');
            }
            const trimmed = trimStandaloneWavSilence(Buffer.from(b64, 'base64'));
            ttsCache.set(lineKey, trimmed);
            synthesizedMap.set(item.line.id, trimmed);
          })
        );
      }
    } catch (err) {
      console.warn(
        '[Scene30] Per-line TTS fell back to multi-speaker synthesis:',
        err instanceof Error ? err.message : err
      );
      perLineSucceeded = false;
    }

    // 2. Fallback path if per-line TTS hit rate limits: single multi-speaker call + Gemini alignment
    if (!perLineSucceeded || synthesizedMap.size < flatLines.length) {
      synthesizedMap.clear();
      const fullScriptKey = flatLines
        .map(
          (x) =>
            `${x.line.speaker.trim()}:${x.line.emotion || ''}:${x.line.text.trim()}`
        )
        .join('||');

      const cachedAll = ttsCache.get(fullScriptKey);
      let fullWavBuf: Buffer;

      if (cachedAll) {
        fullWavBuf = Buffer.from(cachedAll.audioBase64, 'base64');
      } else {
        let fullAudioBase64 = '';
        if (uniqueSpeakers.length >= 2) {
          const v1 = resolveVoice(spk1);
          const v2 = resolveVoice(spk2);
          const inputBlocks = flatLines.map(({ line }) => {
            const spk = line.speaker.trim();
            const mappedSpeaker =
              spk.toLowerCase() === spk2.toLowerCase() ? spk2 : spk1;
            return {
              type: 'text' as const,
              text: `${mappedSpeaker}: ${line.text.trim()}`,
              annotations: [
                {
                  type: 'speech_metadata' as const,
                  speaker: mappedSpeaker,
                  style: styleForEmotion(line.emotion),
                },
              ],
            };
          });

          const ttsInteraction = await withRetry(() =>
            ttsAi.interactions.create({
              model: 'gemini-3.8-flash-tts',
              input: inputBlocks,
              response_format: { type: 'audio' },
              generation_config: {
                speech_config: {
                  speakers: [
                    { speaker: spk1, voice: v1 },
                    { speaker: spk2, voice: v2 },
                  ],
                },
              },
            })
          );
          fullAudioBase64 = ttsInteraction.output_audio?.data ?? '';
        } else {
          const v1 = resolveVoice(spk1);
          const inputBlocks = flatLines.map(({ line }) => ({
            type: 'text' as const,
            text: line.text.trim(),
            annotations: [
              {
                type: 'speech_metadata' as const,
                style: styleForEmotion(line.emotion),
              },
            ],
          }));

          const ttsInteraction = await withRetry(() =>
            ttsAi.interactions.create({
              model: 'gemini-3.8-flash-lite-tts',
              input: inputBlocks,
              response_format: { type: 'audio' },
              generation_config: {
                speech_config: [
                  {
                    language: 'en-US',
                    voice: v1,
                  },
                ],
              },
            })
          );
          fullAudioBase64 = ttsInteraction.output_audio?.data ?? '';
        }

        if (!fullAudioBase64) {
          throw new Error('Voice generation returned empty audio.');
        }
        fullWavBuf = Buffer.from(fullAudioBase64, 'base64');
        ttsCache.set(fullScriptKey, {
          audioBase64: fullAudioBase64,
          durationSec: parseWavDurationSec(fullWavBuf),
        });
      }

      const lineClips = await alignAndSplitWavWithGemini(
        ai,
        fullWavBuf,
        flatLines
      );
      flatLines.forEach((item, idx) => {
        const clip = lineClips[idx];
        if (clip) {
          synthesizedMap.set(item.line.id, clip);
        }
      });
    }
  }

  // Schedule all lines at 1.0x natural speed (NEVER speed up audio!)
  // Start each beat near its target startSec, shifting cleanly if a prior beat needs extra room.
  const lineAudios: Array<{
    lineId: string;
    beatId: BeatInput['id'];
    speaker: string;
    text: string;
    audioBase64: string;
    durationSec: number;
    playbackRate: number;
    startSecInBeat: number;
    endSecInBeat: number;
    globalStartSec: number;
    globalEndSec: number;
  }> = [];

  const totalNaturalSpeech = Array.from(synthesizedMap.values()).reduce(
    (sum, s) => sum + s.durationSec,
    0
  );
  const minLineGap = totalNaturalSpeech > 26.5 ? 0.18 : 0.30;
  let globalCursor = 0;

  // Precompute speech needed from each beat onward so we never run past 29.8s
  const beatDurations = beats.map((b) => {
    const items = b.lines.map((l) => synthesizedMap.get(l.id)).filter(Boolean) as Array<{
      audioBase64: string;
      durationSec: number;
    }>;
    const sumDur = items.reduce((s, x) => s + x.durationSec, 0);
    const gaps = Math.max(0, items.length - 1) * minLineGap;
    return sumDur + gaps;
  });

  for (let bIdx = 0; bIdx < beats.length; bIdx++) {
    const beat = beats[bIdx];
    const beatItems = beat.lines
      .map((l) => ({
        line: l,
        synth: synthesizedMap.get(l.id),
      }))
      .filter((x) => x.synth);

    if (beatItems.length === 0) continue;

    const remainingTotalNeeded = beatDurations
      .slice(bIdx)
      .reduce((a, b) => a + b, 0) + Math.max(0, beats.length - 1 - bIdx) * minLineGap;
    const latestSafeStart = Math.max(0.2, 29.75 - remainingTotalNeeded);

    const targetStart =
      bIdx === 0
        ? 0.25
        : Math.max(beat.startSec + 0.25, globalCursor + minLineGap);
    let cursor = Number(Math.min(targetStart, Math.max(globalCursor + minLineGap, latestSafeStart)).toFixed(2));

    const beatSlack = Math.max(0, beat.endSec - beat.startSec - beatDurations[bIdx] - 0.45);
    const interLineGap =
      beatItems.length > 1
        ? Math.min(0.45, minLineGap + beatSlack / (beatItems.length - 1) * 0.4)
        : 0;

    for (const item of beatItems) {
      const rawDur = item.synth!.durationSec;
      const globalStart = Number(cursor.toFixed(2));
      const globalEnd = Number(Math.min(29.95, globalStart + rawDur).toFixed(2));
      const startInBeat = Number(Math.max(0, globalStart - beat.startSec).toFixed(2));
      const endInBeat = Number(Math.max(startInBeat, globalEnd - beat.startSec).toFixed(2));

      lineAudios.push({
        lineId: item.line.id,
        beatId: beat.id,
        speaker: item.line.speaker,
        text: item.line.text,
        audioBase64: item.synth!.audioBase64,
        durationSec: rawDur,
        playbackRate: 1,
        startSecInBeat: startInBeat,
        endSecInBeat: endInBeat,
        globalStartSec: globalStart,
        globalEndSec: globalEnd,
      });

      cursor = globalEnd + interLineGap;
      globalCursor = globalEnd;
    }
  }

  return { plan, lineAudios };
}
