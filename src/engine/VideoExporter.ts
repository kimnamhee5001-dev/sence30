import { renderSceneFrame } from './SceneRenderer';
import type { StoryboardBeat, VideoProductionBundle } from '../types/scene30';

export interface ExportedVideoResult {
  blob: Blob;
  filename: string;
  mimeType: string;
}

async function parseJsonSafely(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(
      `Server returned non-JSON response (HTTP ${res.status}): ${text.slice(0, 120)}`
    );
  }
}

async function checkServerMp4Support(): Promise<boolean> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return false;
    const data = await parseJsonSafely(res);
    return Boolean(data.mp4Export);
  } catch {
    return false;
  }
}

async function exportViaServerFfmpeg(
  bundle: VideoProductionBundle,
  beats: StoryboardBeat[],
  onProgress: (percent: number, label: string) => void
): Promise<ExportedVideoResult> {
  const fps = 20;
  const totalSeconds = 30;
  const totalFrames = fps * totalSeconds;
  const width = 960;
  const height = 540;

  onProgress(4, 'Preparing audio tracks...');

  const startRes = await fetch('/api/video/export-start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioClips: bundle.lineAudios.map((a) => ({
        base64: a.audioBase64,
        startSec: a.globalStartSec,
        endSec: a.globalEndSec,
        playbackRate: a.playbackRate || 1,
      })),
    }),
  });

  const startData = await parseJsonSafely(startRes);
  if (!startRes.ok) {
    throw new Error(String(startData.error || 'Could not start MP4 export.'));
  }
  const sessionId = String(startData.sessionId || '');

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.');
  }

  const batchSize = 75;
  for (let start = 0; start < totalFrames; start += batchSize) {
    const end = Math.min(totalFrames, start + batchSize);
    const framesBase64: string[] = [];

    for (let f = start; f < end; f++) {
      const globalTimeSec = f / fps;
      renderSceneFrame({
        ctx,
        width,
        height,
        globalTimeSec,
        style: bundle.style,
        plan: bundle.plan,
        beats,
        lineAudios: bundle.lineAudios,
      });
      framesBase64.push(canvas.toDataURL('image/jpeg', 0.86));
    }

    const pct = Math.round(10 + (end / totalFrames) * 65);
    onProgress(pct, `Rendering video frames (${end}/${totalFrames})...`);

    const chunkRes = await fetch('/api/video/export-frames', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        startIndex: start,
        framesBase64,
      }),
    });

    if (!chunkRes.ok) {
      const errData = await parseJsonSafely(chunkRes);
      throw new Error(
        String(errData.error || 'Failed while uploading rendered frames.')
      );
    }
  }

  onProgress(82, 'Mixing voice audio & encoding MP4...');

  const finishRes = await fetch('/api/video/export-finish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, fps }),
  });

  if (!finishRes.ok) {
    const errData = await parseJsonSafely(finishRes);
    throw new Error(String(errData.error || 'Failed to encode final MP4.'));
  }

  onProgress(100, 'Ready!');
  const blob = await finishRes.blob();
  return {
    blob,
    filename: 'scene30-film.mp4',
    mimeType: 'video/mp4',
  };
}

