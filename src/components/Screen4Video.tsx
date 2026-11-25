import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Film,
  Loader2,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import { STYLE_OPTIONS } from '../data/defaultStory';
import { ScenePlayer } from './ScenePlayer';
import type {
  BeatId,
  SceneConfig,
  StoryboardBeat,
  VideoProductionBundle,
} from '../types/scene30';

interface Screen4VideoProps {
  scene: SceneConfig;
  beats: StoryboardBeat[];
  bundle: VideoProductionBundle | null;
  isPreparing: boolean;
  prepareError: string | null;
  onPrepareClips: () => Promise<void>;
  onBack: () => void;
  onNext: () => void;
}

export const Screen4Video: React.FC<Screen4VideoProps> = ({
  scene,
  beats,
  bundle,
  isPreparing,
  prepareError,
  onPrepareClips,
  onBack,
  onNext,
}) => {
  const [activeBeatFilter, setActiveBeatFilter] = useState<BeatId | 'all'>('all');
  const [playingBeatId, setPlayingBeatId] = useState<BeatId>('hook');

  const styleInfo = STYLE_OPTIONS.find((s) => s.id === scene.style);

  return (
    <section className="space-y-6 pb-24 sm:pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-[#2B6E68]">
            Step 4 of 5 · 30-Second Animated Video
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#1E242B]">
            Watch your 4 animated beats together
          </h1>
          <p className="text-base text-[#5A6472] max-w-2xl leading-relaxed">
            Style: <span className="font-semibold text-[#1E242B]">{styleInfo?.name}</span> · Natural English voice with word-for-word white subtitles.
          </p>
        </div>

        <button
          type="button"
          disabled={isPreparing}
          onClick={onPrepareClips}
          className="min-h-[48px] px-4 py-2.5 rounded-xl border border-[#E6E2DA] bg-white text-sm sm:text-base font-semibold text-[#1E242B] hover:bg-[#F3F0EA] disabled:opacity-50 transition-colors inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          {isPreparing ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#2B6E68]" />
          ) : (
            <RefreshCw className="w-4 h-4 text-[#2B6E68]" />
          )}
          <span>{bundle ? 'Regenerate Clips & Voice' : 'Generate 4 Clips'}</span>
        </button>
      </div>

      {prepareError && (
        <div className="p-4 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-base">
          {prepareError}
        </div>
      )}

      {isPreparing && !bundle && (
        <div className="bg-white border border-[#E6E2DA] rounded-2xl p-10 text-center space-y-4">
          <Loader2 className="w-10 h-10 animate-spin text-[#2B6E68] mx-auto" />
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-[#1E242B]">
              Creating your 4 beat clips &amp; English voices
            </h2>
            <p className="text-base text-[#5A6472]">
              Locking consistent characters, outfits, and colors across all 30 seconds...
            </p>
          </div>
        </div>
      )}

      {!isPreparing && !bundle && !prepareError && (
        <div className="bg-white border border-[#E6E2DA] rounded-2xl p-8 text-center space-y-4">
          <Film className="w-10 h-10 text-[#2B6E68] mx-auto" />
          <h2 className="text-xl font-bold text-[#1E242B]">
            Ready to generate your 4 animated clips
          </h2>
          <p className="text-base text-[#5A6472] max-w-md mx-auto">
            Click below to generate natural English voiceovers and animate every beat in {styleInfo?.name}.
          </p>
          <button
            type="button"
            onClick={onPrepareClips}
            className="min-h-[52px] px-6 py-3 rounded-xl bg-[#2B6E68] text-white text-base font-semibold hover:bg-[#235954] transition-colors inline-flex items-center gap-2"
          >
            <span>Generate 4 Clips &amp; Voice</span>
          </button>
        </div>
      )}

      {bundle && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Main 30s Player */}
          <div className="lg:col-span-8 space-y-4">
            <ScenePlayer
              bundle={bundle}
              beats={beats}
              activeBeatFilter={activeBeatFilter}
              onBeatChange={setPlayingBeatId}
            />

            {/* Consistent Character Lock Summary */}
            <div className="bg-white border border-[#E6E2DA] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#2B6E68]">
                <UserCheck className="w-4 h-4" />
                <span>Consistent Cast &amp; Palette Locked Across All 4 Beats</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {bundle.plan.characters.map((c) => (
                  <div
                    key={c.name}
                    className="flex items-center gap-3 p-3 rounded-xl bg-[#F8F7F4]"
                  >
                    <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                      <span
                        className="w-5 h-5 rounded-full border border-black/10"
                        style={{ backgroundColor: c.hairColor }}
                      />
                      <span
                        className="w-5 h-5 rounded-full border border-black/10"
                        style={{ backgroundColor: c.apronOrOuterwear }}
                      />
                      <span
                        className="w-5 h-5 rounded-full border border-black/10"
                        style={{ backgroundColor: c.outfitTop }}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1E242B] truncate">
                        {c.name} · {c.role}
                      </p>
                      <p className="text-xs text-[#5A6472] truncate">
                        {c.accessory} · Voice: {c.voiceName}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: 4 Beat Clips Switcher */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#1E242B]">
                Beat Clips
              </h2>
              <button
                type="button"
                onClick={() => setActiveBeatFilter('all')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeBeatFilter === 'all'
                    ? 'bg-[#2B6E68] text-white'
                    : 'bg-white border border-[#E6E2DA] text-[#1E242B] hover:bg-[#F3F0EA]'
                }`}
              >
                Full 30s Sequence
              </button>
            </div>

            <div className="space-y-2.5">
              {beats.map((beat) => {
                const isSelected = activeBeatFilter === beat.id;
                const isCurrentlyPlaying =
                  activeBeatFilter === 'all' && playingBeatId === beat.id;

                return (
                  <button
                    key={beat.id}
                    type="button"
                    onClick={() => setActiveBeatFilter(beat.id)}
                    className={`w-full text-left p-4 rounded-2xl border transition-all ${
                      isSelected
                        ? 'border-[#2B6E68] bg-white ring-2 ring-[#2B6E68]/20'
                        : isCurrentlyPlaying
                          ? 'border-[#2B6E68]/60 bg-white'
                          : 'border-[#E6E2DA] bg-white hover:border-[#C9C3B8]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-mono-nums text-[#5A6472]">
                      <span className="font-semibold text-[#2B6E68]">
                        {beat.timeRange}
                      </span>
                      <span>
                        {isSelected ? 'Single clip mode' : 'Tap to preview beat'}
                      </span>
                    </div>
                    <p className="text-base font-bold text-[#1E242B] mt-1">
                      {beat.label}
                    </p>
                    <p className="text-sm text-[#5A6472] mt-1 line-clamp-2">
                      {beat.lines.map((l) => `${l.speaker}: ${l.text}`).join(' ')}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[52px] px-5 py-3 rounded-xl border border-[#E6E2DA] bg-white text-base font-semibold text-[#1E242B] hover:bg-[#F3F0EA] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
          <span>Back: Storyboard</span>
        </button>

        <button
          type="button"
          disabled={!bundle || isPreparing}
          onClick={onNext}
          className="min-h-[54px] px-7 py-3.5 rounded-xl bg-[#2B6E68] text-white text-base sm:text-lg font-semibold hover:bg-[#235954] disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2.5 whitespace-nowrap shrink-0"
        >
          <span>Next: Final &amp; Download</span>
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </section>
  );
};
