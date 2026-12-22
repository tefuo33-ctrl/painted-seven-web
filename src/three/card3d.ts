// Одна 3D-карта: тонкая коробочка с лицом и рубашкой из атласа, умеет плавно перелетать.

import * as THREE from 'three';
import { type Card } from '../engine';
import { CELL_BACK, CELL_EDGE, cardCell, cellUv, getCardAtlas } from './cardAtlas';
import { ComboGlow } from './comboGlow';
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

/** Холодный отблеск на карте (семёрка пик легла на стол): точка (мир) и сила 0…1. */
export const cardFlash = { value: new THREE.Vector4() };

/**
 * Поправка света для карт на столе: лампа тёплая, и бумага желтела — чуть возвращаем белизну. В «Тёмной» лампа белая,
 * и поправка другая (setCardLight).
 */
const CARD_LIGHT_WARM = new THREE.Vector3(0.56, 0.83, 1.06);
const CARD_LIGHT_WHITE = new THREE.Vector3(0.74, 0.79, 0.84);
const cardLight = { value: CARD_LIGHT_WARM.clone() };
/** «Тёмная»: сами карты другие — бумага холодно-белая, рисунок и масти гуще. */
const cardNight = { value: 0 };
const NIGHT_ART = `
      float inkTop = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
      float paper = smoothstep(0.42, 0.6, min(outgoingLight.r, min(outgoingLight.g, outgoingLight.b)) / max(inkTop, 1e-4)) * smoothstep(0.12, 0.3, inkTop);
      vec3 nightInk = mix(pow(max(outgoingLight, 0.0), vec3(1.35)) * 1.15, inkTop * vec3(0.93, 0.97, 1.0), paper);
      outgoingLight = mix(outgoingLight, nightInk, uCardNight);`;
/** `white` — насколько лампа над столом белая (0 — обычный раунд, 1 — «Тёмная»). */
export function setCardLight(white: number): void {
  cardLight.value.lerpVectors(CARD_LIGHT_WARM, CARD_LIGHT_WHITE, white);
  cardNight.value = white;
}

/** Ребро карты: тонкая светлая кромка сверху и тёмная снизу — видно толщину бумаги. */
const EDGE_LIGHT = `
      vec2 cardUv = fract(vMapUv * vec2(10.0, 5.0));
      float rim = smoothstep(0.978, 0.99, cardUv.y) - smoothstep(0.022, 0.01, cardUv.y);`;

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
      material.onBeforeCompile = (shader) => {
        sharpArt(shader, map);
        // Мягкая полоса света стоит на месте, карта проходит под ней: поднял или сдвинул — чуть заиграла.
        shader.vertexShader = `varying vec3 vCardAt;\n${shader.vertexShader}`.replace('#include <project_vertex>', '#include <project_vertex>\n\tvCardAt = mvPosition.xyz;');
        shader.uniforms.uCardNight = cardNight;
        shader.fragmentShader = `uniform float uCardNight;\nvarying vec3 vCardAt;\n${shader.fragmentShader}`.replace(
          '#include <opaque_fragment>',
          `${EDGE_LIGHT}
      vec2 seen = vCardAt.xy / -vCardAt.z;
      float gloss = exp(-pow((seen.x * 0.35 + seen.y + 0.3) * 9.0, 2.0));
      outgoingLight *= 1.0 + 0.07 * gloss + 0.08 * rim;${NIGHT_ART}
      #include <opaque_fragment>`,
        );
      };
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
        shader.uniforms.uCardFlash = cardFlash;
        shader.uniforms.uCardLight = cardLight;
        shader.uniforms.uCardNight = cardNight;
        shader.vertexShader = `varying vec3 vCardAt;\n${shader.vertexShader}`.replace('#include <project_vertex>', '#include <project_vertex>\n\tvCardAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        // Лёгкий глянец бумаги: отражение люстры под своим углом, поэтому в полёте карта на миг светлеет.
        shader.fragmentShader = `uniform vec4 uCardFlash;\nuniform float uCardNight;\nuniform vec3 uCardLight;\nvarying vec3 vCardAt;\n${shader.fragmentShader}`.replace(
          '#include <opaque_fragment>',
          `${EDGE_LIGHT}
      vec3 toLamp = normalize((viewMatrix * vec4(0.0, 8.0, 0.0, 1.0)).xyz + vViewPosition);
      float gloss = pow(max(dot(normal, normalize(toLamp + normalize(vViewPosition))), 0.0), 60.0);
      // Лампа тёплая — бумага желтела; чуть возвращаем белизну. И слабее общий свет: иначе бумага упирается
      // в потолок ниже, а рисунок светлеет дальше — масти и фигуры бледнели.
      // Своё свечение карты (подсвеченная) не красим: оно и так нейтральное, иначе уходит в сиреневый.
      outgoingLight = (outgoingLight - totalEmissiveRadiance) * uCardLight + totalEmissiveRadiance * vec3(0.8, 0.74, 0.62);
      outgoingLight *= 1.0 + 0.08 * rim + 0.14 * gloss; // умножением: прибавка засвечивала тёмный рисунок${NIGHT_ART}
      // Потолок — с сохранением оттенка: по каналам отдельно бумага уходила в желтизну и зелень.
      outgoingLight *= min(1.0, ${cap.toFixed(3)} / max(max(outgoingLight.r, outgoingLight.g), max(outgoingLight.b, 1e-4)));
      outgoingLight += vec3(0.1, 0.1, 0.42) * uCardFlash.w * (1.0 - smoothstep(0.6, 1.3, distance(vCardAt, uCardFlash.xyz)));
      #include <opaque_fragment>`,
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

  /** Свечение комбинации (см. comboGlow.ts): не трогает лицо и обычную кайму. */
  private combo: ComboGlow | null = null;
  private comboLevel = 0;

  /**
   * Карта входит в комбинации с цветами `colors` и панель комбинаций открыта; null — не светится.
   * `offset` — место карты в руке: волна свечения идёт через весь веер. `gold` 1…0 — короткий золотой контур.
   */
  setCombo(colors: readonly string[] | null, offset: number, time: number, delta: number, gold = 0): void {
    if (!colors && this.comboLevel <= 0 && gold <= 0 && !this.combo?.mesh.visible) return;
    this.comboLevel = THREE.MathUtils.clamp(this.comboLevel + (colors ? delta / 0.3 : -delta / 0.2), 0, 1);
    if (!this.combo) {
      this.combo = new ComboGlow(CARD_W, CARD_H);
      this.combo.mesh.position.z = CARD_T / 2 + 0.003; // чуть над лицом карты
      this.mesh.add(this.combo.mesh);
    }
    this.combo.update(colors, offset, time, this.comboLevel, gold);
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

  /** Карта уже лежит в этом месте или летит именно туда. */
  headedTo(pose: PoseSource): boolean {
    if (!this.target || typeof this.target === 'function' || typeof pose === 'function') return false;
    return this.target.position.distanceToSquared(pose.position) < 1e-8 && this.target.quaternion.angleTo(pose.quaternion) < 1e-3;
  }

  /** Карта держится за движущееся место (рука персонажа или мой веер), а не лежит сама. */
  get following(): boolean {
    return typeof this.target === 'function';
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
