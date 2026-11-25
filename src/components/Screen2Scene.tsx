import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Film, Loader2 } from 'lucide-react';
import { STYLE_OPTIONS } from '../data/defaultStory';
import type { SceneConfig, VideoStyleId } from '../types/scene30';

interface Screen2SceneProps {
  scene: SceneConfig;
  onChange: (next: SceneConfig) => void;
  isGeneratingStoryboard: boolean;
  onBack: () => void;
  onGenerateAndNext: () => void;
  onKeepCurrentAndNext: () => void;
}

export const Screen2Scene: React.FC<Screen2SceneProps> = ({
  scene,
  onChange,
  isGeneratingStoryboard,
  onBack,
  onGenerateAndNext,
  onKeepCurrentAndNext,
}) => {
  const [failedImgs, setFailedImgs] = useState<Record<string, boolean>>({});

  const updateField = <K extends keyof SceneConfig>(
    key: K,
    value: SceneConfig[K]
  ) => {
    onChange({ ...scene, [key]: value });
  };

  return (
    <section className="space-y-6 pb-24 sm:pb-8">
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-[#2B6E68]">
          Step 2 of 5 · Scene & Style
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#1E242B]">
          Set your place, characters, and animation style
        </h1>
        <p className="text-base text-[#5A6472] max-w-2xl leading-relaxed">
          Describe the everyday setting and pick one visual style. Characters, outfits, and colors stay consistent across every beat.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Scene Details */}
        <div className="lg:col-span-6 bg-white border border-[#E6E2DA] rounded-2xl p-5 sm:p-6 space-y-4">
          <div>
            <label
              htmlFor="scene-place"
              className="block text-base font-semibold text-[#1E242B] mb-1.5"
            >
              Place
            </label>
            <input
              id="scene-place"
              type="text"
              value={scene.place}
              onChange={(e) => updateField('place', e.target.value)}
              placeholder="A small dessert café near a university."
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-[#E6E2DA] bg-[#F8F7F4] text-base text-[#1E242B] focus:bg-white focus:border-[#2B6E68] focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="scene-characters"
              className="block text-base font-semibold text-[#1E242B] mb-1.5"
            >
              Characters
            </label>
            <textarea
              id="scene-characters"
              rows={3}
              value={scene.characters}
              onChange={(e) => updateField('characters', e.target.value)}
              placeholder="Emma, a university student..."
              className="w-full px-4 py-3 rounded-xl border border-[#E6E2DA] bg-[#F8F7F4] text-base text-[#1E242B] leading-relaxed focus:bg-white focus:border-[#2B6E68] focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="scene-situation"
              className="block text-base font-semibold text-[#1E242B] mb-1.5"
            >
              Situation
            </label>
            <textarea
              id="scene-situation"
              rows={4}
              value={scene.situation}
              onChange={(e) => updateField('situation', e.target.value)}
              placeholder="Describe what happens in the 30-second clip..."
              className="w-full px-4 py-3 rounded-xl border border-[#E6E2DA] bg-[#F8F7F4] text-base text-[#1E242B] leading-relaxed focus:bg-white focus:border-[#2B6E68] focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="scene-style-notes"
              className="block text-base font-semibold text-[#1E242B] mb-1.5"
            >
              Mood & Color Notes
            </label>
            <input
              id="scene-style-notes"
              type="text"
              value={scene.styleNotes}
              onChange={(e) => updateField('styleNotes', e.target.value)}
              placeholder="Warm pastel colors, expressive faces..."
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-[#E6E2DA] bg-[#F8F7F4] text-base text-[#1E242B] focus:bg-white focus:border-[#2B6E68] focus:outline-none transition-colors"
            />
          </div>
        </div>

        {/* Right: Style Menu */}
        <div className="lg:col-span-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-[#1E242B]">
              Visual Style Menu
            </h2>
            <span className="text-sm text-[#5A6472]">Choose 1 style</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {STYLE_OPTIONS.map((opt) => {
              const selected = scene.style === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateField('style', opt.id as VideoStyleId)}
                  className={`text-left rounded-2xl overflow-hidden border transition-all focus-visible:outline-2 focus-visible:outline-[#2B6E68] ${
                    selected
                      ? 'border-[#2B6E68] ring-2 ring-[#2B6E68]/25 bg-white'
                      : 'border-[#E6E2DA] bg-white hover:border-[#C9C3B8]'
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full bg-[#EFECE6] overflow-hidden">
                    {!failedImgs[opt.id] ? (
                      <img
                        src={opt.previewImage}
                        alt={`${opt.name} style preview`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImgs((prev) => ({ ...prev, [opt.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#5A6472] bg-gradient-to-br from-[#F3EFE6] to-[#E6E0D3]">
                        <Film className="w-7 h-7" />
                        <span className="text-sm font-medium">{opt.name}</span>
                      </div>
                    )}
                    {selected && (
                      <span className="absolute top-3 right-3 w-8 h-8 rounded-full bg-[#2B6E68] text-white flex items-center justify-center shadow-md">
                        <Check className="w-4 h-4 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <div className="p-4 space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-base font-bold text-[#1E242B]">
                        {opt.name}
                      </span>
                      <span className="text-xs font-medium text-[#2B6E68]">
                        {opt.subtitle}
                      </span>
                    </div>
                    <p className="text-sm text-[#5A6472] leading-snug">
                      {opt.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[52px] px-5 py-3 rounded-xl border border-[#E6E2DA] bg-white text-base font-semibold text-[#1E242B] hover:bg-[#F3F0EA] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
          <span>Back: Expressions</span>
        </button>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <button
            type="button"
            disabled={isGeneratingStoryboard}
            onClick={onGenerateAndNext}
            className="min-h-[52px] px-5 py-3 rounded-xl border border-[#2B6E68] bg-white text-[#2B6E68] text-base font-semibold hover:bg-[#2B6E68]/5 disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            {isGeneratingStoryboard ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Drafting Beats...</span>
              </>
            ) : (
              <span>Draft Fresh Storyboard</span>
            )}
          </button>

          <button
            type="button"
            disabled={isGeneratingStoryboard}
            onClick={onKeepCurrentAndNext}
            className="min-h-[54px] px-7 py-3.5 rounded-xl bg-[#2B6E68] text-white text-base sm:text-lg font-semibold hover:bg-[#235954] disabled:opacity-50 active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <span>Next: Storyboard</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    </section>
  );
};
