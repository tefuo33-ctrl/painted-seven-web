// Общий «ретро»-стиль: настройки картинки, материалы с плоскими гранями
// и дрожанием вершин (как на PS1), текстуры без сглаживания.

import * as THREE from 'three';

export type Quality = 'high' | 'medium' | 'low';

/**
 * Уровни качества. `maxRatio` — наибольшая плотность пикселей (больше — чётче, но в квадрате дороже),
 * `directRatio` — то же, когда рисуем сразу на экран (телефон и «Низкое»), `crispRatio` — плотность своих карт и рук, `effects` — цветокоррекция и
 * свечение (без них картинка рисуется сразу на экран — самый быстрый путь),
 * `samples` — сглаживание краёв MSAA, `shadowMap` — размер карты теней (0 — без теней).
 * Подстройка разрешения на ходу (adaptive) уменьшает плотность ещё, если кадры долго не успевают.
 */
export const QUALITY: Record<
  Quality,
  { maxRatio: number; crispRatio: number; directRatio: number; samples: number; bloom: boolean; vignette: boolean; shadowMap: number; effects: boolean }
> = {
  high: { maxRatio: 2, crispRatio: 2.5, directRatio: 2, samples: 4, bloom: true, vignette: true, shadowMap: 2048, effects: true },
  medium: { maxRatio: 1.1, crispRatio: 2, directRatio: 1.5, samples: 2, bloom: false, vignette: true, shadowMap: 1024, effects: true },
  low: { maxRatio: 0.8, crispRatio: 1.25, directRatio: 1.1, samples: 0, bloom: false, vignette: false, shadowMap: 0, effects: false },
};

/** Настройки картинки. Позже их можно будет менять в меню. */
export const gfx = {
  /** Качество (см. QUALITY): высокое, среднее, низкое. */
  quality: 'high' as Quality,
  /** Музыка и звуковые эффекты: включены ли и громкость от 0 до 100. */
  music: true,
  musicVolume: 60,
  sfx: true,
  sfxVolume: 80,
  /** Во сколько раз рендер меньше окна (1 — полная чёткость, 2–3 — заметные пиксели). */
  pixelScale: 1,
  /** Сила дрожания вершин: 0 — выключено, 1 — как на PS1, больше — грубее. */
  snapStrength: 0,
  bloom: true,
  bloomStrength: 0.16,
  /** Сила виньетки: 0 — выключена. */
  vignette: 0.42,
  /** Скорость раздачи (камера сверху и полёт карт): 1 — обычная, больше — быстрее. */
  dealSpeed: 1,
  /**
   * Лампа над столом: выключена — стол и карты освещены ровным белым светом;
   * включена — свет тёплый, жёлтый и ярче.
   */
  lamp: false,
};

/** Варианты скорости раздачи в настройках. */
export const DEAL_SPEEDS = [0.7, 1, 1.6, 2.5];

const GFX_KEY = 'painted-seven-gfx-v4';

/** Загрузить сохранённые настройки картинки и звука. */
export function loadGfx(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(GFX_KEY) ?? 'null') as Partial<typeof gfx> | null;
    if (!saved) return;
    if (saved.quality === 'low' || saved.quality === 'medium' || saved.quality === 'high') gfx.quality = saved.quality;
    if (typeof saved.music === 'boolean') gfx.music = saved.music;
    if (typeof saved.sfx === 'boolean') gfx.sfx = saved.sfx;
    const volume = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 100 ? v : null);
    gfx.musicVolume = volume(saved.musicVolume) ?? gfx.musicVolume;
    gfx.sfxVolume = volume(saved.sfxVolume) ?? gfx.sfxVolume;
    if (typeof saved.bloom === 'boolean') gfx.bloom = saved.bloom;
    if (typeof saved.pixelScale === 'number' && saved.pixelScale >= 1 && saved.pixelScale <= 5) gfx.pixelScale = saved.pixelScale;
    if (typeof saved.dealSpeed === 'number' && DEAL_SPEEDS.includes(saved.dealSpeed)) gfx.dealSpeed = saved.dealSpeed;
    if (typeof saved.lamp === 'boolean') gfx.lamp = saved.lamp;
  } catch {
    // хранилище недоступно — остаются настройки по умолчанию
  }
}

export function saveGfx(): void {
  try {
    const { quality, music, musicVolume, sfx, sfxVolume, bloom, pixelScale, dealSpeed, lamp } = gfx;
    localStorage.setItem(GFX_KEY, JSON.stringify({ quality, music, musicVolume, sfx, sfxVolume, bloom, pixelScale, dealSpeed, lamp }));
  } catch {
    // не страшно
  }
}

