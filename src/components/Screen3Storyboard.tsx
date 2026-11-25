import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  countStoryboardWords,
  findMissingExpressions,
} from '../data/defaultStory';
import type {
  BeatId,
  DialogueLine,
  ExpressionItem,
  StoryboardBeat,
} from '../types/scene30';

interface Screen3StoryboardProps {
  beats: StoryboardBeat[];
  expressions: ExpressionItem[];
  onChangeBeats: (next: StoryboardBeat[]) => void;
  onRegenerateBeat: (beatId: BeatId) => Promise<void>;
  onRegenerateAll: () => Promise<void>;
  regeneratingBeatId: BeatId | null;
  isRegeneratingAll: boolean;
  onBack: () => void;
  onNext: () => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HighlightedText: React.FC<{
  text: string;
  expressions: ExpressionItem[];
}> = ({ text, expressions }) => {
  const phrases = useMemo(
    () =>
      expressions
        .map((e) => e.expression.trim())
        .filter(Boolean)
        .sort((a, b) => b.length - a.length),
    [expressions]
  );

  if (phrases.length === 0) return <>{text}</>;

  const pattern = new RegExp(`(${phrases.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);

  return (
    <>
      {parts.map((part, idx) => {
        const isMatch = phrases.some(
          (p) => p.toLowerCase() === part.toLowerCase()
        );
        if (isMatch) {
          return (
            <mark
              key={idx}
              className="bg-[#FEF3C7] text-[#92400E] px-1.5 py-0.5 rounded-md font-semibold underline decoration-[#D97706]/50 underline-offset-2"
            >
              {part}
            </mark>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </>
  );
};

export const Screen3Storyboard: React.FC<Screen3StoryboardProps> = ({
  beats,
  expressions,
  onChangeBeats,
  onRegenerateBeat,
  onRegenerateAll,
  regeneratingBeatId,
  isRegeneratingAll,
  onBack,
  onNext,
}) => {
  const [editingBeatId, setEditingBeatId] = useState<BeatId | null>(null);

  const totalWords = useMemo(() => countStoryboardWords(beats), [beats]);
  const wordInRange = totalWords >= 60 && totalWords <= 70;
  const missingExpressions = useMemo(
    () => findMissingExpressions(beats, expressions),
    [beats, expressions]
  );

  const updateBeat = (beatId: BeatId, updater: (b: StoryboardBeat) => StoryboardBeat) => {
    onChangeBeats(beats.map((b) => (b.id === beatId ? updater(b) : b)));
  };

  const handleLineChange = (
    beatId: BeatId,
    lineId: string,
    field: keyof DialogueLine,
    value: string
  ) => {
    updateBeat(beatId, (beat) => {
      const nextLines = beat.lines.map((l) =>
        l.id === lineId ? { ...l, [field]: value } : l
      );
      const joined = nextLines.map((l) => l.text.toLowerCase()).join(' ');
      const matched = expressions.filter(
        (e) => e.expression.trim() && joined.includes(e.expression.trim().toLowerCase())
      );
      return {
        ...beat,
        lines: nextLines,
        expressionsUsed: matched.map((m) => m.expression),
        moviesUsed: Array.from(new Set(matched.map((m) => m.movie).filter(Boolean))),
      };
    });
  };

  const handleAddLine = (beatId: BeatId) => {
    updateBeat(beatId, (beat) => ({
      ...beat,
      lines: [
        ...beat.lines,
        {
          id: `line-${beatId}-${Date.now()}`,
          speaker: 'Emma',
          text: '',
          emotion: 'warm',
        },
      ],
    }));
  };

  const handleRemoveLine = (beatId: BeatId, lineId: string) => {
    updateBeat(beatId, (beat) => {
      if (beat.lines.length <= 1) return beat;
      return {
        ...beat,
        lines: beat.lines.filter((l) => l.id !== lineId),
      };
    });
  };

  return (
    <section className="space-y-6 pb-24 sm:pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-[#2B6E68]">
            Step 3 of 5 · 4-Beat Storyboard
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#1E242B]">
            Review or edit your 30-second script
          </h1>
          <p className="text-base text-[#5A6472] max-w-2xl leading-relaxed">
            Your 30 seconds are split into 4 story beats. Highlighted phrases match your exact typed expressions.
          </p>
        </div>

        <button
          type="button"
          disabled={isRegeneratingAll || regeneratingBeatId !== null}
          onClick={onRegenerateAll}
          className="min-h-[48px] px-4 py-2.5 rounded-xl border border-[#E6E2DA] bg-white text-sm sm:text-base font-semibold text-[#1E242B] hover:bg-[#F3F0EA] disabled:opacity-50 transition-colors inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          {isRegeneratingAll ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#2B6E68]" />
          ) : (
            <RefreshCw className="w-4 h-4 text-[#2B6E68]" />
          )}
          <span>Regenerate All Beats</span>
        </button>
      </div>

      {/* Live Script Health Summary */}
      <div className="bg-white border border-[#E6E2DA] rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {wordInRange ? (
            <CheckCircle2 className="w-5 h-5 text-[#2B6E68] shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-[#B45309] shrink-0" />
          )}
          <div className="text-base">
            <span className="font-semibold text-[#1E242B] font-mono-nums">
              {totalWords} spoken words
            </span>
            <span className="text-[#5A6472] ml-2">
              {wordInRange
                ? '· Right in the 60–70 word target'
                : '· Target is 60–70 words for natural 30s pacing'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 text-sm sm:text-base">
          {missingExpressions.length === 0 ? (
            <span className="text-[#2B6E68] font-medium inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              All {expressions.filter((e) => e.expression.trim()).length} expressions used verbatim
            </span>
          ) : (
            <span className="text-[#B45309] font-medium inline-flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              Missing: {missingExpressions.map((m) => `"${m.expression}"`).join(', ')}
            </span>
          )}
        </div>
      </div>

      {/* 4 Beat Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {beats.map((beat) => {
          const isEditing = editingBeatId === beat.id;
          const isRegenerating = regeneratingBeatId === beat.id;

          return (
            <article
              key={beat.id}
              className="bg-white border border-[#E6E2DA] rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4"
            >
              <div className="space-y-4">
                {/* Clean unboxed header metadata */}
                <div className="flex items-center justify-between gap-3 border-b border-[#E6E2DA]/80 pb-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm text-[#5A6472]">
                      <span className="font-mono-nums font-semibold text-[#2B6E68]">
                        {beat.timeRange}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {beat.moviesUsed.length > 0
                          ? beat.moviesUsed.join(', ')
                          : 'Story beat'}
                      </span>
                    </div>
                    <h2 className="text-xl font-bold text-[#1E242B] mt-0.5">
                      {beat.label}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingBeatId(isEditing ? null : beat.id)
                      }
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E6E2DA] bg-[#F8F7F4] text-sm font-semibold text-[#1E242B] hover:bg-[#EFECE6] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {isEditing ? (
                        <>
                          <Save className="w-4 h-4 text-[#2B6E68]" />
                          <span>Done</span>
                        </>
                      ) : (
                        <>
                          <Pencil className="w-4 h-4 text-[#5A6472]" />
                          <span>Edit</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isRegenerating || isRegeneratingAll}
                      onClick={() => onRegenerateBeat(beat.id)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#E6E2DA] bg-white text-sm font-semibold text-[#2B6E68] hover:bg-[#2B6E68]/5 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {isRegenerating ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <RefreshCw className="w-4 h-4" />
                      )}
                      <span>Regenerate</span>
                    </button>
                  </div>
                </div>

                {/* Scene Description */}
                <div>
                  <h3 className="text-xs font-semibold text-[#5A6472] mb-1.5">
                    Scene description
                  </h3>
                  {isEditing ? (
                    <textarea
                      rows={2}
                      value={beat.sceneDescription}
                      onChange={(e) =>
                        updateBeat(beat.id, (b) => ({
                          ...b,
                          sceneDescription: e.target.value,
                        }))
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E2DA] bg-[#F8F7F4] text-base text-[#1E242B] focus:bg-white focus:border-[#2B6E68] focus:outline-none"
                    />
                  ) : (
                    <p className="text-base text-[#5A6472] leading-relaxed">
                      {beat.sceneDescription}
                    </p>
                  )}
                </div>

                {/* English Lines & Subtitles */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-[#5A6472]">
                    English lines &amp; subtitles
                  </h3>

                  {isEditing ? (
                    <div className="space-y-2.5">
                      {beat.lines.map((line) => (
                        <div
                          key={line.id}
                          className="p-3 rounded-xl bg-[#F8F7F4] border border-[#E6E2DA] space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={line.speaker}
                              onChange={(e) =>
                                handleLineChange(
                                  beat.id,
                                  line.id,
                                  'speaker',
                                  e.target.value
                                )
                              }
                              aria-label="Speaker name"
                              className="w-28 min-h-[40px] px-3 py-1.5 rounded-lg border border-[#E6E2DA] bg-white text-sm font-semibold text-[#1E242B]"
                            />
                            {beat.lines.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleRemoveLine(beat.id, line.id)
                                }
                                aria-label="Remove line"
                                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#5A6472] hover:text-[#B91C1C]"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                          <textarea
                            rows={2}
                            value={line.text}
                            onChange={(e) =>
                              handleLineChange(
                                beat.id,
                                line.id,
                                'text',
                                e.target.value
                              )
                            }
                            aria-label="Spoken English line"
                            className="w-full px-3 py-2 rounded-lg border border-[#E6E2DA] bg-white text-base text-[#1E242B] focus:border-[#2B6E68] focus:outline-none"
                          />
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => handleAddLine(beat.id)}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg text-sm font-semibold text-[#2B6E68] hover:bg-[#2B6E68]/10 inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Add Line</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5 bg-[#F8F7F4] rounded-xl p-4">
                      {beat.lines.map((line) => (
                        <div key={line.id} className="space-y-1">
                          <p className="text-base sm:text-lg text-[#1E242B] leading-relaxed">
                            <span className="font-bold text-[#2B6E68] mr-1.5">
                              {line.speaker}:
                            </span>
                            <HighlightedText
                              text={line.text}
                              expressions={expressions}
                            />
                          </p>
                          <p className="text-sm text-[#5A6472]">
                            Subtitle: <HighlightedText text={line.text} expressions={expressions} />
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Expressions footer */}
              <div className="pt-2 border-t border-[#E6E2DA]/60 text-sm text-[#5A6472] flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium text-[#1E242B]">Expressions:</span>
                <span>
                  {beat.expressionsUsed.length > 0
                    ? beat.expressionsUsed.join(', ')
                    : 'None detected yet'}
                </span>
              </div>
            </article>
          );
        })}
      </div>

      {/* Bottom Actions */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[52px] px-5 py-3 rounded-xl border border-[#E6E2DA] bg-white text-base font-semibold text-[#1E242B] hover:bg-[#F3F0EA] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
          <span>Back: Scene Setup</span>
        </button>

        <button
          type="button"
          onClick={onNext}
          className="min-h-[54px] px-7 py-3.5 rounded-xl bg-[#2B6E68] text-white text-base sm:text-lg font-semibold hover:bg-[#235954] active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2.5 whitespace-nowrap shrink-0"
        >
          <span>Next: Create 30s Video</span>
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </section>
  );
};