function pickSupportedRecorderMime(): string {
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

async function exportViaBrowserMediaRecorder(
  bundle: VideoProductionBundle,
  beats: StoryboardBeat[],
  onProgress: (percent: number, label: string) => void
): Promise<ExportedVideoResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video recording is not supported in this browser.');
  }

  const width = 960;
  const height = 540;
  const fps = 24;
  const totalDurationSec = 30;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.');
  }

  onProgress(3, 'Preparing English voice audio...');

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }

  const dest = audioCtx.createMediaStreamDestination();
  const sortedAudios = [...bundle.lineAudios].sort(
    (a, b) => a.globalStartSec - b.globalStartSec
  );
  const decodedClips: Array<{
    buffer: AudioBuffer;
    startSec: number;
    endSec: number;
    playbackRate: number;
  }> = [];

  for (let i = 0; i < sortedAudios.length; i++) {
    const item = sortedAudios[i];
    const nextItem = sortedAudios[i + 1];
    if (!item.audioBase64) continue;
    try {
      const bin = atob(item.audioBase64);
      const bytes = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) {
        bytes[j] = bin.charCodeAt(j);
      }
      const buffer = await audioCtx.decodeAudioData(bytes.buffer.slice(0));
      const hardEnd = Math.min(
        totalDurationSec,
        item.globalEndSec,
        nextItem ? Math.max(item.globalStartSec, nextItem.globalStartSec - 0.06) : totalDurationSec
      );
      decodedClips.push({
        buffer,
        startSec: item.globalStartSec,
        endSec: hardEnd,
        playbackRate: item.playbackRate || 1,
      });
    } catch {
      // skip corrupted audio
    }
  }

  // Draw initial frame before starting captureStream
  renderSceneFrame({
    ctx,
    width,
    height,
    globalTimeSec: 0,
    style: bundle.style,
    plan: bundle.plan,
    beats,
    lineAudios: bundle.lineAudios,
  });

  const canvasStream = canvas.captureStream(fps);
  const combinedTracks = [
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ];
  const combinedStream = new MediaStream(combinedTracks);

  const mimeType = pickSupportedRecorderMime();
  const recorder = mimeType
    ? new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 2_200_000,
      })
    : new MediaRecorder(combinedStream);

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  return new Promise<ExportedVideoResult>((resolve, reject) => {
    let rafId: number | null = null;
    let stopped = false;

    const cleanup = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      canvasStream.getTracks().forEach((t) => t.stop());
      combinedStream.getTracks().forEach((t) => t.stop());
      audioCtx.close().catch(() => {});
    };

    recorder.onerror = () => {
      if (stopped) return;
      stopped = true;
      cleanup();
      reject(new Error('Browser video recording encountered an error.'));
    };

    recorder.onstop = () => {
      if (stopped) return;
      stopped = true;
      cleanup();
      const finalMime = recorder.mimeType || mimeType || 'video/webm';
      const isMp4 = finalMime.includes('mp4');
      const blob = new Blob(chunks, { type: finalMime });
      onProgress(100, 'Ready!');
      resolve({
        blob,
        filename: isMp4 ? 'scene30-film.mp4' : 'scene30-film.webm',
        mimeType: finalMime,
      });
    };

    // Schedule all voice clips strictly inside their non-overlapping windows
    const audioOrigin = audioCtx.currentTime + 0.08;
    if (decodedClips.length === 0) {
      const silentBuf = audioCtx.createBuffer(
        1,
        audioCtx.sampleRate * totalDurationSec,
        audioCtx.sampleRate
      );
      const silentSrc = audioCtx.createBufferSource();
      silentSrc.buffer = silentBuf;
      silentSrc.connect(dest);
      silentSrc.start(audioOrigin, 0, totalDurationSec);
    } else {
      for (const clip of decodedClips) {
        const rate = clip.playbackRate || 1;
        const maxWindowWall = Math.max(0.05, clip.endSec - clip.startSec);
        const playWallDur = Math.min(clip.buffer.duration / rate, maxWindowWall);
        const src = audioCtx.createBufferSource();
        src.buffer = clip.buffer;
        src.playbackRate.value = rate;
        src.connect(dest);
        src.start(audioOrigin + clip.startSec, 0, playWallDur * rate);
      }
    }

    recorder.start(500);

    const tick = () => {
      const elapsedSec = Math.max(0, audioCtx.currentTime - audioOrigin);
      const t = Math.min(totalDurationSec, elapsedSec);

      renderSceneFrame({
        ctx,
        width,
        height,
        globalTimeSec: t,
        style: bundle.style,
        plan: bundle.plan,
        beats,
        lineAudios: bundle.lineAudios,
      });

      const pct = Math.min(98, Math.max(5, Math.round((t / totalDurationSec) * 96) + 3));
      onProgress(
        pct,
        `Recording 30s video with English voice (${Math.floor(t)}s / 30s)...`
      );

      if (elapsedSec >= totalDurationSec) {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  });
}

export async function exportScene30Video(
  bundle: VideoProductionBundle,
  beats: StoryboardBeat[],
  onProgress: (percent: number, label: string) => void
): Promise<ExportedVideoResult> {
  const hasServerMp4 = await checkServerMp4Support();
  if (hasServerMp4) {
    return exportViaServerFfmpeg(bundle, beats, onProgress);
  }
  return exportViaBrowserMediaRecorder(bundle, beats, onProgress);
}
