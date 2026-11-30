import { useCallback, useState } from 'react';
import { Clapperboard, Film, Layers, ListChecks, Sparkles } from 'lucide-react';
import {
  DEFAULT_EXPRESSIONS,
  DEFAULT_SCENE,
  DEFAULT_STORYBOARD,
} from './data/defaultStory';
import { Screen1Input } from './components/Screen1Input';
import { Screen2Scene } from './components/Screen2Scene';
import { Screen3Storyboard } from './components/Screen3Storyboard';
import { Screen4Video } from './components/Screen4Video';
import { Screen5Final } from './components/Screen5Final';
import type {
  AppStep,
  BeatId,
  ExpressionItem,
  ProductionPlan,
  SceneConfig,
  StoryboardBeat,
  SynthesizedLineAudio,
  VideoProductionBundle,
} from './types/scene30';

const STEPS: Array<{ id: AppStep; label: string; shortLabel: string }> = [
  { id: 'input', label: '1. Input', shortLabel: 'Input' },
  { id: 'scene', label: '2. Scene', shortLabel: 'Scene' },
  { id: 'storyboard', label: '3. Storyboard', shortLabel: 'Story' },
  { id: 'video', label: '4. Video', shortLabel: 'Video' },
  { id: 'final', label: '5. Final', shortLabel: 'Final' },
];

async function postJson<T>(url: string, payload: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const rawText = await res.text();
  let parsed: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new Error(
        `API ${url} returned invalid JSON (HTTP ${res.status}): ${rawText.slice(0, 140)}`
      );
    }
  }

  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed.error === 'string'
        ? parsed.error
        : `Request to ${url} failed with HTTP ${res.status}.`;
    throw new Error(errMsg);
  }

  if (!parsed) {
    throw new Error(`API ${url} returned an empty response (HTTP ${res.status}).`);
  }

  return parsed as T;
}

