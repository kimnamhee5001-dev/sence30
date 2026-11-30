export type VideoStyleId = '2d-animation' | 'clay' | 'watercolor' | 'live-action';

export type BeatId = 'hook' | 'problem' | 'turn' | 'close';

export type AppStep = 'input' | 'scene' | 'storyboard' | 'video' | 'final';

export interface ExpressionItem {
  id: string;
  expression: string;
  koreanMeaning: string;
  movie: string;
}

export interface SceneConfig {
  place: string;
  characters: string;
  situation: string;
  style: VideoStyleId;
  styleNotes: string;
}

export interface DialogueLine {
  id: string;
  speaker: string;
  text: string;
  emotion?: string;
}

export interface StoryboardBeat {
  id: BeatId;
  label: string;
  timeRange: string;
  startSec: number;
  endSec: number;
  sceneDescription: string;
  lines: DialogueLine[];
  expressionsUsed: string[];
  moviesUsed: string[];
}

export interface CharacterBlueprint {
  name: string;
  role: string;
  hairStyle: string;
  hairColor: string;
  skinTone: string;
  outfitTop: string;
  outfitBottom: string;
  apronOrOuterwear: string;
  accessory: string;
  voiceName: 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
}

export interface BeatVisualPlan {
  beatId: BeatId;
  cameraShot: 'wide' | 'medium' | 'close-up' | 'two-shot';
  settingZone: 'entrance' | 'display-case' | 'counter' | 'table';
  propFocus: 'notes' | 'cake' | 'coffee' | 'cookie';
  primaryCharacterMood: 'nervous' | 'tempted' | 'decisive' | 'happy';
  secondaryCharacterMood: 'observant' | 'warm' | 'helpful' | 'cheerful';
  motionCue: string;
}

export interface ProductionPlan {
  settingType: 'cafe' | 'campus' | 'park' | 'room';
  settingPalette: {
    wall: string;
    counter: string;
    accent: string;
    windowGlow: string;
    wood: string;
  };
  characters: CharacterBlueprint[];
  beats: BeatVisualPlan[];
}

export interface SynthesizedLineAudio {
  lineId: string;
  beatId: BeatId;
  speaker: string;
  text: string;
  audioBase64: string;
  durationSec: number;
  playbackRate?: number;
  startSecInBeat: number;
  endSecInBeat: number;
  globalStartSec: number;
  globalEndSec: number;
}

export interface VideoProductionBundle {
  plan: ProductionPlan;
  style: VideoStyleId;
  lineAudios: SynthesizedLineAudio[];
  generatedAt: number;
}
