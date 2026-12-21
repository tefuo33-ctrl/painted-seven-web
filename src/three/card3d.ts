// Одна 3D-карта: тонкая коробочка с лицом и рубашкой из атласа, умеет плавно перелетать.

import * as THREE from 'three';
import { type Card } from '../engine';
import { CELL_BACK, CELL_EDGE, cardCell, cellUv, getCardAtlas } from './cardAtlas';
import { retro } from './gfx';

/** Размер карт: 1 — обычные (1 × 1.5). Крупнее (например 1.2) — их лучше видно с другого конца стола. */
export const CARD_SIZE = 1;
export const CARD_W = 1 * CARD_SIZE;
export const CARD_H = 1.5 * CARD_SIZE;
/**
 * Толщина карты. Была 0.03 — карты-«дощечки» в стопках и веерах проходили одна сквозь другую и мерцали.
 * Хват и колода в руке подобраны в Blender под эту толщину (fit_grip.py → grip.json).
 */
export const CARD_T = 0.008 * CARD_SIZE;

/** Куда карта должна прийти. Функция — если цель движется (рука привязана к камере). */
export interface Pose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  /** Размер карты (1 — обычный). */
  scale?: number;
}
export type PoseSource = Pose | (() => Pose);

export interface MoveOptions {
  duration?: number;
  delay?: number;
  /** Высота дуги полёта. */
  arc?: number;
  /** Лёгкий поворот в полёте вокруг вертикали (радианы): карта «плывёт» и ложится ровно. */
  spin?: number;
}

type Look = 'normal' | 'dim' | 'lit' | 'chosen';

let materials: Record<Look, THREE.MeshLambertMaterial> | null = null;

/** Сдвиг уровня детализации текстуры карт: отрицательный — чётче (−1 = вдвое подробнее). */
const LOD_BIAS = -0.9;

/** Самая большая яркость лица карты (0…1): ниже порога свечения bloom, карта никогда не «горит». */
const CARD_MAX_LIGHT = 0.84;

/**
 * Пиксельный рисунок карты без мыла. Мельче своей картинки — выборка из более подробного уровня текстуры
 * (сдвиг LOD_BIAS): иначе карта смешивалась с вдвое уменьшенной копией. Крупнее — пиксели рисунка ровные и
 * резкие, а их границы сглажены на одну точку экрана (без этого одни пиксели выходили шире других).
 */
