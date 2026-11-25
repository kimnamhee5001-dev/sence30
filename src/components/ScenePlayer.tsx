import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { renderSceneFrame } from '../engine/SceneRenderer';
import type { BeatId, StoryboardBeat, VideoProductionBundle } from '../types/scene30';

interface ScenePlayerProps {
  bundle: VideoProductionBundle;
  beats: StoryboardBeat[];
  activeBeatFilter?: BeatId | 'all';
  onBeatChange?: (beatId: BeatId) => void;
}

export const ScenePlayer: React.FC<ScenePlayerProps> = ({
  bundle,
  beats,
  activeBeatFilter = 'all',
  onBeatChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const decodedBuffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const gainNodeRef = useRef<GainNode | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  const rangeStart =
    activeBeatFilter === 'all'
      ? 0
      : beats.find((b) => b.id === activeBeatFilter)?.startSec ?? 0;
  const rangeEnd =
    activeBeatFilter === 'all'
      ? 30
      : beats.find((b) => b.id === activeBeatFilter)?.endSec ?? 30;

  const currentTimeRef = useRef(rangeStart);
  const isPlayingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const playOriginWallRef = useRef<number>(0);
  const playOriginMediaRef = useRef<number>(rangeStart);

  const stopAllAudioSources = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped
      }
    });
    activeSourcesRef.current = [];
  }, []);

  // Decode all WAV base64 strings into Web Audio buffers whenever bundle changes
  useEffect(() => {
    let cancelled = false;
    async function decodeAll() {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return;

      if (!audioCtxRef.current) {
        audioCtxRef.current = new Ctx();
      }
      const ctx = audioCtxRef.current;

      if (!gainNodeRef.current) {
        const gain = ctx.createGain();
        gain.connect(ctx.destination);
        gainNodeRef.current = gain;
      }

      const nextMap = new Map<string, AudioBuffer>();
      for (const item of bundle.lineAudios) {
        if (!item.audioBase64) continue;
        try {
          const bin = atob(item.audioBase64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
          }
          const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
          if (!cancelled) {
            nextMap.set(item.lineId, decoded);
          }
        } catch {
          // skip invalid buffer
        }
      }
      if (!cancelled) {
        decodedBuffersRef.current = nextMap;
      }
    }
    decodeAll();
    return () => {
      cancelled = true;
    };
  }, [bundle]);

  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = isMuted ? 0 : 1;
    }
  }, [isMuted]);

  const drawAtTime = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      renderSceneFrame({
        ctx,
        width: canvas.width,
        height: canvas.height,
        globalTimeSec: t,
        style: bundle.style,
        plan: bundle.plan,
        beats,
        lineAudios: bundle.lineAudios,
      });
    },
    [bundle, beats]
  );

  // Reset playhead when beat filter changes
  useEffect(() => {
    stopAllAudioSources();
    isPlayingRef.current = false;
    setIsPlaying(false);
    currentTimeRef.current = rangeStart;
    setCurrentTime(rangeStart);
    drawAtTime(rangeStart);
  }, [activeBeatFilter, rangeStart, drawAtTime, stopAllAudioSources]);

  const scheduleAudioFrom = useCallback(
    async (fromTimeSec: number) => {
      stopAllAudioSources();
      const ctx = audioCtxRef.current;
      const gain = gainNodeRef.current;
      if (!ctx || !gain) return;

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      gain.gain.value = isMuted ? 0 : 1;

      const now = ctx.currentTime;
      for (const item of bundle.lineAudios) {
        if (item.globalEndSec <= fromTimeSec) continue;
        if (item.globalStartSec >= rangeEnd) continue;

        const buf = decodedBuffersRef.current.get(item.lineId);
        if (!buf) continue;

        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(gain);

        if (item.globalStartSec >= fromTimeSec) {
          const delay = item.globalStartSec - fromTimeSec;
          const maxPlayable = Math.max(0.1, rangeEnd - item.globalStartSec);
          src.start(now + delay, 0, Math.min(buf.duration, maxPlayable));
        } else {
          const offset = fromTimeSec - item.globalStartSec;
          const remaining = Math.max(0.1, buf.duration - offset);
          const maxPlayable = Math.max(0.1, rangeEnd - fromTimeSec);
          src.start(now, offset, Math.min(remaining, maxPlayable));
        }
        activeSourcesRef.current.push(src);
      }
    },
    [bundle.lineAudios, isMuted, rangeEnd, stopAllAudioSources]
  );

  const pause = useCallback(() => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    stopAllAudioSources();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, [stopAllAudioSources]);

  const playFrom = useCallback(
    async (startT: number) => {
      const clamped = Math.max(rangeStart, Math.min(rangeEnd - 0.05, startT));
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      playOriginWallRef.current = performance.now();
      playOriginMediaRef.current = clamped;
      isPlayingRef.current = true;
      setIsPlaying(true);

      await scheduleAudioFrom(clamped);

      const step = (now: number) => {
        if (!isPlayingRef.current) return;
        const elapsed = (now - playOriginWallRef.current) / 1000;
        const t = playOriginMediaRef.current + elapsed;
        if (t >= rangeEnd) {
          currentTimeRef.current = rangeEnd;
          setCurrentTime(rangeEnd);
          drawAtTime(rangeEnd - 0.02);
          pause();
          return;
        }
        currentTimeRef.current = t;
        setCurrentTime(t);
        drawAtTime(t);

        const activeBeat = beats.find((b) => t >= b.startSec && t < b.endSec);
        if (activeBeat && onBeatChange) {
          onBeatChange(activeBeat.id);
        }

        rafRef.current = requestAnimationFrame(step);
      };

      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = requestAnimationFrame(step);
    },
    [beats, drawAtTime, onBeatChange, pause, rangeEnd, rangeStart, scheduleAudioFrom]
  );

  useEffect(() => {
    drawAtTime(currentTimeRef.current);
    return () => {
      pause();
    };
  }, [drawAtTime, pause]);

  const togglePlay = () => {
    if (isPlaying) {
      pause();
    } else {
      const startAt =
        currentTimeRef.current >= rangeEnd - 0.15
          ? rangeStart
          : currentTimeRef.current;
      void playFrom(startAt);
    }
  };

  const handleRestart = () => {
    void playFrom(rangeStart);
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    const wasPlaying = isPlayingRef.current;
    pause();
    currentTimeRef.current = val;
    setCurrentTime(val);
    drawAtTime(val);
    if (wasPlaying) {
      void playFrom(val);
    }
  };

  const formatSec = (s: number) => {
    const sec = Math.max(0, Math.floor(s));
    return `0:${String(sec).padStart(2, '0')}`;
  };

  const currentBeat =
    beats.find((b) => currentTime >= b.startSec && currentTime < b.endSec) ||
    beats[beats.length - 1];

  return (
    <div className="w-full bg-white border border-[#E6E2DA] rounded-2xl overflow-hidden shadow-sm">
      <div className="relative w-full aspect-video bg-[#1E242B]">
        <canvas
          ref={canvasRef}
          width={960}
          height={540}
          onClick={togglePlay}
          className="w-full h-full block cursor-pointer"
          aria-label="Scene30 animated clip player"
        />
        {!isPlaying && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="Play video"
            className="absolute inset-0 flex items-center justify-center bg-black/15 hover:bg-black/25 transition-colors focus-visible:outline-2 focus-visible:outline-white"
          >
            <span className="w-16 h-16 rounded-full bg-white/95 text-[#1E242B] flex items-center justify-center shadow-lg">
              <Play className="w-7 h-7 ml-0.5 fill-current" />
            </span>
          </button>
        )}
      </div>

      {/* Controls & Timeline */}
      <div className="p-4 sm:p-5 space-y-3 bg-white border-t border-[#E6E2DA]">
        <div className="flex items-center justify-between gap-3 text-sm text-[#5A6472]">
          <span className="font-medium text-[#1E242B]">
            {currentBeat.timeRange} · {currentBeat.label}
          </span>
          <span className="font-mono-nums text-xs sm:text-sm">
            {formatSec(currentTime)} / {formatSec(rangeEnd)}
          </span>
        </div>

        <input
          type="range"
          min={rangeStart}
          max={rangeEnd}
          step={0.1}
          value={currentTime}
          onChange={handleScrub}
          aria-label="Video timeline"
          className="w-full h-2 bg-[#E6E2DA] rounded-lg appearance-none cursor-pointer accent-[#2B6E68]"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="min-h-[48px] px-5 py-2.5 rounded-xl bg-[#2B6E68] text-white font-semibold text-base flex items-center gap-2 hover:bg-[#235954] active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-5 h-5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-5 h-5 fill-current" />
                  <span>{activeBeatFilter === 'all' ? 'Play 30s Film' : 'Play Beat'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleRestart}
              aria-label="Restart"
              className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#F3F0EA] text-[#1E242B] font-medium text-base flex items-center gap-2 hover:bg-[#E6E2DA] transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-5 h-5" />
              <span className="hidden sm:inline">Restart</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsMuted((m) => !m)}
            aria-label={isMuted ? 'Unmute voice' : 'Mute voice'}
            className="min-h-[48px] px-4 py-2.5 rounded-xl border border-[#E6E2DA] bg-white text-[#1E242B] font-medium text-base flex items-center gap-2 hover:bg-[#F8F7F4] transition-colors whitespace-nowrap shrink-0"
          >
            {isMuted ? (
              <>
                <VolumeX className="w-5 h-5 text-[#5A6472]" />
                <span>Muted</span>
              </>
            ) : (
              <>
                <Volume2 className="w-5 h-5 text-[#2B6E68]" />
                <span>Voice On</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
