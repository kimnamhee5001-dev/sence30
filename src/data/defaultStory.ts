import type {
  BeatId,
  ExpressionItem,
  ProductionPlan,
  SceneConfig,
  StoryboardBeat,
  VideoStyleId,
} from '../types/scene30';

export const STYLE_OPTIONS: Array<{
  id: VideoStyleId;
  name: string;
  subtitle: string;
  description: string;
  previewImage: string;
}> = [
  {
    id: '2d-animation',
    name: '2D Animation',
    subtitle: 'Warm pastel cel look',
    description: 'Clean hand-drawn outlines, soft pastel tones, and expressive faces.',
    previewImage: '/src/assets/images/style_2d_animation_1795579033402.jpg',
  },
  {
    id: 'clay',
    name: 'Clay',
    subtitle: 'Tactile stop-motion',
    description: 'Hand-molded miniature textures, rounded shapes, and warm studio light.',
    previewImage: '/src/assets/images/style_clay_stopmotion_1795579033579.jpg',
  },
  {
    id: 'watercolor',
    name: 'Watercolor',
    subtitle: 'Soft painted paper',
    description: 'Gentle pigment washes on textured paper with delicate ink contours.',
    previewImage: '/src/assets/images/style_watercolor_paint_1795579034302.jpg',
  },
  {
    id: 'live-action',
    name: 'Live-Action Style',
    subtitle: 'Soft film framing',
    description: 'Warm natural lighting, shallow depth of field, and realistic motion.',
    previewImage: '/src/assets/images/style_live_action_1795579034731.jpg',
  },
];

export const DEFAULT_EXPRESSIONS: ExpressionItem[] = [
  {
    id: 'exp-1',
    expression: 'on edge',
    koreanMeaning: '예민하고 긴장된',
    movie: 'Inside Out 2',
  },
  {
    id: 'exp-2',
    expression: 'go south',
    koreanMeaning: '일이 잘못되다',
    movie: 'Inside Out 2',
  },
  {
    id: 'exp-3',
    expression: 'tempting',
    koreanMeaning: '솔깃한, 마음이 끌리는',
    movie: 'Notting Hill',
  },
  {
    id: 'exp-4',
    expression: 'on second thoughts',
    koreanMeaning: '다시 생각해 보니',
    movie: 'Notting Hill',
  },
  {
    id: 'exp-5',
    expression: 'throw in',
    koreanMeaning: '덤으로 주다',
    movie: 'Notting Hill',
  },
];

export const DEFAULT_SCENE: SceneConfig = {
  place: 'A small dessert café near a university.',
  characters:
    'Emma, a university student who is nervous about an upcoming presentation, and Mia, a friendly and cheerful café worker.',
  situation:
    'Emma visits a café twenty minutes before her presentation. She notices a chocolate cake but decides to order only coffee because she does not have much time. Mia gives her a free cookie as a gesture of encouragement, which helps Emma feel less nervous.',
  style: '2d-animation',
  styleNotes:
    'Warm pastel colors, expressive facial expressions, and a lighthearted, cheerful atmosphere.',
};