function sharpArt(shader: { fragmentShader: string }, map: THREE.Texture): void {
  const image = map.image as { width: number; height: number };
  const size = `vec2(${image.width.toFixed(1)}, ${image.height.toFixed(1)})`;
  const bias = LOD_BIAS.toFixed(2);
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      vec2 crispUv(vec2 uv, vec2 size) {
        vec2 texel = uv * size;
        vec2 width = fwidth(texel);
        if (max(width.x, width.y) > 1.0) return uv;
        vec2 seam = floor(texel + 0.5);
        return (seam + clamp((texel - seam) / max(width, vec2(1e-4)), -0.5, 0.5)) / size;
      }`,
    )
    .replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', `texture2D( map, crispUv(vMapUv, ${size}), ${bias} )`))
    .replace(
      '#include <emissivemap_fragment>',
      THREE.ShaderChunk.emissivemap_fragment.replace('texture2D( emissiveMap, vEmissiveMapUv )', `texture2D( emissiveMap, crispUv(vEmissiveMapUv, ${size}), ${bias} )`),
    );
}

let handMaterials: Record<Look, THREE.MeshBasicMaterial> | null = null;

/**
 * Карты в моей руке — без света сцены: на закате они желтели, ночью синели, а те, которыми нельзя ходить,
 * становились почти чёрными. Здесь цвет рисунка всегда свой, меняется только яркость; недоступные карты
 * притушены, но читаются.
 */
function getHandMaterials(): Record<Look, THREE.MeshBasicMaterial> {
  if (!handMaterials) {
    const map = getCardAtlas();
    const make = (color: number) => {
      const material = new THREE.MeshBasicMaterial({ map, color, alphaTest: 0.5, toneMapped: false, fog: false });
      material.onBeforeCompile = (shader) => sharpArt(shader, map);
      material.customProgramCacheKey = () => 'card-hand';
      return material;
    };
    handMaterials = { normal: make(0xe2ddd3), dim: make(0x8d8a94), lit: make(0xfffaf0), chosen: make(0xffffff) };
  }
  return handMaterials;
}

function getMaterials(): Record<Look, THREE.MeshLambertMaterial> {
  if (!materials) {
    const map = getCardAtlas();
    // Прозрачные скруглённые углы карты (альфа-канал атласа) не рисуем.
    // Матовая бумага без бликов: яркость лица карты ограничена (CARD_MAX_LIGHT) ниже порога
    // свечения картинки (bloom 0.9). Иначе карта, взлетая к лампе или поднимаясь к камере,
    // пересвечивалась в белое пятно с ореолом и её нельзя было прочитать.
    const cut = (material: THREE.MeshLambertMaterial, cap = CARD_MAX_LIGHT) => {
      material.alphaTest = 0.5;
      const previous = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        previous.call(material, shader, renderer);
        sharpArt(shader, map);
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `outgoingLight = min(outgoingLight, vec3(${cap.toFixed(3)}));\n#include <opaque_fragment>`,
        );
      };
      material.customProgramCacheKey = () => `card-matte-${cap}`;
      return material;
    };
    materials = {
      // Бумага светлее прежней, но не белая: вместе с более ярким светом над столом карты
      // на 30 % светлее и при этом не «выгорают» под лампой.
      normal: cut(retro(new THREE.MeshLambertMaterial({ map, flatShading: true, color: 0xe4e0d8 }))),
      // Затемнённая карта: ею сейчас ходить нельзя.
      dim: cut(retro(new THREE.MeshLambertMaterial({ map, flatShading: true, color: 0x6c6a7c }))),
      // Подсвеченная карта: ею можно ходить (или все карты, пока я заказываю). Светится сама
      // (emissive по картинке карты): веер у самой камеры, далеко от лампы и лицом от неё —
      // без своего свечения он выглядел тёмным.
      lit: cut(
        retro(new THREE.MeshLambertMaterial({ map, flatShading: true, emissive: 0xe8e2d6, emissiveMap: map, color: 0xeae6de })),
        0.88, // подсвеченная — чуть ярче обычной, но тоже без ореола
      ),
      // Выбранная карта: светится ярче остальных.
      chosen: cut(
        retro(new THREE.MeshLambertMaterial({ map, flatShading: true, emissive: 0xfff2d8, emissiveMap: map, color: 0xeae6de })),
        0.88,
      ),
    };
  }
  return materials;
}

function setFaceUv(uv: THREE.BufferAttribute, faceIndex: number, cell: number, point = false): void {
  const [u0, v0, u1, v1] = cellUv(cell);
  const base = faceIndex * 4;
  if (point) {
    // Торец: все четыре угла смотрят в одну точку однотонной ячейки.
    for (let i = 0; i < 4; i++) uv.setXY(base + i, (u0 + u1) / 2, (v0 + v1) / 2);
    return;
  }
  // Небольшой отступ внутрь ячейки, чтобы не цеплять соседние карты атласа.
  const eu = (u1 - u0) * 0.008;
  const ev = (v1 - v0) * 0.006;
  uv.setXY(base + 0, u0 + eu, v1 - ev);
  uv.setXY(base + 1, u1 - eu, v1 - ev);
  uv.setXY(base + 2, u0 + eu, v0 + ev);
  uv.setXY(base + 3, u1 - eu, v0 + ev);
}

/** Золотое свечение за картой: рамка вокруг карты, которой можно ходить. */
let haloParts: { geometry: THREE.PlaneGeometry; lit: THREE.MeshBasicMaterial; chosen: THREE.MeshBasicMaterial } | null = null;
function getHalo() {
  if (!haloParts) {
    const material = (color: number, opacity: number) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false, toneMapped: false });
    haloParts = {
      // Тонкая и полупрозрачная кайма — заметна, но не кричит.
      geometry: new THREE.PlaneGeometry(CARD_W + 0.06, CARD_H + 0.06),
      lit: material(0xe0b450, 0.12),
      chosen: material(0xe8c87a, 0.45),
    };
  }
  return haloParts;
}

/**
 * Золотой контур карт комбинации (рецепта предмета): тонкая рамка ПОВЕРХ края карты — в веере карты
 * перекрывают друг друга, и рамка за картой не видна. Внутрь заходит лишь на 1 мм: индексы и рисунок
 * не закрыты.
 */
