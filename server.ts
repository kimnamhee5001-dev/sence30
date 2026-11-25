import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.'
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
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.'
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

const ttsCache = new Map<string, { audioBase64: string; durationSec: number }>();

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
        msg.includes('INVALID_ARGUMENT')
      ) {
        throw err;
      }
      if (i < retries) {
        const isRateLimit = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
        const delayMs = isRateLimit ? 2200 * (i + 1) : 700 * Math.pow(2, i);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

function getFriendlyError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY is not configured')) {
    return { status: 500, message: msg };
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 400,
      message:
        'Gemini API key is missing or invalid. Please check your key in Settings > Secrets.',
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

const planCache = new Map<string, Record<string, unknown>>();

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
  const numChannels = wavBuffer.length >= 24 ? wavBuffer.readUInt16LE(22) || 1 : 1;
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

function splitWavIntoLineClips(
  wavBuffer: Buffer,
  lineTexts: string[]
): Array<{ audioBase64: string; durationSec: number }> {
  const n = lineTexts.length;
  if (n <= 1) {
    return [
      {
        audioBase64: wavBuffer.toString('base64'),
        durationSec: parseWavDurationSec(wavBuffer),
      },
    ];
  }

  const { pcm, sampleRate, numChannels, bitsPerSample } =
    extractPcmFromWav(wavBuffer);
  const bytesPerSample = (bitsPerSample / 8) * numChannels;
  const totalSamples = Math.floor(pcm.length / bytesPerSample);

  // Compute RMS energy in 20ms windows
  const winSamples = Math.max(1, Math.round(sampleRate * 0.02));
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

  // Expected proportional split points by character length
  const weights = lineTexts.map((t) => Math.max(6, t.trim().length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  const splitSamples: number[] = [0];
  let accumWeight = 0;
  for (let i = 0; i < n - 1; i++) {
    accumWeight += weights[i];
    const targetWin = Math.round((accumWeight / totalWeight) * numWins);
    const searchRadius = Math.max(10, Math.round(numWins * 0.14));
    const minWin = Math.max(
      Math.floor(splitSamples[splitSamples.length - 1] / winSamples) + 12,
      targetWin - searchRadius
    );
    const maxWin = Math.min(numWins - 12, targetWin + searchRadius);

    // Find lowest-energy silence valley near the proportional split
    let bestWin = Math.min(Math.max(targetWin, minWin), maxWin);
    let bestScore = Infinity;
    for (let w = minWin; w <= maxWin; w++) {
      // Smooth 5-window average RMS centered at w
      let localAvg = 0;
      let count = 0;
      for (let k = -2; k <= 2; k++) {
        if (w + k >= 0 && w + k < numWins) {
          localAvg += rms[w + k];
          count++;
        }
      }
      localAvg /= Math.max(1, count);
      const distPenalty = Math.abs(w - targetWin) * 4;
      const score = localAvg + distPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestWin = w;
      }
    }

    splitSamples.push(bestWin * winSamples);
  }
  splitSamples.push(totalSamples);

  const clips: Array<{ audioBase64: string; durationSec: number }> = [];
  for (let i = 0; i < n; i++) {
    const sStart = splitSamples[i] * bytesPerSample;
    const sEnd = splitSamples[i + 1] * bytesPerSample;
    const slicePcm = pcm.subarray(sStart, Math.max(sStart + bytesPerSample, sEnd));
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
        return Math.max(0.6, Math.min(12, Number(dur.toFixed(2))));
      }
      offset += 8 + chunkSize;
    }
    return Math.max(0.8, Number(((wavBuffer.length - 44) / byteRate).toFixed(2)));
  } catch {
    return 2.5;
  }
}

interface ExpressionInput {
  id: string;
  expression: string;
  koreanMeaning: string;
  movie: string;
}

interface SceneInput {
  place: string;
  characters: string;
  situation: string;
  style: string;
  styleNotes?: string;
}