export const DEFAULT_STORYBOARD: StoryboardBeat[] = [
  {
    id: 'hook',
    label: 'Hook',
    timeRange: '0–7s',
    startSec: 0,
    endSec: 7,
    sceneDescription:
      'Emma enters the café with her presentation materials, looking nervous.',
    lines: [
      {
        id: 'line-hook-1',
        speaker: 'Emma',
        text: "I'm a bit on edge today. I have a big presentation in twenty minutes.",
        emotion: 'nervous',
      },
    ],
    expressionsUsed: ['on edge'],
    moviesUsed: ['Inside Out 2'],
  },
  {
    id: 'problem',
    label: 'Problem',
    timeRange: '7–15s',
    startSec: 7,
    endSec: 15,
    sceneDescription:
      'While worrying about her presentation, Emma notices a chocolate cake in the display case.',
    lines: [
      {
        id: 'line-problem-1',
        speaker: 'Emma',
        text: "What if things go south? That chocolate cake looks tempting. Maybe I'll have a slice.",
        emotion: 'tempted',
      },
    ],
    expressionsUsed: ['go south', 'tempting'],
    moviesUsed: ['Inside Out 2', 'Notting Hill'],
  },
  {
    id: 'turn',
    label: 'Turn',
    timeRange: '15–23s',
    startSec: 15,
    endSec: 23,
    sceneDescription:
      'Emma checks the time and orders only a coffee. Mia, the café worker, notices Emma and starts preparing something for her.',
    lines: [
      {
        id: 'line-turn-1',
        speaker: 'Emma',
        text: "On second thoughts, just coffee, please. I don't have much time.",
        emotion: 'decisive',
      },
      {
        id: 'line-turn-2',
        speaker: 'Mia',
        text: "Don't worry. I've got something for you.",
        emotion: 'warm',
      },
    ],
    expressionsUsed: ['on second thoughts'],
    moviesUsed: ['Notting Hill'],
  },
  {
    id: 'close',
    label: 'Close',
    timeRange: '23–30s',
    startSec: 23,
    endSec: 30,
    sceneDescription:
      'Mia hands Emma a cookie along with her coffee. Emma smiles brightly and thanks Mia.',
    lines: [
      {
        id: 'line-close-1',
        speaker: 'Mia',
        text: "I'll throw in a cookie. Good luck!",
        emotion: 'cheerful',
      },
      {
        id: 'line-close-2',
        speaker: 'Emma',
        text: "Thanks! Now that's what I call moral support.",
        emotion: 'happy',
      },
    ],
    expressionsUsed: ['throw in'],
    moviesUsed: ['Notting Hill'],
  },
];

export const DEFAULT_PRODUCTION_PLAN: ProductionPlan = {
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
      motionCue: 'Emma steps in holding her presentation notes and glances at her watch.',
    },
    {
      beatId: 'problem',
      cameraShot: 'close-up',
      settingZone: 'display-case',
      propFocus: 'cake',
      primaryCharacterMood: 'tempted',
      secondaryCharacterMood: 'warm',
      motionCue: 'Emma pauses beside the glass pastry case eyeing the chocolate cake.',
    },
    {
      beatId: 'turn',
      cameraShot: 'two-shot',
      settingZone: 'counter',
      propFocus: 'coffee',
      primaryCharacterMood: 'decisive',
      secondaryCharacterMood: 'helpful',
      motionCue: 'Emma orders coffee at the counter while Mia warmly prepares a surprise.',
    },
    {
      beatId: 'close',
      cameraShot: 'two-shot',
      settingZone: 'counter',
      propFocus: 'cookie',
      primaryCharacterMood: 'happy',
      secondaryCharacterMood: 'cheerful',
      motionCue: 'Mia hands over a coffee cup and free cookie as Emma beams with relief.',
    },
  ],
};

export const BEAT_META: Record<
  BeatId,
  { label: string; timeRange: string; startSec: number; endSec: number }
> = {
  hook: { label: 'Hook', timeRange: '0–7s', startSec: 0, endSec: 7 },
  problem: { label: 'Problem', timeRange: '7–15s', startSec: 7, endSec: 15 },
  turn: { label: 'Turn', timeRange: '15–23s', startSec: 15, endSec: 23 },
  close: { label: 'Close', timeRange: '23–30s', startSec: 23, endSec: 30 },
};

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function countStoryboardWords(beats: StoryboardBeat[]): number {
  return beats.reduce(
    (sum, beat) =>
      sum + beat.lines.reduce((lineSum, line) => lineSum + countWords(line.text), 0),
    0
  );
}

export function findMissingExpressions(
  beats: StoryboardBeat[],
  expressions: ExpressionItem[]
): ExpressionItem[] {
  const fullScript = beats
    .flatMap((b) => b.lines.map((l) => l.text))
    .join(' ')
    .toLowerCase();

  return expressions.filter((exp) => {
    const phrase = exp.expression.trim().toLowerCase();
    if (!phrase) return false;
    return !fullScript.includes(phrase);
  });
}
