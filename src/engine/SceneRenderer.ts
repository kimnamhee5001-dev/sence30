import type {
  BeatId,
  BeatVisualPlan,
  CharacterBlueprint,
  ProductionPlan,
  StoryboardBeat,
  SynthesizedLineAudio,
  VideoStyleId,
} from '../types/scene30';

export interface RenderFrameParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  globalTimeSec: number;
  style: VideoStyleId;
  plan: ProductionPlan;
  beats: StoryboardBeat[];
  lineAudios: SynthesizedLineAudio[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(245, 240, 230, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function wrapSubtitleMaxTwoLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  if (ctx.measureText(text).width <= maxWidth) {
    return [text.trim()];
  }

  // Find balanced split into max 2 lines
  let bestSplit = Math.ceil(words.length / 2);
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const l1 = words.slice(0, i).join(' ');
    const l2 = words.slice(i).join(' ');
    const w1 = ctx.measureText(l1).width;
    const w2 = ctx.measureText(l2).width;
    if (w1 <= maxWidth && w2 <= maxWidth) {
      const diff = Math.abs(w1 - w2);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestSplit = i;
      }
    }
  }

  const line1 = words.slice(0, bestSplit).join(' ');
  const line2 = words.slice(bestSplit).join(' ');
  return line2 ? [line1, line2] : [line1];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawStyleBackdropOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  style: VideoStyleId,
  t: number
) {
  if (style === 'watercolor') {
    // Subtle cold-press watercolor paper wash speckles & soft edge vignette
    ctx.save();
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, w * 0.2, w * 0.5, h * 0.5, w * 0.72);
    grad.addColorStop(0, 'rgba(255, 252, 246, 0)');
    grad.addColorStop(1, 'rgba(232, 222, 206, 0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(180, 165, 145, 0.06)';
    for (let i = 0; i < 45; i++) {
      const px = ((i * 197 + 41) % 100) * (w / 100);
      const py = ((i * 131 + 23) % 100) * (h / 100);
      ctx.beginPath();
      ctx.arc(px, py, (i % 5) + 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (style === 'clay') {
    // Miniature stop-motion studio light vignette
    ctx.save();
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.38, w * 0.15, w * 0.5, h * 0.5, w * 0.7);
    grad.addColorStop(0, 'rgba(255, 248, 232, 0.12)');
    grad.addColorStop(1, 'rgba(55, 42, 34, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  } else if (style === 'live-action') {
    // Soft cinematic bokeh & subtle 35mm warm grade
    ctx.save();
    const bokehSpots = [
      { x: 0.14, y: 0.22, r: 28 },
      { x: 0.22, y: 0.16, r: 18 },
      { x: 0.84, y: 0.2, r: 34 },
      { x: 0.76, y: 0.28, r: 20 },
    ];
    for (let i = 0; i < bokehSpots.length; i++) {
      const b = bokehSpots[i];
      const drift = Math.sin(t * 0.7 + i) * 4;
      ctx.fillStyle = 'rgba(255, 240, 205, 0.16)';
      ctx.beginPath();
      ctx.arc(b.x * w + drift, b.y * h, b.r * (w / 960), 0, Math.PI * 2);
      ctx.fill();
    }
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.75);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(25, 22, 18, 0.2)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

function drawCharacter(
  ctx: CanvasRenderingContext2D,
  char: CharacterBlueprint,
  options: {
    x: number;
    y: number;
    scale: number;
    flipX?: boolean;
    mood: string;
    isSpeaking: boolean;
    time: number;
    style: VideoStyleId;
    holdingProp?: 'notes' | 'watch' | 'coffee-cookie' | null;
    armRaise?: number;
  }
) {
  const { x, y, scale, flipX, mood, isSpeaking, time, style, holdingProp, armRaise = 0 } = options;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flipX ? -scale : scale, scale);

  const bob = Math.sin(time * 2.8) * 2.5;
  const strokeColor =
    style === '2d-animation'
      ? '#3A2E2B'
      : style === 'watercolor'
        ? 'rgba(72, 60, 54, 0.65)'
        : style === 'clay'
          ? 'rgba(65, 48, 40, 0.25)'
          : 'rgba(42, 34, 30, 0.4)';

  const lineW = style === '2d-animation' ? 2.6 : style === 'watercolor' ? 1.8 : 1.5;

  ctx.translate(0, bob);

  // Back hair layer
  ctx.fillStyle = char.hairColor;
  ctx.beginPath();
  if (char.hairStyle.toLowerCase().includes('ponytail')) {
    // Ponytail
    ctx.ellipse(-34, -125, 16, 30, -0.35, 0, Math.PI * 2);
    ctx.fill();
    // Hair ribbon
    ctx.fillStyle = '#C97A7E';
    ctx.beginPath();
    ctx.arc(-24, -142, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = char.hairColor;
  } else {
    // Bob hair back
    ctx.roundRect(-38, -162, 76, 68, 32);
    ctx.fill();
  }

  // Torso / Outfit Top + Outerwear/Apron
  ctx.fillStyle = char.outfitTop;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineW;
  drawRoundedRect(ctx, -38, -94, 76, 98, 22);
  ctx.fill();
  ctx.stroke();

  // Apron or Cardigan Outerwear (identical across all beats!)
  ctx.fillStyle = char.apronOrOuterwear;
  if (char.accessory.toLowerCase().includes('apron') || char.role.toLowerCase().includes('worker')) {
    // Café apron bib & skirt
    drawRoundedRect(ctx, -26, -78, 52, 82, 10);
    ctx.fill();
    ctx.stroke();
    // Apron straps
    ctx.lineWidth = 4;
    ctx.strokeStyle = char.apronOrOuterwear;
    ctx.beginPath();
    ctx.moveTo(-18, -92);
    ctx.lineTo(-18, -76);
    ctx.moveTo(18, -92);
    ctx.lineTo(18, -76);
    ctx.stroke();
  } else {
    // Knit cardigan panels
    drawRoundedRect(ctx, -40, -94, 24, 96, 12);
    ctx.fill();
    ctx.stroke();
    drawRoundedRect(ctx, 16, -94, 24, 96, 12);
    ctx.fill();
    ctx.stroke();
  }

  // Clay / Live-action soft shading highlight on torso
  if (style === 'clay' || style === 'live-action') {
    const bodySheen = ctx.createLinearGradient(-35, -94, 35, 0);
    bodySheen.addColorStop(0, 'rgba(255,255,255,0.22)');
    bodySheen.addColorStop(1, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = bodySheen;
    drawRoundedRect(ctx, -38, -94, 76, 98, 22);
    ctx.fill();
  }

  // Skirt / Bottom hint
  ctx.fillStyle = char.outfitBottom;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineW;
  drawRoundedRect(ctx, -36, -2, 72, 46, 10);
  ctx.fill();
  ctx.stroke();

  // Neck
  ctx.fillStyle = char.skinTone;
  drawRoundedRect(ctx, -10, -110, 20, 22, 8);
  ctx.fill();

  // Head
  ctx.save();
  const headTilt =
    mood === 'nervous'
      ? Math.sin(time * 4) * 0.035
      : mood === 'tempted'
        ? 0.06
        : mood === 'happy' || mood === 'cheerful'
          ? Math.sin(time * 2.5) * 0.04
          : 0;
  ctx.translate(0, -138);
  ctx.rotate(headTilt);

  // Face shape
  if (style === 'clay') {
    const faceGrad = ctx.createRadialGradient(-10, -10, 6, 0, 0, 42);
    faceGrad.addColorStop(0, '#FFE4D0');
    faceGrad.addColorStop(1, char.skinTone);
    ctx.fillStyle = faceGrad;
  } else {
    ctx.fillStyle = char.skinTone;
  }
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.ellipse(0, 0, 34, 37, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Soft blush cheeks
  ctx.fillStyle =
    mood === 'happy' || mood === 'cheerful'
      ? 'rgba(235, 130, 125, 0.35)'
      : 'rgba(235, 145, 135, 0.22)';
  ctx.beginPath();
  ctx.ellipse(-18, 8, 7, 4, 0, 0, Math.PI * 2);
  ctx.ellipse(18, 8, 7, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes (with periodic blink)
  const blinkPhase = time % 3.6;
  const isBlinking = blinkPhase > 3.45;

  ctx.strokeStyle = '#2B2220';
  ctx.fillStyle = '#2B2220';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';

  if (isBlinking || mood === 'happy') {
    // Happy curved eyes or blink
    for (const ex of [-13, 13]) {
      ctx.beginPath();
      if (mood === 'happy' && !isBlinking) {
        ctx.arc(ex, -1, 5.5, Math.PI * 1.1, Math.PI * 1.9);
      } else {
        ctx.moveTo(ex - 5, -2);
        ctx.lineTo(ex + 5, -2);
      }
      ctx.stroke();
    }
  } else {
    for (const ex of [-13, 13]) {
      ctx.beginPath();
      ctx.ellipse(ex, -3, 4.2, 5.2, 0, 0, Math.PI * 2);
      ctx.fill();
      // Eye catchlight
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex + 1.3, -4.6, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2B2220';
    }
  }

  // Eyebrows based on mood
  ctx.strokeStyle = char.hairColor;
  ctx.lineWidth = 2.4;
  if (mood === 'nervous') {
    ctx.beginPath();
    ctx.moveTo(-19, -12);
    ctx.lineTo(-8, -15);
    ctx.moveTo(8, -15);
    ctx.lineTo(19, -12);
    ctx.stroke();
  } else if (mood === 'tempted') {
    ctx.beginPath();
    ctx.moveTo(-19, -15);
    ctx.lineTo(-8, -14);
    ctx.moveTo(8, -17);
    ctx.lineTo(19, -16);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-19, -14);
    ctx.lineTo(-8, -15);
    ctx.moveTo(8, -15);
    ctx.lineTo(19, -14);
    ctx.stroke();
  }

  // Mouth (animated lip-sync when speaking!)
  const mouthOpen = isSpeaking ? 2.5 + Math.abs(Math.sin(time * 16)) * 6.5 : 0;
  ctx.strokeStyle = '#6B3B36';
  ctx.fillStyle = '#A84E4A';
  ctx.lineWidth = 2.2;
  if (isSpeaking) {
    ctx.beginPath();
    ctx.ellipse(2, 14, 6.5, mouthOpen * 0.65 + 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (mood === 'nervous') {
    ctx.beginPath();
    ctx.moveTo(-6, 15);
    ctx.quadraticCurveTo(0, 12, 6, 15);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(1, 12, 7, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  // Front hair bangs + hair clip for primary character
  ctx.fillStyle = char.hairColor;
  ctx.beginPath();
  ctx.arc(0, -10, 35, Math.PI * 1.02, Math.PI * 1.98);
  ctx.quadraticCurveTo(12, -16, 0, -24);
  ctx.quadraticCurveTo(-18, -15, -35, -8);
  ctx.fill();

  if (char.hairStyle.toLowerCase().includes('clip')) {
    ctx.fillStyle = '#E5B267';
    drawRoundedRect(ctx, -26, -24, 12, 4, 2);
    ctx.fill();
  }

  ctx.restore(); // end head

  // Forearm & Prop
  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineW;
  ctx.fillStyle = char.outfitTop;
  const armAngle = -0.25 - armRaise * 0.5;
  ctx.translate(22, -74);
  ctx.rotate(armAngle);
  drawRoundedRect(ctx, -7, 0, 14, 48, 7);
  ctx.fill();
  ctx.stroke();

  // Hand
  ctx.fillStyle = char.skinTone;
  ctx.beginPath();
  ctx.arc(0, 50, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (holdingProp === 'notes') {
    // Presentation folder
    ctx.fillStyle = '#F2E7D5';
    ctx.strokeStyle = '#8C7A68';
    ctx.lineWidth = 1.6;
    drawRoundedRect(ctx, -4, 34, 34, 26, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#4F7A70';
    ctx.fillRect(2, 40, 20, 3);
    ctx.fillRect(2, 46, 14, 3);
  } else if (holdingProp === 'watch') {
    // Wristwatch glance
    ctx.fillStyle = '#334155';
    ctx.fillRect(-6, 42, 12, 6);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 45, 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (holdingProp === 'coffee-cookie') {
    // Tray / plate with coffee & cookie
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(18, 44, 26, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Coffee cup
    ctx.fillStyle = '#E6B88A';
    drawRoundedRect(ctx, 4, 24, 18, 18, 4);
    ctx.fill();
    // Cookie
    ctx.fillStyle = '#C68B59';
    ctx.beginPath();
    ctx.arc(30, 39, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4A2C2A';
    ctx.beginPath();
    ctx.arc(28, 38, 1.5, 0, Math.PI * 2);
    ctx.arc(33, 40, 1.5, 0, Math.PI * 2);
    ctx.arc(31, 36, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  ctx.restore();
}

function drawCafeBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  plan: ProductionPlan,
  beatPlan: BeatVisualPlan,
  time: number,
  style: VideoStyleId
) {
  const pal = plan.settingPalette;

  // Wall background
  ctx.fillStyle = pal.wall || '#F7EFE5';
  ctx.fillRect(0, 0, w, h);

  // Subtle wall wainscoting
  ctx.fillStyle = hexToRgba(pal.counter || '#DFC5A7', 0.25);
  ctx.fillRect(0, h * 0.56, w, h * 0.44);

  // Sunlit window on the left
  const winX = w * 0.06;
  const winY = h * 0.09;
  const winW = w * 0.28;
  const winH = h * 0.44;
  ctx.fillStyle = pal.windowGlow || '#FFF4D9';
  drawRoundedRect(ctx, winX, winY, winW, winH, 10);
  ctx.fill();

  // Soft trees outside window
  ctx.fillStyle = hexToRgba(pal.accent || '#4F7A70', 0.22);
  ctx.beginPath();
  ctx.arc(winX + winW * 0.3, winY + winH * 0.55, winW * 0.22, 0, Math.PI * 2);
  ctx.arc(winX + winW * 0.65, winY + winH * 0.48, winW * 0.25, 0, Math.PI * 2);
  ctx.fill();

  // Window mullions
  ctx.strokeStyle = pal.wood || '#A67C5B';
  ctx.lineWidth = 6;
  drawRoundedRect(ctx, winX, winY, winW, winH, 10);
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(winX + winW / 2, winY);
  ctx.lineTo(winX + winW / 2, winY + winH);
  ctx.moveTo(winX, winY + winH * 0.52);
  ctx.lineTo(winX + winW, winY + winH * 0.52);
  ctx.stroke();

  // Warm sunbeam diagonal
  ctx.save();
  ctx.fillStyle = 'rgba(255, 248, 224, 0.28)';
  ctx.beginPath();
  ctx.moveTo(winX + winW, winY);
  ctx.lineTo(winX + winW + w * 0.22, h * 0.72);
  ctx.lineTo(winX + w * 0.06, h * 0.72);
  ctx.lineTo(winX, winY + winH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Chalkboard menu on wall
  const menuX = w * 0.42;
  const menuY = h * 0.1;
  const menuW = w * 0.22;
  const menuH = h * 0.24;
  ctx.fillStyle = '#364148';
  ctx.strokeStyle = pal.wood || '#A67C5B';
  ctx.lineWidth = 6;
  drawRoundedRect(ctx, menuX, menuY, menuW, menuH, 6);
  ctx.fill();
  ctx.stroke();

  // Chalkboard lines (no real brands!)
  ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  ctx.font = `600 ${Math.round(h * 0.026)}px Outfit, sans-serif`;
  ctx.fillText('CAFE MENU', menuX + 16, menuY + 30);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.45)';
  ctx.fillRect(menuX + 16, menuY + 44, menuW * 0.55, 4);
  ctx.fillRect(menuX + 16, menuY + 60, menuW * 0.7, 4);
  ctx.fillRect(menuX + 16, menuY + 76, menuW * 0.48, 4);

  // Hanging shelf & potted plant
  const shelfX = w * 0.7;
  const shelfY = h * 0.2;
  ctx.fillStyle = pal.wood || '#A67C5B';
  drawRoundedRect(ctx, shelfX, shelfY, w * 0.22, 10, 4);
  ctx.fill();

  // Plant pot
  ctx.fillStyle = pal.accent || '#4F7A70';
  drawRoundedRect(ctx, shelfX + 26, shelfY - 30, 28, 30, 6);
  ctx.fill();
  ctx.fillStyle = '#6A997E';
  ctx.beginPath();
  ctx.arc(shelfX + 34, shelfY - 38, 12, 0, Math.PI * 2);
  ctx.arc(shelfX + 48, shelfY - 36, 11, 0, Math.PI * 2);
  ctx.fill();

  // Wooden Café Counter across lower third
  const counterY = h * 0.68;
  ctx.fillStyle = pal.counter || '#DFC5A7';
  ctx.fillRect(0, counterY, w, h - counterY);
  ctx.fillStyle = pal.wood || '#A67C5B';
  ctx.fillRect(0, counterY - 10, w, 14);

  // Glass Pastry Display Case with Chocolate Cake (prominent in Problem beat!)
  const caseX = beatPlan.settingZone === 'display-case' ? w * 0.56 : w * 0.68;
  const caseY = counterY - h * 0.21;
  const caseW = w * 0.22;
  const caseH = h * 0.2;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.strokeStyle = style === '2d-animation' ? '#5A4A42' : 'rgba(90, 74, 66, 0.45)';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, caseX, caseY, caseW, caseH, 14);
  ctx.fill();
  ctx.stroke();

  // Cake pedestal + rich chocolate cake slice
  const cakeX = caseX + caseW * 0.48;
  const cakeY = caseY + caseH * 0.72;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(cakeX - 28, cakeY, 56, 7);
  ctx.fillRect(cakeX - 6, cakeY + 7, 12, 14);

  // Chocolate cake slice
  ctx.fillStyle = '#5C3A28';
  ctx.beginPath();
  ctx.moveTo(cakeX - 22, cakeY);
  ctx.lineTo(cakeX + 22, cakeY);
  ctx.lineTo(cakeX + 18, cakeY - 34);
  ctx.lineTo(cakeX - 18, cakeY - 28);
  ctx.closePath();
  ctx.fill();
  // Frosting layer
  ctx.fillStyle = '#3E2316';
  ctx.fillRect(cakeX - 19, cakeY - 16, 38, 5);
  ctx.fillRect(cakeX - 18, cakeY - 34, 36, 6);

  // Cookie jar next to display case
  const jarX = caseX - w * 0.08;
  const jarY = counterY - 46;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.strokeStyle = 'rgba(100, 90, 80, 0.45)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, jarX, jarY, 38, 40, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#C68B59';
  ctx.beginPath();
  ctx.arc(jarX + 14, jarY + 26, 7, 0, Math.PI * 2);
  ctx.arc(jarX + 25, jarY + 24, 7, 0, Math.PI * 2);
  ctx.arc(jarX + 19, jarY + 17, 7, 0, Math.PI * 2);
  ctx.fill();

  // Steaming coffee cup on counter during Turn & Close
  if (beatPlan.beatId === 'turn' || beatPlan.beatId === 'close') {
    const cupX = w * 0.48;
    const cupY = counterY - 34;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, cupX, cupY, 30, 26, 6);
    ctx.fill();
    ctx.stroke();
    // Rising steam
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 2.5;
    for (let s = 0; s < 2; s++) {
      const sx = cupX + 9 + s * 11;
      const sway = Math.sin(time * 3 + s) * 4;
      ctx.beginPath();
      ctx.moveTo(sx, cupY - 4);
      ctx.quadraticCurveTo(sx + sway, cupY - 16, sx - sway, cupY - 28);
      ctx.stroke();
    }
  }
}

function drawBurnedInSubtitles(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  subtitleText: string
) {
  if (!subtitleText.trim()) return;

  ctx.save();
  // Subtle bottom contrast scrim so white bold subtitles always pop cleanly
  const scrim = ctx.createLinearGradient(0, h * 0.74, 0, h);
  scrim.addColorStop(0, 'rgba(15, 23, 42, 0)');
  scrim.addColorStop(1, 'rgba(15, 23, 42, 0.68)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, h * 0.74, w, h * 0.26);

  const maxTextWidth = w * 0.84;
  let fontSize = Math.round(h * 0.048); // ~26px on 540p, ~35px on 720p
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", "Outfit", sans-serif`;
  let lines = wrapSubtitleMaxTwoLines(ctx, subtitleText, maxTextWidth);

  // Scale down slightly if 2 lines are still too wide
  while (
    lines.some((l) => ctx.measureText(l).width > maxTextWidth) &&
    fontSize > Math.round(h * 0.032)
  ) {
    fontSize -= 2;
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", "Outfit", sans-serif`;
    lines = wrapSubtitleMaxTwoLines(ctx, subtitleText, maxTextWidth);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lineHeight = fontSize * 1.28;
  const bottomAnchor = h - Math.round(h * 0.068);
  const startY =
    lines.length === 2 ? bottomAnchor - lineHeight : bottomAnchor - lineHeight * 0.35;

  lines.forEach((line, idx) => {
    const y = startY + idx * lineHeight;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.lineWidth = Math.max(4, fontSize * 0.22);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.strokeText(line, w / 2, y);

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(line, w / 2, y);
  });

  ctx.restore();
}

export function renderSceneFrame({
  ctx,
  width,
  height,
  globalTimeSec,
  style,
  plan,
  beats,
  lineAudios,
}: RenderFrameParams) {
  // Clay style uses authentic 12fps stop-motion quantization
  const animTime =
    style === 'clay' ? Math.floor(globalTimeSec * 12) / 12 : globalTimeSec;

  // Active spoken line (for lip-sync and word-for-word subtitle, strictly non-overlapping)
  const activeAudio = lineAudios.find(
    (a) =>
      globalTimeSec >= a.globalStartSec && globalTimeSec < a.globalEndSec
  );

  // Determine active beat (if a line is actively speaking, keep that beat's scene active!)
  const currentBeat =
    (activeAudio ? beats.find((b) => b.id === activeAudio.beatId) : null) ||
    beats.find(
      (b) => globalTimeSec >= b.startSec && globalTimeSec < b.endSec
    ) ||
    beats[beats.length - 1];

  const beatDuration = Math.max(1, currentBeat.endSec - currentBeat.startSec);
  const beatProgress = clamp(
    (animTime - currentBeat.startSec) / beatDuration,
    0,
    1
  );

  const beatPlan =
    plan.beats.find((b) => b.beatId === currentBeat.id) || plan.beats[0];

  const charPrimary = plan.characters[0];
  const charSecondary = plan.characters[1] || plan.characters[0];

  const primarySpeaking = Boolean(
    activeAudio &&
      activeAudio.speaker.trim().toLowerCase() ===
        charPrimary.name.trim().toLowerCase()
  );
  const secondarySpeaking = Boolean(
    activeAudio &&
      !primarySpeaking &&
      activeAudio.speaker.trim().toLowerCase() ===
        charSecondary.name.trim().toLowerCase()
  );

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Subtle camera motion per beat
  let camScale = 1.0;
  let camOffsetX = 0;
  let camOffsetY = 0;
  if (beatPlan.cameraShot === 'close-up') {
    camScale = lerp(1.02, 1.1, easeOutCubic(beatProgress));
    camOffsetX = -width * 0.04;
    camOffsetY = -height * 0.02;
  } else if (beatPlan.cameraShot === 'medium') {
    camScale = lerp(1.0, 1.05, beatProgress);
  } else {
    camScale = lerp(1.03, 1.0, beatProgress);
  }

  ctx.save();
  ctx.translate(width / 2 + camOffsetX, height / 2 + camOffsetY);
  ctx.scale(camScale, camScale);
  ctx.translate(-width / 2, -height / 2);

  // 1. Environment
  drawCafeBackground(ctx, width, height, plan, beatPlan, animTime, style);

  // 2. Characters positioned cleanly per beat choreography
  const baseScale = height / 540;
  const floorY = height * 0.72;

  if (currentBeat.id === 'hook') {
    const enterX = lerp(width * 0.16, width * 0.34, easeOutCubic(beatProgress * 1.4));
    // Mia observing gently in background right
    drawCharacter(ctx, charSecondary, {
      x: width * 0.76,
      y: floorY - height * 0.03,
      scale: 0.92 * baseScale,
      flipX: true,
      mood: beatPlan.secondaryCharacterMood,
      isSpeaking: secondarySpeaking,
      time: animTime,
      style,
    });
    // Emma entering with presentation notes
    drawCharacter(ctx, charPrimary, {
      x: enterX,
      y: floorY,
      scale: 1.12 * baseScale,
      mood: beatPlan.primaryCharacterMood,
      isSpeaking: primarySpeaking,
      time: animTime,
      style,
      holdingProp: 'notes',
      armRaise: 0.35,
    });
  } else if (currentBeat.id === 'problem') {
    const emmaX = lerp(width * 0.34, width * 0.42, easeOutCubic(beatProgress));
    drawCharacter(ctx, charSecondary, {
      x: width * 0.82,
      y: floorY - height * 0.04,
      scale: 0.9 * baseScale,
      flipX: true,
      mood: beatPlan.secondaryCharacterMood,
      isSpeaking: secondarySpeaking,
      time: animTime,
      style,
    });
    drawCharacter(ctx, charPrimary, {
      x: emmaX,
      y: floorY,
      scale: 1.14 * baseScale,
      mood: beatPlan.primaryCharacterMood,
      isSpeaking: primarySpeaking,
      time: animTime,
      style,
      holdingProp: 'notes',
      armRaise: 0.15,
    });
  } else if (currentBeat.id === 'turn') {
    // Two-shot at counter
    drawCharacter(ctx, charSecondary, {
      x: width * 0.68,
      y: floorY - height * 0.02,
      scale: 1.06 * baseScale,
      flipX: true,
      mood: beatPlan.secondaryCharacterMood,
      isSpeaking: secondarySpeaking,
      time: animTime,
      style,
      armRaise: beatProgress > 0.45 ? 0.45 : 0.1,
    });
    drawCharacter(ctx, charPrimary, {
      x: width * 0.33,
      y: floorY,
      scale: 1.12 * baseScale,
      mood: beatPlan.primaryCharacterMood,
      isSpeaking: primarySpeaking,
      time: animTime,
      style,
      holdingProp: 'watch',
      armRaise: beatProgress < 0.55 ? 0.5 : 0.2,
    });
  } else {
    // Close: Mia hands Emma cookie + coffee, Emma smiles brightly
    drawCharacter(ctx, charSecondary, {
      x: width * 0.65,
      y: floorY - height * 0.02,
      scale: 1.08 * baseScale,
      flipX: true,
      mood: 'cheerful',
      isSpeaking: secondarySpeaking,
      time: animTime,
      style,
      holdingProp: 'coffee-cookie',
      armRaise: lerp(0.25, 0.55, easeOutCubic(beatProgress * 1.5)),
    });
    drawCharacter(ctx, charPrimary, {
      x: width * 0.34,
      y: floorY,
      scale: 1.14 * baseScale,
      mood: 'happy',
      isSpeaking: primarySpeaking,
      time: animTime,
      style,
      armRaise: lerp(0.15, 0.4, easeOutCubic(beatProgress)),
    });
  }

  // 3. Style texture overlay
  drawStyleBackdropOverlay(ctx, width, height, style, animTime);
  ctx.restore(); // end camera transform

  // 4. Burned-in English Subtitles (word-for-word, white bold text, bottom, max 2 lines)
  const subtitleText = activeAudio ? activeAudio.text : '';
  drawBurnedInSubtitles(ctx, width, height, subtitleText);

  ctx.restore();
}