interface BeatInput {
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '32mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // 1. Generate complete 4-beat storyboard (60-70 words, verbatim expressions)
  app.post('/api/storyboard/generate', async (req, res) => {
    try {
      const { expressions, scene } = req.body as {
        expressions: ExpressionInput[];
        scene: SceneInput;
      };

      if (!Array.isArray(expressions) || expressions.length < 5) {
        return res
          .status(400)
          .json({ error: 'Please provide at least 5 English expressions.' });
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
      const normalizedBeats: BeatInput[] = order.map((beatId, idx) => {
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

      return res.json({ beats: normalizedBeats });
    } catch (err) {
      const { status, message } = getFriendlyError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 2. Regenerate a single beat while keeping total words 60-70 and required expressions
  app.post('/api/storyboard/regenerate-beat', async (req, res) => {
    try {
      const { beatId, beats, expressions, scene } = req.body as {
        beatId: 'hook' | 'problem' | 'turn' | 'close';
        beats: BeatInput[];
        expressions: ExpressionInput[];
        scene: SceneInput;
      };

      const targetBeat = beats.find((b) => b.id === beatId);
      if (!targetBeat) {
        return res.status(400).json({ error: 'Invalid beat selected.' });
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
          ? mustInclude
              .map((e) => `"${e.expression}" (${e.movie})`)
              .join(', ')
          : 'Any natural fit from the expression list';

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
      const updatedBeat: BeatInput = {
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
        expressionsUsed:
          parsed.expressionsUsed ?? targetBeat.expressionsUsed,
        moviesUsed: parsed.moviesUsed ?? targetBeat.moviesUsed,
      };

      return res.json({ beat: updatedBeat });
    } catch (err) {
      const { status, message } = getFriendlyError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 3. Prepare Video Production: Consistent Character/Setting Blueprint + Gemini TTS English Voice WAVs
  app.post('/api/video/prepare', async (req, res) => {
    try {
      const { scene, beats } = req.body as {
        scene: SceneInput;
        beats: BeatInput[];
      };

      const ai = getAiClient();
      const ttsAi = getInteractionsClient();

      // Step A: Build unified character & palette blueprint (use cached or default Café lock to minimize API calls)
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
                          description:
                            'One of: Kore, Zephyr, Puck, Charon, Fenrir',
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
                          description:
                            'One of: nervous, tempted, decisive, happy',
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

      // Build speaker -> voice lookup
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

      // Step B: Single-call multi-speaker TTS synthesis for the entire script (avoids RPM bursts!)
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

      if (flatLines.length > 0) {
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
          const uniqueSpeakers = Array.from(
            new Set(flatLines.map((x) => x.line.speaker.trim() || 'Emma'))
          );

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

          let fullAudioBase64 = '';
          if (uniqueSpeakers.length >= 2) {
            const spk1 = uniqueSpeakers[0];
            const spk2 = uniqueSpeakers[1];
            const v1 = voiceMap.get(spk1.toLowerCase()) || 'Kore';
            const v2 = voiceMap.get(spk2.toLowerCase()) || 'Zephyr';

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
            const spk = uniqueSpeakers[0] || 'Emma';
            const v1 = voiceMap.get(spk.toLowerCase()) || 'Kore';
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

        const lineClips = splitWavIntoLineClips(
          fullWavBuf,
          flatLines.map((x) => x.line.text)
        );
        flatLines.forEach((item, idx) => {
          const clip = lineClips[idx];
          if (clip) {
            synthesizedMap.set(item.line.id, clip);
          }
        });
      }

      // Compute clean non-overlapping timestamps inside each beat (0-7, 7-15, 15-23, 23-30)
      const lineAudios: Array<{
        lineId: string;
        beatId: BeatInput['id'];
        speaker: string;
        text: string;
        audioBase64: string;
        durationSec: number;
        startSecInBeat: number;
        endSecInBeat: number;
        globalStartSec: number;
        globalEndSec: number;
      }> = [];

      for (const beat of beats) {
        const beatLen = beat.endSec - beat.startSec;
        const beatItems = beat.lines
          .map((l) => ({
            line: l,
            synth: synthesizedMap.get(l.id),
          }))
          .filter((x) => x.synth);

        let cursor = 0.35;
        const totalSpeech = beatItems.reduce(
          (s, x) => s + (x.synth?.durationSec || 2),
          0
        );
        const gap =
          beatItems.length > 1
            ? Math.max(
                0.22,
                Math.min(0.6, (beatLen - 0.5 - totalSpeech) / (beatItems.length - 1))
              )
            : 0;

        for (const item of beatItems) {
          const rawDur = item.synth!.durationSec;
          const remaining = Math.max(0.5, beatLen - 0.15 - cursor);
          const fittedDur = Math.min(rawDur, remaining);
          const startInBeat = Number(cursor.toFixed(2));
          const endInBeat = Number((cursor + fittedDur).toFixed(2));
          lineAudios.push({
            lineId: item.line.id,
            beatId: beat.id,
            speaker: item.line.speaker,
            text: item.line.text,
            audioBase64: item.synth!.audioBase64,
            durationSec: rawDur,
            startSecInBeat: startInBeat,
            endSecInBeat: endInBeat,
            globalStartSec: Number((beat.startSec + startInBeat).toFixed(2)),
            globalEndSec: Number((beat.startSec + endInBeat).toFixed(2)),
          });
          cursor = endInBeat + gap;
        }
      }

      return res.json({ plan, lineAudios });
    } catch (err) {
      const { status, message } = getFriendlyError(err);
      return res.status(status).json({ error: message });
    }
  });

  // 4. Chunked MP4 Export Endpoints using /usr/bin/ffmpeg
  const exportSessions = new Map<
    string,
    { dir: string; audioFiles: Array<{ path: string; startSec: number }> }
  >();

  app.post('/api/video/export-start', async (req, res) => {
    try {
      const { audioClips } = req.body as {
        audioClips: Array<{ base64: string; startSec: number }>;
      };
      const sessionId = crypto.randomUUID();
      const dir = path.join(os.tmpdir(), `scene30-${sessionId}`);
      await fs.promises.mkdir(dir, { recursive: true });

      const audioFiles: Array<{ path: string; startSec: number }> = [];
      for (let i = 0; i < (audioClips || []).length; i++) {
        const clip = audioClips[i];
        if (!clip.base64) continue;
        const wavPath = path.join(dir, `audio_${i}.wav`);
        await fs.promises.writeFile(wavPath, Buffer.from(clip.base64, 'base64'));
        audioFiles.push({ path: wavPath, startSec: clip.startSec });
      }

      exportSessions.set(sessionId, { dir, audioFiles });
      return res.json({ sessionId });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to start export.',
      });
    }
  });

  app.post('/api/video/export-frames', async (req, res) => {
    try {
      const { sessionId, startIndex, framesBase64 } = req.body as {
        sessionId: string;
        startIndex: number;
        framesBase64: string[];
      };
      const session = exportSessions.get(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Export session not found.' });
      }

      await Promise.all(
        framesBase64.map(async (b64, offset) => {
          const clean = b64.replace(/^data:image\/\w+;base64,/, '');
          const idxStr = String(startIndex + offset).padStart(4, '0');
          const filePath = path.join(session.dir, `frame_${idxStr}.jpg`);
          await fs.promises.writeFile(filePath, Buffer.from(clean, 'base64'));
        })
      );

      return res.json({ ok: true, count: framesBase64.length });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to upload frames.',
      });
    }
  });

  app.post('/api/video/export-finish', async (req, res) => {
    const { sessionId, fps = 20 } = req.body as {
      sessionId: string;
      fps?: number;
    };
    const session = exportSessions.get(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Export session not found.' });
    }

    const outPath = path.join(session.dir, 'scene30-film.mp4');
    try {
      const args: string[] = [
        '-y',
        '-framerate',
        String(fps),
        '-i',
        path.join(session.dir, 'frame_%04d.jpg'),
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=24000:cl=mono:d=30',
      ];

      session.audioFiles.forEach((af) => {
        args.push('-i', af.path);
      });

      if (session.audioFiles.length > 0) {
        const filters: string[] = ['[1:a]atrim=0:30[base]'];
        const mixLabels = ['[base]'];
        session.audioFiles.forEach((af, idx) => {
          const inputIdx = idx + 2;
          const delayMs = Math.max(0, Math.round(af.startSec * 1000));
          const label = `[a${idx}]`;
          filters.push(`[${inputIdx}:a]adelay=${delayMs}:all=1${label}`);
          mixLabels.push(label);
        });
        const totalInputs = mixLabels.length;
        filters.push(
          `${mixLabels.join('')}amix=inputs=${totalInputs}:duration=first,volume=${totalInputs}[aout]`
        );
        args.push(
          '-filter_complex',
          filters.join(';'),
          '-map',
          '0:v',
          '-map',
          '[aout]'
        );
      } else {
        args.push('-map', '0:v', '-map', '1:a');
      }

      args.push(
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-t',
        '30',
        '-movflags',
        '+faststart',
        outPath
      );

      await execFileAsync('ffmpeg', args, { timeout: 60000 });
      const mp4Buffer = await fs.promises.readFile(outPath);

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="scene30-film.mp4"'
      );
      return res.send(mp4Buffer);
    } catch (err) {
      return res.status(500).json({
        error:
          err instanceof Error
            ? `MP4 encoding failed: ${err.message}`
            : 'MP4 encoding failed.',
      });
    } finally {
      exportSessions.delete(sessionId);
      fs.promises
        .rm(session.dir, { recursive: true, force: true })
        .catch(() => {});
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Scene30 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Scene30 server:', err);
  process.exit(1);
});