let comboGeometry: THREE.ShapeGeometry | null = null;
function getComboGeometry(): THREE.ShapeGeometry {
  if (!comboGeometry) {
    const rect = (w: number, h: number) => {
      const path = new THREE.Path();
      path.moveTo(-w / 2, -h / 2);
      path.lineTo(w / 2, -h / 2);
      path.lineTo(w / 2, h / 2);
      path.lineTo(-w / 2, h / 2);
      path.closePath();
      return path;
    };
    const outer = new THREE.Shape(rect(CARD_W + 0.05, CARD_H + 0.05).getPoints());
    outer.holes.push(rect(CARD_W - 0.02, CARD_H - 0.02));
    comboGeometry = new THREE.ShapeGeometry(outer);
  }
  return comboGeometry;
}

const UP = new THREE.Vector3(0, 1, 0);
const spinQuaternion = new THREE.Quaternion();

function ease(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export class Card3D {
  readonly mesh: THREE.Mesh;
  /** Имя места, которое карта сейчас занимает (см. tableView.ts). */
  key = '';
  face: Card | null = null;
  /** false — карта никогда не отбрасывает тень (показ козыря). */
  shadows = true;

  private uv: THREE.BufferAttribute;
  private fromPosition = new THREE.Vector3();
  private fromQuaternion = new THREE.Quaternion();
  private fromScale = 1;
  private target: PoseSource | null = null;
  private progress = 1;
  private duration = 0.3;
  private delay = 0;
  private arc = 0;
  private spin = 0;
  private onArrive: (() => void) | null = null;
  private halo: THREE.Mesh;

  constructor() {
    const geometry = new THREE.BoxGeometry(CARD_W, CARD_H, CARD_T);
    this.uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
    // Порядок граней коробки: +x, -x, +y, -y, +z (лицо), -z (рубашка).
    for (let face = 0; face < 4; face++) setFaceUv(this.uv, face, CELL_EDGE, true);
    setFaceUv(this.uv, 4, CELL_BACK);
    setFaceUv(this.uv, 5, CELL_BACK);
    this.mesh = new THREE.Mesh(geometry, getMaterials().normal);
    this.mesh.userData.card3d = this;
    this.mesh.castShadow = true;

    // Рамка лежит сразу за лицом карты и чуть больше неё — снаружи видна золотая кайма.
    const halo = getHalo();
    this.halo = new THREE.Mesh(halo.geometry, halo.lit);
    this.halo.position.z = CARD_T / 2 - 0.002;
    this.halo.visible = false;
    this.mesh.add(this.halo);
  }

  /** Показать на лице карту (или рубашку, если карта неизвестна). */
  setFace(card: Card | null): void {
    this.face = card;
    setFaceUv(this.uv, 4, card ? cardCell(card) : CELL_BACK);
    this.uv.needsUpdate = true;
  }

  private crisp = false;
  /** Рисовать карту чётким слоем (см. CRISP_LAYER в stage.ts): она у меня в руке, у самых глаз. */
  setCrisp(on: boolean): void {
    if (on === this.crisp && !on) return;
    if (on !== this.crisp) {
      this.crisp = on;
      this.setLook(this.look);
    }
    this.mesh.traverse((object) => object.layers.set(on ? 1 : 0)); // и рамки: они могли появиться позже
  }

  setLook(look: Look): void {
    this.look = look;
    this.mesh.material = (this.crisp ? getHandMaterials() : getMaterials())[look];
    this.applyHalo();
  }

  private look: Look = 'normal';
  /** Своя переливающаяся кайма (покер в руке); null — обычная. */
  private shimmer: THREE.MeshBasicMaterial | null = null;
  private shimmerOn = false;

  /** Кайма карты переливается цветом `color` (покер в руке); null — обычная кайма по виду карты. */
  setShimmer(color: THREE.Color | null): void {
    if (color) {
      this.shimmer ??= new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false, fog: false, toneMapped: false });
      this.shimmer.color.copy(color);
    }
    this.shimmerOn = color !== null;
    this.applyHalo();
  }

  private applyHalo(): void {
    // Выбранная карта — своя яркая кайма; иначе у покера — переливы, у подсвеченной — золотая.
    if (this.look === 'chosen' || !this.shimmerOn || !this.shimmer) {
      this.halo.visible = this.look === 'lit' || this.look === 'chosen';
      this.halo.material = this.look === 'chosen' ? getHalo().chosen : getHalo().lit;
      this.halo.scale.setScalar(1);
      return;
    }
    this.halo.visible = true;
    this.halo.material = this.shimmer;
    this.halo.scale.set(1.06, 1.04, 1);
  }

  /** Контур комбинации: своя рамка (не трогает лицо и обычную кайму), плавно проявляется и гаснет. */
  private combo: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial> | null = null;
  private comboLevel = 0;
  private comboTarget = new THREE.Color();

  /**
   * Карта входит в комбинацию из руки (рецепт предмета): тонкий контур цвета рецепта, мягкое мерцание.
   * `pulse` 0…1 — общая фаза мерцания (у всех карт комбинации одинаковая).
   */
  setCombo(color: string | null, pulse: number, delta: number): void {
    const on = color !== null;
    this.comboLevel = THREE.MathUtils.clamp(this.comboLevel + (on ? delta / 0.6 : -delta / 0.3), 0, 1);
    if (this.comboLevel <= 0) {
      if (this.combo) this.combo.visible = false;
      return;
    }
    if (!this.combo) {
      const material = new THREE.MeshBasicMaterial({ color: color ?? 0xffd35a, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false });
      this.combo = new THREE.Mesh(getComboGeometry(), material);
      this.combo.position.z = CARD_T / 2 + 0.003; // чуть над лицом карты
      this.mesh.add(this.combo);
    }
    this.combo.visible = true;
    // Цвет рецепта; при смене (карта в двух рецептах) — плавный переход.
    if (color) this.combo.material.color.lerp(this.comboTarget.set(color), Math.min(1, delta * 6));
    // Мягкое мерцание: от 0,6 до 0,9 — тонкая рамка, рисунок карты не перекрыт.
    this.combo.material.opacity = this.comboLevel * (0.55 + 0.06 * pulse);
  }

  /** Мгновенно поставить карту в позу. */
  place(pose: PoseSource): void {
    this.target = pose;
    this.progress = 1;
    this.delay = 0;
    this.apply(typeof pose === 'function' ? pose() : pose, 1);
  }

  /** Плавно перелететь в новую позу. */
  moveTo(pose: PoseSource, options: MoveOptions = {}): Promise<void> {
    this.fromPosition.copy(this.mesh.position);
    this.fromQuaternion.copy(this.mesh.quaternion);
    this.fromScale = this.mesh.scale.x;
    this.target = pose;
    this.progress = 0;
    this.duration = options.duration ?? 0.35;
    this.delay = options.delay ?? 0;
    this.arc = options.arc ?? 0;
    this.spin = options.spin ?? 0;
    this.onArrive?.(); // предыдущий полёт прерван — считаем его завершённым
    return new Promise((resolve) => {
      this.onArrive = resolve;
    });
  }

  /**
   * Два перелёта подряд: сначала в `first`, потом в `second`. Если по дороге карту отправили
   * куда-то ещё (новый moveTo), второй перелёт не начинается.
   */
  async moveVia(first: PoseSource, firstOptions: MoveOptions, second: PoseSource, secondOptions: MoveOptions): Promise<void> {
    await this.moveTo(first, firstOptions);
    if (this.target === first) await this.moveTo(second, secondOptions);
  }

  get moving(): boolean {
    return this.progress < 1;
  }

  update(delta: number): void {
    // Тень даёт только карта в полёте или в руке: десятки карт, лежащих плашмя на сукне, почти не
    // отбрасывают видимой тени, а каждая — лишняя отрисовка в проходе теней.
    this.mesh.castShadow = this.shadows && (this.progress < 1 || typeof this.target === 'function');
    if (!this.target) return;
    const pose = typeof this.target === 'function' ? this.target() : this.target;
    if (this.progress >= 1) {
      // Карта на месте; если место движется (рука у камеры) — следуем за ним.
      if (typeof this.target === 'function') this.apply(pose, 1);
      return;
    }
    if (this.delay > 0) {
      this.delay -= delta;
      return;
    }
    this.progress = Math.min(1, this.progress + delta / this.duration);
    this.apply(pose, ease(this.progress));
    if (this.progress >= 1) {
      const done = this.onArrive;
      this.onArrive = null;
      done?.();
    }
  }

  private apply(pose: Pose, k: number): void {
    const scale = pose.scale ?? 1;
    if (k >= 1) {
      this.mesh.position.copy(pose.position);
      this.mesh.quaternion.copy(pose.quaternion);
      this.mesh.scale.setScalar(scale);
      return;
    }
    this.mesh.position.lerpVectors(this.fromPosition, pose.position, k);
    this.mesh.position.y += Math.sin(Math.PI * k) * this.arc;
    this.mesh.quaternion.slerpQuaternions(this.fromQuaternion, pose.quaternion, k);
    if (this.spin !== 0) this.mesh.quaternion.premultiply(spinQuaternion.setFromAxisAngle(UP, this.spin * Math.sin(Math.PI * k)));
    this.mesh.scale.setScalar(this.fromScale + (scale - this.fromScale) * k);
  }
}
