import { renderSceneFrame } from './SceneRenderer';
import type { VideoProductionBundle, StoryboardBeat } from '../types/scene30';

export async function exportScene30Mp4(
  bundle: VideoProductionBundle,
  beats: StoryboardBeat[],
  onProgress: (percent: number, label: string) => void
): Promise<Blob> {
  const fps = 20;
  const totalSeconds = 30;
  const totalFrames = fps * totalSeconds; // 600 frames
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
      })),
    }),
  });

  if (!startRes.ok) {
    const err = await startRes.json().catch(() => ({}));
    throw new Error(err.error || 'Could not start MP4 export.');
  }
  const { sessionId } = (await startRes.json()) as { sessionId: string };

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.');
  }

  // Render and upload in batches of 75 frames (~3.75s per batch)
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
      const err = await chunkRes.json().catch(() => ({}));
      throw new Error(err.error || 'Failed while uploading rendered frames.');
    }
  }

  onProgress(82, 'Mixing voice audio & encoding MP4...');

  const finishRes = await fetch('/api/video/export-finish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, fps }),
  });

  if (!finishRes.ok) {
    const err = await finishRes.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to encode final MP4.');
  }

  onProgress(100, 'Ready!');
  return await finishRes.blob();
}