/** Палитра игры. */
export const PALETTE = {
  felt: 0x1f3b2b,
  feltLight: 0x2a4d39,
  feltDark: 0x183024,
  wood: 0x3a2a1c,
  woodDark: 0x2a1e14,
  paper: 0xebe6d6,
  paperEdge: 0xcfc8b0,
  black: 0x1a1a22,
  blackLight: 0x3d3d52,
  red: 0x8a1c2b,
  redLight: 0xb83a4a,
  gold: 0xd9b44a,
  goldDark: 0xb8942f,
  jokerPaper: 0xe6d29a,
  lantern: 0xf0c070,
  horizon: 0xf0905a,
};

/** Сетка, к которой «прилипают» вершины. Общая для всех материалов. */
export const snapUniform = { value: new THREE.Vector2(0, 0) };

/** Пересчитать сетку дрожания под размер рендера. */
export function updateSnap(renderWidth: number, renderHeight: number): void {
  if (gfx.snapStrength <= 0 || gfx.quality === 'low') {
    snapUniform.value.set(0, 0);
  } else {
    snapUniform.value.set(
      renderWidth / 2 / gfx.snapStrength,
      renderHeight / 2 / gfx.snapStrength,
    );
  }
}

/** Добавляет материалу дрожание вершин: позиция на экране округляется до сетки. */
export function retro<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnap = snapUniform;
    shader.vertexShader =
      'uniform vec2 uSnap;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        if (uSnap.x > 0.0 && gl_Position.w > 0.0) {
          vec2 ndc = gl_Position.xy / gl_Position.w;
          gl_Position.xy = floor(ndc * uSnap + 0.5) / uSnap * gl_Position.w;
        }`,
      );
  };
  return material;
}

const flatCache = new Map<string, THREE.MeshLambertMaterial>();

/** Матовый материал с плоскими гранями. Одинаковые цвета переиспользуются. */
export function flat(color: number, doubleSide = false): THREE.MeshLambertMaterial {
  const key = `${color}:${doubleSide}`;
  let material = flatCache.get(key);
  if (!material) {
    material = retro(
      new THREE.MeshLambertMaterial({
        color,
        flatShading: true,
        side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      }),
    );
    flatCache.set(key, material);
  }
  return material;
}

/** Материал с цветами вершин (для геометрий, раскрашенных по граням). */
export function flatVertexColors(doubleSide = false): THREE.MeshLambertMaterial {
  return retro(
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    }),
  );
}

/** Светящийся материал: не зависит от освещения (огонь, окна, солнце). */
export function glow(color: number, options: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  return retro(new THREE.MeshBasicMaterial({ color, ...options }));
}

const smoothCache = new Map<string, THREE.MeshPhongMaterial>();

/**
 * Гладкий материал с мягким блеском: дерево, кожа, ткань, кожа лица.
 * `shine` — сила блика (0 — матовый).
 */
export function smooth(color: number, shine = 12, doubleSide = false): THREE.MeshPhongMaterial {
  const key = `${color}:${shine}:${doubleSide}`;
  let material = smoothCache.get(key);
  if (!material) {
    material = retro(
      new THREE.MeshPhongMaterial({
        color,
        shininess: shine,
        specular: shine > 0 ? 0x33291f : 0x000000,
        side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      }),
    );
    smoothCache.set(key, material);
  }
  return material;
}

/** Подробная текстура, нарисованная кодом: со сглаживанием, чтобы детали читались издалека. */
export function paintedTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Маленькая текстура, нарисованная кодом, без сглаживания. */
export function pixelTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Цвет в виде '#rrggbb' для рисования на canvas. */
export function hex(color: number): string {
  return '#' + color.toString(16).padStart(6, '0');
}

/** Простой повторяемый генератор случайных чисел (чтобы сцена всегда была одинаковой). */
export function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Собирает геометрию из треугольников с цветом на каждую грань. */
export class FacetBuilder {
  private positions: number[] = [];
  private colors: number[] = [];
  private tmp = new THREE.Color();

  triangle(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, color: number): this {
    this.tmp.setHex(color);
    for (const p of [a, b, c]) {
      this.positions.push(p.x, p.y, p.z);
      this.colors.push(this.tmp.r, this.tmp.g, this.tmp.b);
    }
    return this;
  }

  quad(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like, color: number): this {
    return this.triangle(a, b, c, color).triangle(a, c, d, color);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}
