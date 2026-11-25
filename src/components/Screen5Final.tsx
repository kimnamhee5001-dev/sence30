import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { exportScene30Mp4 } from '../engine/VideoExporter';
import { ScenePlayer } from './ScenePlayer';
import type {
  ExpressionItem,
  StoryboardBeat,
  VideoProductionBundle,
} from '../types/scene30';

interface Screen5FinalProps {
  bundle: VideoProductionBundle | null;
  beats: StoryboardBeat[];
  expressions: ExpressionItem[];
  onBack: () => void;
  onStartOver: () => void;
}

export const Screen5Final: React.FC<Screen5FinalProps> = ({
  bundle,
  beats,
  expressions,
  onBack,
  onStartOver,
}) => {
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportLabel, setExportLabel] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [mp4Url, setMp4Url] = useState<string | null>(null);

  // Revoke object URL when bundle changes or unmounts
  useEffect(() => {
    setMp4Url((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [bundle]);

  useEffect(() => {
    return () => {
      if (mp4Url) URL.revokeObjectURL(mp4Url);
    };
  }, [mp4Url]);

  const triggerDownload = (url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = 'scene30-film.mp4';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownloadMp4 = async () => {
    if (!bundle) return;
    if (mp4Url) {
      triggerDownload(mp4Url);
      return;
    }

    setIsExporting(true);
    setExportError(null);
    setExportProgress(2);
    setExportLabel('Starting video export...');

    try {
      const blob = await exportScene30Mp4(bundle, beats, (pct, lbl) => {
        setExportProgress(pct);
        setExportLabel(lbl);
      });
      const url = URL.createObjectURL(blob);
      setMp4Url(url);
      triggerDownload(url);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Could not export MP4 video.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <section className="space-y-6 pb-24 sm:pb-8">
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-[#2B6E68]">
          Step 5 of 5 · Final Screening
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#1E242B]">
          Your 30-second English film is ready
        </h1>
        <p className="text-base text-[#5A6472] max-w-2xl leading-relaxed">
          Play your finished film with natural English voice and burned-in subtitles, or download it as an MP4 file to review anytime.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Video Playback + Download */}
        <div className="lg:col-span-8 space-y-4">
          {mp4Url ? (
            <div className="w-full bg-white border border-[#E6E2DA] rounded-2xl overflow-hidden shadow-sm">
              <video
                src={mp4Url}
                controls
                playsInline
                className="w-full aspect-video bg-[#1E242B] block"
              />
              <div className="p-4 flex items-center justify-between text-sm text-[#2B6E68] font-medium bg-[#F8F7F4] border-t border-[#E6E2DA]">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  MP4 encoded (30s · English Voice + Burned-In Subtitles)
                </span>
              </div>
            </div>
          ) : bundle ? (
            <ScenePlayer bundle={bundle} beats={beats} activeBeatFilter="all" />
          ) : null}

          {exportError && (
            <div className="p-4 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-base">
              {exportError}
            </div>
          )}

          {isExporting && (
            <div className="bg-white border border-[#E6E2DA] rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-sm font-semibold text-[#1E242B]">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#2B6E68]" />
                  <span>{exportLabel}</span>
                </span>
                <span className="font-mono-nums text-[#2B6E68]">
                  {exportProgress}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#EFECE6] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#2B6E68] transition-all duration-200"
                  style={{ width: `${exportProgress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <button
              type="button"
              disabled={!bundle || isExporting}
              onClick={handleDownloadMp4}
              className="min-h-[56px] px-7 py-3.5 rounded-xl bg-[#2B6E68] text-white text-base sm:text-lg font-semibold hover:bg-[#235954] disabled:opacity-50 active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2.5 whitespace-nowrap shrink-0"
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Preparing MP4...</span>
                </>
              ) : (
                <>
                  <Download className="w-5 h-5" />
                  <span>{mp4Url ? 'Download MP4 Again' : 'Download 30s Video (MP4)'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onBack}
              className="min-h-[52px] px-5 py-3 rounded-xl border border-[#E6E2DA] bg-white text-base font-semibold text-[#1E242B] hover:bg-[#F3F0EA] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
              <span>Back to Video Studio</span>
            </button>

            <button
              type="button"
              onClick={onStartOver}
              className="min-h-[52px] px-5 py-3 rounded-xl border border-[#E6E2DA] bg-white text-base font-medium text-[#5A6472] hover:text-[#1E242B] hover:bg-[#F3F0EA] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              <span>New Story</span>
            </button>
          </div>
        </div>

        {/* Right: Study Card of Expressions Learned */}
        <aside className="lg:col-span-4 bg-white border border-[#E6E2DA] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[#1E242B]">
              Expressions in This Film
            </h2>
            <p className="text-sm text-[#5A6472]">
              Review each movie expression you practiced today.
            </p>
          </div>

          <ul className="divide-y divide-[#E6E2DA]">
            {expressions
              .filter((e) => e.expression.trim())
              .map((item) => (
                <li key={item.id} className="py-3 first:pt-1 last:pb-1 space-y-0.5">
                  <p className="text-base font-bold text-[#1E242B]">
                    {item.expression}
                  </p>
                  <p className="text-sm text-[#5A6472]">
                    {item.koreanMeaning}
                    {item.movie.trim() ? ` · ${item.movie}` : ''}
                  </p>
                </li>
              ))}
          </ul>
        </aside>
      </div>

      {/* Required Credit Line */}
      <footer className="pt-6 border-t border-[#E6E2DA] text-center">
        <p className="text-base font-semibold text-[#1E242B]">
          Made with Google AI Studio · Script by kimnamhee
        </p>
      </footer>
    </section>
  );
};
