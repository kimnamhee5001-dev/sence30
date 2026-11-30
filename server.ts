import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  generateStoryboard,
  getFriendlyError,
  prepareVideoProduction,
  regenerateStoryboardBeat,
  type BeatInput,
  type ExpressionInput,
  type SceneInput,
} from './lib/scene30Api.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '32mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mp4Export: true,
      hasGeminiKey: Boolean(
        (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim()
      ),
    });
  });

  app.post('/api/storyboard/generate', async (req, res) => {
    try {
      const { expressions, scene } = req.body as {
        expressions: ExpressionInput[];
        scene: SceneInput;
      };
      const beats = await generateStoryboard(expressions, scene);
      return res.json({ beats });
    } catch (err) {
      const { status, message } = getFriendlyError(err);
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/storyboard/regenerate-beat', async (req, res) => {
    try {
      const { beatId, beats, expressions, scene } = req.body as {
        beatId: BeatInput['id'];
        beats: BeatInput[];
        expressions: ExpressionInput[];
        scene: SceneInput;
      };
      const beat = await regenerateStoryboardBeat(
        beatId,
        beats,
        expressions,
        scene
      );
      return res.json({ beat });
    } catch (err) {
      const { status, message } = getFriendlyError(err);
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/video/prepare', async (req, res) => {
    try {
      const { scene, beats } = req.body as {
        scene: SceneInput;
        beats: BeatInput[];
      };
      const result = await prepareVideoProduction(scene, beats);
      return res.json(result);
    } catch (err) {
      const { status, message } = getFriendlyError(err);
      return res.status(status).json({ error: message });
    }
  });

  const exportSessions = new Map<
    string,
    {
      dir: string;
      audioFiles: Array<{
        path: string;
        startSec: number;
        endSec: number;
        playbackRate: number;
      }>;
    }
  >();

  app.post('/api/video/export-start', async (req, res) => {
    try {
      const { audioClips } = req.body as {
        audioClips: Array<{
          base64: string;
          startSec: number;
          endSec?: number;
          playbackRate?: number;
        }>;
      };
      const sessionId = crypto.randomUUID();
      const dir = path.join(os.tmpdir(), `scene30-${sessionId}`);
      await fs.promises.mkdir(dir, { recursive: true });

      const sortedClips = [...(audioClips || [])].sort(
        (a, b) => a.startSec - b.startSec
      );
      const audioFiles: Array<{
        path: string;
        startSec: number;
        endSec: number;
        playbackRate: number;
      }> = [];
      for (let i = 0; i < sortedClips.length; i++) {
        const clip = sortedClips[i];
        if (!clip.base64) continue;
        const wavPath = path.join(dir, `audio_${i}.wav`);
        await fs.promises.writeFile(wavPath, Buffer.from(clip.base64, 'base64'));
        const nextClip = sortedClips[i + 1];
        const hardEnd = Math.min(
          30,
          typeof clip.endSec === 'number' ? clip.endSec : 30,
          nextClip ? Math.max(clip.startSec, nextClip.startSec - 0.06) : 30
        );
        audioFiles.push({
          path: wavPath,
          startSec: clip.startSec,
          endSec: hardEnd,
          playbackRate:
            typeof clip.playbackRate === 'number' && clip.playbackRate > 0.5
              ? clip.playbackRate
              : 1,
        });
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
          const maxWallDur = Math.max(0.1, af.endSec - af.startSec);
          const rate = af.playbackRate || 1;
          const atempoPart =
            Math.abs(rate - 1) > 0.01 ? `atempo=${rate.toFixed(3)},` : '';
          const label = `[a${idx}]`;
          filters.push(
            `[${inputIdx}:a]${atempoPart}atrim=0:${maxWallDur.toFixed(3)},asetpts=PTS-STARTPTS,adelay=${delayMs}:all=1${label}`
          );
          mixLabels.push(label);
        });
        const totalInputs = mixLabels.length;
        filters.push(
          `${mixLabels.join('')}amix=inputs=${totalInputs}:duration=first:normalize=0[aout]`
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

  // Always return JSON for unknown /api routes rather than HTML fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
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