export default function App() {
  const [step, setStep] = useState<AppStep>('input');
  const [expressions, setExpressions] =
    useState<ExpressionItem[]>(DEFAULT_EXPRESSIONS);
  const [scene, setScene] = useState<SceneConfig>(DEFAULT_SCENE);
  const [beats, setBeats] = useState<StoryboardBeat[]>(DEFAULT_STORYBOARD);

  const [bundle, setBundle] = useState<VideoProductionBundle | null>(null);
  const [bundleSignature, setBundleSignature] = useState<string>('');

  const [isGeneratingStoryboard, setIsGeneratingStoryboard] = useState(false);
  const [regeneratingBeatId, setRegeneratingBeatId] = useState<BeatId | null>(
    null
  );
  const [isPreparingVideo, setIsPreparingVideo] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [prepareError, setPrepareError] = useState<string | null>(null);

  const computeSignature = useCallback(
    (s: SceneConfig, b: StoryboardBeat[]) =>
      JSON.stringify({
        place: s.place,
        characters: s.characters,
        situation: s.situation,
        beats: b.map((beat) => ({
          id: beat.id,
          lines: beat.lines.map((l) => ({ speaker: l.speaker, text: l.text })),
        })),
      }),
    []
  );

  const handleResetSample = () => {
    setExpressions(DEFAULT_EXPRESSIONS);
    setScene(DEFAULT_SCENE);
    setBeats(DEFAULT_STORYBOARD);
    setBundle(null);
    setBundleSignature('');
    setGlobalError(null);
    setPrepareError(null);
    setStep('input');
  };

  const handleSceneChange = (nextScene: SceneConfig) => {
    setScene(nextScene);
    if (bundle && nextScene.style !== bundle.style) {
      setBundle({ ...bundle, style: nextScene.style });
    }
  };

  const handleGenerateStoryboard = async () => {
    setIsGeneratingStoryboard(true);
    setGlobalError(null);
    try {
      const data = await postJson<{ beats: StoryboardBeat[] }>(
        '/api/storyboard/generate',
        { expressions, scene }
      );
      setBeats(data.beats);
      setBundle(null);
      setBundleSignature('');
      setStep('storyboard');
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Failed to generate storyboard.'
      );
    } finally {
      setIsGeneratingStoryboard(false);
    }
  };

  const handleRegenerateBeat = async (beatId: BeatId) => {
    setRegeneratingBeatId(beatId);
    setGlobalError(null);
    try {
      const data = await postJson<{ beat: StoryboardBeat }>(
        '/api/storyboard/regenerate-beat',
        { beatId, beats, expressions, scene }
      );
      setBeats((prev) =>
        prev.map((b) => (b.id === beatId ? data.beat : b))
      );
      setBundle(null);
      setBundleSignature('');
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Failed to regenerate beat.'
      );
    } finally {
      setRegeneratingBeatId(null);
    }
  };

  const prepareVideoProduction = useCallback(async () => {
    setIsPreparingVideo(true);
    setPrepareError(null);
    try {
      const data = await postJson<{
        plan: ProductionPlan;
        lineAudios: SynthesizedLineAudio[];
      }>('/api/video/prepare', { scene, beats });
      const nextBundle: VideoProductionBundle = {
        plan: data.plan,
        style: scene.style,
        lineAudios: data.lineAudios,
        generatedAt: Date.now(),
      };
      setBundle(nextBundle);
      setBundleSignature(computeSignature(scene, beats));
    } catch (err) {
      setPrepareError(
        err instanceof Error ? err.message : 'Failed to prepare video clips.'
      );
    } finally {
      setIsPreparingVideo(false);
    }
  }, [beats, computeSignature, scene]);

  const navigateToStep = (target: AppStep) => {
    setGlobalError(null);
    if (target === 'video' || target === 'final') {
      const sig = computeSignature(scene, beats);
      if (!bundle || bundleSignature !== sig) {
        setStep(target);
        void prepareVideoProduction();
        return;
      }
    }
    setStep(target);
  };

  const renderMobileIcon = (id: AppStep) => {
    switch (id) {
      case 'input':
        return <ListChecks className="w-5 h-5" />;
      case 'scene':
        return <Sparkles className="w-5 h-5" />;
      case 'storyboard':
        return <Layers className="w-5 h-5" />;
      case 'video':
        return <Film className="w-5 h-5" />;
      case 'final':
        return <Clapperboard className="w-5 h-5" />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F7F4] text-[#1E242B]">
      {/* Top Bar Contract: 3 clean zones (Brand — 5 nav links — 1 primary action) */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-[#F8F7F4]/95 backdrop-blur-md border-b border-[#E6E2DA]">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigateToStep('input')}
            className="text-xl sm:text-2xl font-bold tracking-tight text-[#1E242B] font-display whitespace-nowrap shrink-0 cursor-pointer"
          >
            Scene30
          </button>

          <nav
            aria-label="Workflow steps"
            className="hidden md:flex items-center gap-6 text-sm font-semibold"
          >
            {STEPS.map((s) => {
              const active = step === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => navigateToStep(s.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#2B6E68] text-[#2B6E68]'
                      : 'border-transparent text-[#5A6472] hover:text-[#1E242B]'
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleResetSample}
              className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#2B6E68] text-white text-sm font-semibold hover:bg-[#235954] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset Sample
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8">
        {globalError && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-base flex items-center justify-between gap-4"
          >
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="text-sm font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {step === 'input' && (
          <Screen1Input
            expressions={expressions}
            onChange={setExpressions}
            onResetSample={handleResetSample}
            onNext={() => navigateToStep('scene')}
          />
        )}

        {step === 'scene' && (
          <Screen2Scene
            scene={scene}
            onChange={handleSceneChange}
            isGeneratingStoryboard={isGeneratingStoryboard}
            onBack={() => navigateToStep('input')}
            onGenerateAndNext={handleGenerateStoryboard}
            onKeepCurrentAndNext={() => navigateToStep('storyboard')}
          />
        )}

        {step === 'storyboard' && (
          <Screen3Storyboard
            beats={beats}
            expressions={expressions}
            onChangeBeats={(next) => {
              setBeats(next);
              setBundle(null);
              setBundleSignature('');
            }}
            onRegenerateBeat={handleRegenerateBeat}
            onRegenerateAll={handleGenerateStoryboard}
            regeneratingBeatId={regeneratingBeatId}
            isRegeneratingAll={isGeneratingStoryboard}
            onBack={() => navigateToStep('scene')}
            onNext={() => navigateToStep('video')}
          />
        )}

        {step === 'video' && (
          <Screen4Video
            scene={scene}
            beats={beats}
            bundle={bundle}
            isPreparing={isPreparingVideo}
            prepareError={prepareError}
            onPrepareClips={prepareVideoProduction}
            onBack={() => navigateToStep('storyboard')}
            onNext={() => navigateToStep('final')}
          />
        )}

        {step === 'final' && (
          <Screen5Final
            bundle={bundle}
            beats={beats}
            expressions={expressions}
            isPreparing={isPreparingVideo}
            prepareError={prepareError}
            onPrepareClips={prepareVideoProduction}
            onBack={() => navigateToStep('video')}
            onStartOver={handleResetSample}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb-Zone Navigation (total sticky top+bottom < 15% mobile height) */}
      <nav
        aria-label="Mobile workflow tabs"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-[#E6E2DA] grid grid-cols-5 items-center"
      >
        {STEPS.map((s) => {
          const active = step === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => navigateToStep(s.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-[#2B6E68]' : 'text-[#5A6472]'
              }`}
            >
              {renderMobileIcon(s.id)}
              <span className="text-[11px] font-semibold leading-none whitespace-nowrap">
                {s.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
