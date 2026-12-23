// Анимации предметов на столе (модели из 3D-сессии: public/models/items/<id>.glb, кубики 0,5 см в настоящую
// величину, Actions по ТЗ). Что и когда случилось, решает партия (события предметов в TableState);
// здесь — только показ: предмет появляется у нужного места, играет свою анимацию и исчезает.
// Конверт остаётся закрытым на столе, пока заказ скрыт, и открывается, когда заказ раскрыт.

import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ItemId } from '../engine';
import { type Card } from '../engine';
import { CIGAR_SMOKE, type HeadFit, type HeadFits } from './character';
import type { FirstPerson } from './firstPerson';
import { BloodStains } from './blood';
import { Card3D } from './card3d';
import { GUN, Revolver, recoil } from './gunshot';
import { dressItem, loadItemModel } from './itemModels';
import { loadTemplate as loadGoldBar } from './goldBars';
import { FELT_RADIUS, METRE, seatPoint } from './table';
import { CigarSmoke } from './cigarSmoke';
import { MouthSmoke } from './mouthSmoke';
import { Crumbs } from './crumbs';
import { flash } from './shine';
import { CLIP_CUES, SET_SOUND } from './itemCues';
import { playItemSound } from '../ui/itemSounds';

/**
 * Персонажи за столом — для предметов, которые они берут в руки (сигара) или пьют (виски). Задаёт стол
 * (TableView.itemActors), без него предметы играются сами по себе, как раньше.
 */
export interface ItemActors {
  /** Рука персонажа, свободная от карт; null — на месте никого. */
  freeSide(seat: number): 'L' | 'R' | null;
  /**
   * Сигара в руке: `object` — Cigar_Body, `phase` — секунды затяжки (CIGAR_SMOKE). Звать каждый кадр после
   * анимации предмета; персонаж сам берёт её, зажимает пальцами и ставит; null — сигары больше нет.
   */
  smokeCigar(seat: number, side: 'L' | 'R', object: THREE.Object3D | null, phase: number): void;
  /** Середина рта и куда смотрит лицо (мир); false — модели нет. */
  mouth(seat: number, mouth: THREE.Vector3, forward: THREE.Vector3): boolean;
  /** Выпил: навеселе на `seconds` секунд. */
  drunk(seat: number, seconds: number): void;
  /** Надеть предмет на голову персонажа (розовые очки); null — снять. false — персонажа нет. */
  wearOnHead(seat: number, object: THREE.Object3D | null, fits: HeadFits | null): boolean;
  /** Пистолет в руке персонажа: звать каждый кадр, null — убрал (см. Character.holdGun). */
  holdGun(seat: number, side: 'L' | 'R', object: THREE.Object3D | null, grip: THREE.Vector3, phase: number, at: THREE.Vector3): void;
  /** Грудь персонажа (мир); null — на месте никого. */
  chest(seat: number): THREE.Vector3 | null;
  /** Убит до конца раунда (`quiet` — без падения: партию продолжили) или снова за столом. */
  setDead(seat: number, on: boolean, quiet: boolean): void;
  /** Какая посадка у персонажа на этом месте (у повязки от неё зависят клипы). */
  headFit(seat: number, fits: HeadFits): HeadFit | null;
}

/** Событие для показа: кто применил (место за столом), на кого, где 7♠ (конь — только применившему). */
export interface ItemShow {
  seq: number;
  item: ItemId;
  seat: number;
  targetSeat?: number;
  /** Шахматный конь: место владельца 7♠ (только у применившего); null — ни у кого или неизвестно. */
  ownerSeat?: number | null;
  /** Монокль: подсмотренная карта (только у применившего). */
  card?: Card;
  /** Конверт в «Минусах» и «Плюсах»: внутрь кладут карту, а не слитки. */
  stash?: boolean;
}

/** Какая анимация играется при применении. */
const USE_ACTION: Record<ItemId, string> = {
  ITEM_BLINDFOLD: 'Blindfold_Idle_Table',
  ITEM_ENVELOPE: 'Envelope_Open',
  ITEM_WHISKEY: 'Whiskey_Pour',
  ITEM_CIGAR: 'Cigar_PickUp',
  ITEM_MONOCLE: 'Monocle_Inspect',
  ITEM_CHESS_KNIGHT: 'ChessKnight_Jump',
  ITEM_PINK_GLASSES: 'PinkGlasses_Inspect',
  ITEM_CARD_PRESS: 'CardPress_Activate',
  ITEM_PISTOL: '', // клипов нет: выстрел — gunshot.ts
};

/**
 * Предметы, у которых применение — несколько анимаций подряд (каждая двигает свои части, поэтому
 * прошлые остаются в последнем кадре: пробка лежит на столе, пока наливают и чокаются).
 */
const USE_SEQUENCE: Partial<Record<ItemId, string[]>> = {
  ITEM_WHISKEY: ['Whiskey_Uncork', 'Whiskey_Pour', 'Whiskey_Toast'],
  ITEM_CIGAR: ['Cigar_PickUp', 'Cigar_Light', 'Cigar_Puff', 'Cigar_PutDown'],
  ITEM_CARD_PRESS: ['CardPress_PlaceCard', 'CardPress_Activate', 'CardPress_Reset'],
};

/** Сигара: огонёк не светится, пока не зажгли; зажигалка касается его на этой секунде Cigar_Light. */
const CIGAR_LIT_AT = 1.5;
/** Сигара: на этой секунде Cigar_Puff огонёк вспыхивает при затяжке — выходит группа дыма. */
const CIGAR_PUFF_AT = 1.1;
/**
 * Сигара в руке персонажа: после прикуривания рука берёт её, подносит ко рту, он затягивается, опускает
 * руку и выдыхает дым изо рта, потом отдаёт сигару обратно — её кладут (Cigar_PutDown). Расписание —
 * CIGAR_SMOKE в character.ts (секунды от того мига, когда рука берёт сигару); Cigar_Puff (вспышка
 * огонька) начинается на CIGAR_SMOKE.puffClip, Cigar_PutDown — на CIGAR_SMOKE.release.
 */
/** Сигару, которую возьмёт персонаж, кладём ближе к его руке: у края сукна, сбоку от свободной руки. */
const CIGAR_REACH_SPOT = 0.93;
const CIGAR_REACH_SIDE = 1.3;
/** Навеселе после виски (с). */
const DRUNK_SECONDS = 11;

/**
 * Во сколько раз предмет крупнее настоящего. Модели и так крупные (конь 32 см, виски 41 см) и читаются
 * с обычной камеры; у своего места предмет ближе к камере и кажется больше.
 */
const ITEM_SCALE = 1;
/** Где предмет стоит: на сукне между игроком и центром (доля радиуса сукна от центра). */
const SPOT = 0.42;
/** Виски с игроком напротив: на столько сбоку от середины стола. */
const WHISKEY_ASIDE = 3.4;
/** Появление и исчезание (с). */
const FADE = 0.3;
/** Сколько предмет стоит после конца анимации (с). */
const HOLD = 0.8;
/** Предметы, которые соперник надевает на себя: корень модели, посадка, клипы по порядку и сколько потом держит (с). */
const WORN: Partial<Record<ItemId, { root: string; fits: string; clips: string[]; hold: number }>> = {
  ITEM_PINK_GLASSES: { root: 'PinkGlasses_Root', fits: 'pink_glasses_fit', clips: ['PinkGlasses_PickUp', 'PinkGlasses_Wear', 'PinkGlasses_Inspect'], hold: 2.5 },
  ITEM_MONOCLE: { root: 'Monocle_Root', fits: 'monocle_fit', clips: ['Monocle_PickUp', 'Monocle_Inspect', 'Monocle_PutDown'], hold: 0 },
};
/** Повязка на голове того, кто заказывает вслепую: надеть и завязать; снимается, когда он сделал заказ. */
const BLINDFOLD_ON = ['Blindfold_Position', 'Blindfold_Wrap', 'Blindfold_Tighten'];
/** Конверт: сколько слитков кладут внутрь, с каким промежутком и за сколько каждый опускается (с). */
const ENVELOPE_BARS = 3;
const BAR_STAGGER = 0.3;
const BAR_DROP = 0.45;
/** Слиток в конверте мельче, чем на столе (12 см): иначе три не поместились бы в карман. */
const BAR_IN_ENVELOPE = 0.7;
/** Карта (1 × 1,5 единицы) в конверте: 8 × 12 см. */
const CARD_IN_ENVELOPE = 0.08;

interface Live {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  /** Секунд до конца показа (Infinity — пока не скажут убрать). */
  left: number;
  age: number;
  leaving: number;
  /** Предмет поставила моя рука: он уже на столе в полную величину — появляться не нужно. */
  placed?: boolean;
  /** Анимации, которые ещё ждут своей очереди: когда начать (с от начала показа). */
  queue?: { at: number; run: () => void }[];
  /** Материалы только этой копии (освободить, когда предмет уйдёт). */
  owned?: THREE.Material[];
  /** Что сделать, когда показ закончился (снять очки с головы). */
  onEnd?: () => void;
  /** Конверт: слитки, которые падают внутрь, и когда закрывать клапан (с от начала показа). */
  bars?: THREE.Mesh[];
  /** В конверт кладут карту, а не слитки. */
  stash?: boolean;
  barsFrom?: number;
  closeAt?: number;
  /** Конверт: с этой секунды он закрыт и просто лежит — можно показывать следующий предмет. */
  settled?: number;
  closeClip?: THREE.AnimationClip | null;
  /** Сигара: дым из огонька. */
  smoke?: CigarSmoke;
  /** Сигара: огонёк — с какой секунды тлеет и когда затяжка (с от начала показа). */
  ember?: { material: THREE.MeshStandardMaterial; litAt: number; puffAt: number };
  /** Сигара в руке персонажа: место, рука, части модели, когда началась затяжка. */
  hand?: {
    seat: number;
    side: 'L' | 'R';
    body: THREE.Object3D;
    /** Когда рука берёт сигару (с от начала показа). */
    takeAt: number;
    exhaled: boolean;
    /** Поза сигары по анимации предмета (персонаж каждый кадр переставляет её в руку — возвращаем до mixer). */
    clipPos: THREE.Vector3;
    clipQuat: THREE.Quaternion;
  };
  /** Пистолет: кто стреляет, какой рукой (null — лежит на сукне) и в кого. */
  gun?: { revolver: Revolver; seat: number; side: 'L' | 'R' | null; target: number };
  /** Конь: куда перебраться к концу прыжков. */
  from?: THREE.Vector3;
  to?: THREE.Vector3;
  travel?: number;
}

/** Свой материал огонька сигары у этой копии модели (общий светился бы у всех сразу). */
function emberMaterial(model: THREE.Object3D): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  model.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh.material as THREE.Material).name !== 'Cigar_EmberOrange') return;
    if (!found) {
      found = (mesh.material as THREE.MeshStandardMaterial).clone();
      found.color.multiplyScalar(0.35); // свой цвет почти не виден: у угля «горит» свечение, а не краска
      found.emissive.setRGB(1, 0.37, 0.05); // краснее нельзя: цветокоррекция гасит чистый красно-оранжевый
    }
    mesh.material = found;
  });
  return found;
}

/** Огонёк сигары: `lit` — секунд как зажгли, `puff` — секунд от затяжки. Тлеет, чуть дыша, а при затяжке разгорается. */
function emberGlow(lit: number, puff: number): number {
  if (lit < 0) return 0;
  const breath = 0.8 + 0.12 * Math.sin(lit * 2.3) + 0.06 * Math.sin(lit * 5.1);
  return Math.min(1, lit / 0.3) * (breath + 0.8 * Math.exp(-((puff / 0.45) ** 2)));
}

/**
 * Сыграть клип один раз и остаться в последнем кадре. Идущие клипы, которые двигают те же части, он сменяет;
 * остальные остаются в своём последнем кадре (пробка лежит на столе, пока наливают).
 */
function playOver(mixer: THREE.AnimationMixer, clip: THREE.AnimationClip, running: THREE.AnimationAction[]): void {
  const tracks = new Set(clip.tracks.map((track) => track.name));
  for (let i = running.length - 1; i >= 0; i--) {
    if (!running[i].getClip().tracks.some((track) => tracks.has(track.name))) continue;
    running[i].stop();
    running.splice(i, 1);
  }
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.reset().play();
  running.push(action);
}

// Временные объекты для сигары в руке (каждый кадр ничего не создаём).
const MOUTH = new THREE.Vector3();
const FACE = new THREE.Vector3();
const TEMP = new THREE.Vector3();

export class ItemFx {
  readonly group = new THREE.Group();
  /** Персонажи за столом (задаёт стол); null — предметы без персонажей. */
  actors: ItemActors | null = null;
  /** Мои руки от первого лица (задаёт стол); null — мои предметы сразу на столе. */
  firstPerson: FirstPerson | null = null;
  /** Я надел розовые очки — экран розовеет (зовётся, когда оправа дошла до глаз). */
  onGlassesWorn: () => void = () => {};
  /** Кому сейчас завязаны глаза (место → показ). */
  private blindfolds = new Map<number, Live>();
  /** Чей предмет сейчас на голове: снимает только тот показ, который надел последним. */
  private headOwner = new Map<number, Live>();
  /** В меня попали (зовётся в миг выстрела). */
  onShot: (seat: number) => void = () => {};
  /** Застреленные места (в них уже попали) и те, в кого ещё только стреляют: место → сколько выстрелов впереди. */
  private dead = new Set<number>();
  private wantDead = new Set<number>();
  private aimed = new Map<number, number>();
  private blood = new BloodStains();
  /** Дым изо рта после затяжки (один пул на стол). */
  private mouthSmoke = new MouthSmoke();
  /** Пыль, капли, искры, сургуч (один пул на стол). */
  private crumbs = new Crumbs();

  constructor() {
    this.group.add(this.mouthSmoke.group, this.crumbs.mesh, this.blood.group);
  }
  private live: Live[] = [];
  /** Закрытые конверты на столе: место → показ. */
  private envelopes = new Map<number, Live>();

  /** Звуки и кубики клипа `name`, который начнётся на `start` секунде показа: добавить в очередь. */
  private cue(queue: { at: number; run: () => void }[], name: string, start: number, model: THREE.Object3D | null): void {
    for (const cue of CLIP_CUES[name.split('__')[0]] ?? []) {
      queue.push({
        at: start + cue.at,
        run: () => {
          if (cue.sound) playItemSound(cue.sound);
          if (!model || (!cue.crumbs && !cue.flash)) return;
          const from = (cue.node && model.getObjectByName(cue.node)) || model;
          const at = from.getWorldPosition(new THREE.Vector3());
          at.y += (cue.lift ?? 0) * METRE;
          if (cue.flash) flash(at, cue.flash, 0.55);
          if (cue.crumbs) this.crumbs.burst(cue.crumbs, this.group.worldToLocal(at));
        },
      });
    }
  }

  /** Точка на сукне у места `seat` (между игроком и центром). */
  private spotFor(seat: number): THREE.Vector3 {
    return seatPoint(seat, 0, 0, FELT_RADIUS * SPOT);
  }

  /** Посадки головных предметов на модели персонажей (из 3D-сессии): файл → посадки. */
  private fits = new Map<string, Promise<HeadFits | null>>();
  private loadFits(name: string): Promise<HeadFits | null> {
    let fits = this.fits.get(name);
    if (!fits) {
      fits = fetch(`${import.meta.env.BASE_URL}models/items/${name}.json`)
        .then((response) => (response.ok ? (response.json() as Promise<HeadFits>) : null))
        .catch(() => null);
      this.fits.set(name, fits);
    }
    return fits;
  }

  /**
   * Предмет на голове соперника: модель в пустышке на M_head, клипы — один за другим относительно надетого
   * предмета. null — персонажа или посадки нет.
   */
  private async putOnHead(item: ItemId, seat: number, rootName: string, fitsName: string, names: (fit: HeadFit) => string[], hold: number): Promise<Live | null> {
    const [gltf, fits] = await Promise.all([loadItemModel(item), this.loadFits(fitsName)]);
    const actors = this.actors;
    const fit = fits && actors?.headFit(seat, fits);
    const object = gltf?.scene.getObjectByName(rootName)?.clone(true);
    if (!gltf || !fits || !actors || !fit || !object) return null;
    dressItem(object, item, false);
    if (!actors.wearOnHead(seat, object, fits)) return null;
    const mixer = new THREE.AnimationMixer(object);
    const live: Live = { root: new THREE.Group(), mixer, left: Infinity, age: 0, leaving: 0, queue: [] };
    let duration = 0;
    const running: THREE.AnimationAction[] = [];
    for (const name of names(fit)) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, name);
      if (!clip) continue;
      const start = (): void => playOver(mixer, clip, running);
      if (duration === 0) start();
      else live.queue!.push({ at: duration, run: start });
      this.cue(live.queue!, name, duration, object);
      duration += clip.duration;
    }
    live.queue!.sort((a, b) => a.at - b.at);
    live.left = duration + hold;
    live.onEnd = () => {
      if (this.headOwner.get(seat) !== live) return; // на голове уже другой предмет
      this.headOwner.delete(seat);
      actors.wearOnHead(seat, null, null);
    };
    this.headOwner.set(seat, live);
    this.live.push(live);
    return live;
  }

  /** Глаза завязаны у тех, кто сейчас заказывает вслепую (места); заказал — развязывает. Мои — затемнение экрана. */
  setBlindfolded(seats: number[]): void {
    for (const seat of seats) {
      if (seat === 0 || this.blindfolds.has(seat)) continue;
      const waiting: Live = { root: new THREE.Group(), mixer: new THREE.AnimationMixer(new THREE.Group()), left: 0, age: 0, leaving: 0 };
      this.blindfolds.set(seat, waiting); // место занято, пока модель грузится
      void this.putOnHead('ITEM_BLINDFOLD', seat, 'Blindfold_Root', 'blindfold_fit', (fit) => BLINDFOLD_ON.map((name) => name + (fit.clips ?? '')), Infinity).then((live) => {
        if (!live) return;
        if (this.blindfolds.get(seat) === waiting) this.blindfolds.set(seat, live);
        else live.left = 0; // пока грузилась, он уже заказал
      });
    }
    for (const [seat, live] of this.blindfolds) {
      if (seats.includes(seat)) continue;
      this.blindfolds.delete(seat);
      live.left = Math.min(live.left, 0.35);
    }
  }

  /** Поза предмета в моей руке: ленты повязки сложены, как она лежит на столе; карта пресса — ещё не в кадре. */
  private poseInHand(item: ItemId, gltf: GLTF): (model: THREE.Object3D) => void {
    return (model) => {
      if (item === 'ITEM_CARD_PRESS') model.getObjectByName('CardPress_Card')?.removeFromParent();
      if (item !== 'ITEM_BLINDFOLD') return;
      model.getObjectByName('Blindfold_Knot')?.removeFromParent();
      const clip = THREE.AnimationClip.findByName(gltf.animations, 'Blindfold_Idle_Table');
      if (!clip) return;
      const mixer = new THREE.AnimationMixer(model);
      mixer.clipAction(clip).play();
      mixer.update(0);
    };
  }

  /** Применил я сам и смотрю из-за стола: предмет — в моих руках. true — на столе показывать больше нечего. */
  private async playMine(show: ItemShow, gltf: GLTF, fp: FirstPerson, position: THREE.Vector3): Promise<boolean> {
    switch (show.item) {
      case 'ITEM_MONOCLE':
        await fp.monocle(gltf, show.card ?? null);
        return true;
      case 'ITEM_PINK_GLASSES':
        await fp.glasses(gltf, this.onGlassesWorn);
        return true;
      case 'ITEM_CIGAR':
        await fp.cigar(gltf, () => this.exhaleFrom(fp));
        return true;
      default: {
        const turn = new THREE.Object3D();
        turn.position.copy(position);
        turn.lookAt(0, position.y, 0);
        await fp.carry(show.item, gltf, position, turn.quaternion, this.poseInHand(show.item, gltf));
        return false;
      }
    }
  }

  /** Мой выдох: дым — из-под глаз вперёд над столом. */
  private exhaleFrom(fp: FirstPerson): void {
    playItemSound('exhale');
    fp.eyes(MOUTH, FACE);
    this.mouthSmoke.exhale(this.toGroup(MOUTH, FACE), FACE);
  }

  /** Показы каждого игрока идут по очереди: второй предмет подряд — когда закончился первый. */
  private lines = new Map<number, { now: { live?: Live | null } | null; next: ItemShow[] }>();

  play(show: ItemShow): void {
    let line = this.lines.get(show.seat);
    if (!line) this.lines.set(show.seat, (line = { now: null, next: [] }));
    line.next.push(show);
    if (show.item === 'ITEM_PISTOL' && show.targetSeat !== undefined) this.aimed.set(show.targetSeat, (this.aimed.get(show.targetSeat) ?? 0) + 1);
    this.nextShows();
  }

  /** В кого ещё только стреляют: на табличке и за столом они пока живы. */
  get dying(): number[] {
    return [...this.aimed.keys()];
  }

  /** Кто уже упал: выстрел показан. */
  isFallen(seat: number): boolean {
    return this.dead.has(seat);
  }

  /** Кто убит по правилам. Те, в кого выстрел ещё не показан, падают в миг выстрела. */
  setDead(seats: number[]): void {
    this.wantDead = new Set(seats);
    for (const seat of [...this.dead]) {
      if (this.wantDead.has(seat)) continue;
      this.dead.delete(seat);
      this.blood.remove(seat);
      this.actors?.setDead(seat, false, true);
    }
    for (const seat of seats) if (!this.aimed.has(seat)) this.fall(seat, true);
  }

  private fall(seat: number, quiet: boolean): void {
    if (quiet || !this.dead.has(seat)) this.actors?.setDead(seat, true, quiet); // повтор — если персонажа пересадили
    if (this.dead.has(seat)) return;
    this.dead.add(seat);
    this.blood.add(seat, quiet);
  }

  /** Пуля попала: брызги из груди и падение. */
  private hit(seat: number, from: number): void {
    const left = (this.aimed.get(seat) ?? 1) - 1;
    if (left > 0) this.aimed.set(seat, left);
    else this.aimed.delete(seat);
    const chest = seat === 0 ? null : this.actors?.chest(seat);
    if (chest) {
      const forward = seatPoint(seat, 0, 0, 0).sub(seatPoint(seat, 0, 0, 1));
      const away = seatPoint(seat, 0, 0, 1).sub(seatPoint(from, 0, 0, 1)).normalize();
      this.crumbs.burst('blood', this.group.worldToLocal(chest.addScaledVector(forward, 0.9)), forward.multiplyScalar(2.6).addScaledVector(away, 0.5));
    }
    if (this.wantDead.has(seat)) this.fall(seat, false);
    this.onShot(seat);
  }

  /** Выстрел: в моей руке, в руке персонажа или — если рук не видно — с сукна. */
  private async shoot(show: ItemShow, gltf: GLTF): Promise<Live | null> {
    const target = show.targetSeat!;
    const lines = this.lines;
    if (show.seat === 0 && this.firstPerson?.ready) {
      let fired = false;
      const fire = (): void => {
        if (fired || lines !== this.lines) return;
        fired = true;
        this.hit(target, 0);
      };
      await this.firstPerson.shoot(gltf, this.firstPerson.yawTo(seatPoint(target, 0, 0, FELT_RADIUS)), fire);
      fire(); // руку убрали раньше выстрела (камера ушла) — попадание всё равно было
      return null;
    }
    const side = show.seat === 0 ? null : this.actors?.freeSide(show.seat) ?? null;
    const root = new THREE.Group();
    const model = gltf.scene.clone(true);
    dressItem(model, 'ITEM_PISTOL', true);
    const revolver = new Revolver(model);
    root.add(model);
    root.scale.setScalar(0.0001);
    if (!side) {
      // Лежит на боку на сукне, стволом к цели.
      root.position.copy(this.spotFor(show.seat));
      const aim = this.spotFor(target).sub(root.position);
      root.rotation.y = Math.atan2(-aim.z, aim.x);
      model.rotation.x = -Math.PI / 2;
      model.position.y = 0.02;
    }
    this.group.add(root);
    const live: Live = { root, mixer: new THREE.AnimationMixer(model), left: GUN.end, age: 0, leaving: 0, gun: { revolver, seat: show.seat, side, target } };
    live.queue = [
      { at: 0.05, run: () => playItemSound(side ? 'cigar-take' : 'gun-set') },
      { at: GUN.cock, run: () => playItemSound('gun-cock') },
      {
        at: GUN.fire,
        run: () => {
          playItemSound('shot');
          this.hit(target, show.seat);
          const at = revolver.muzzle.getWorldPosition(new THREE.Vector3());
          flash(at, 2.4, 0.8);
          FACE.set(1, 0, 0).transformDirection(revolver.muzzle.matrixWorld);
          this.mouthSmoke.exhale(this.toGroup(at, FACE), FACE);
        },
      },
    ];
    this.live.push(live);
    return live;
  }

  /** Начать следующий показ у тех, чей прошлый закончился (предмет исчез; конверт — закрылся и лежит). */
  private nextShows(): void {
    for (const line of this.lines.values()) {
      const live = line.now?.live;
      const ended = !line.now || live === null || (live && (!this.live.includes(live) || (live.left === Infinity && live.settled !== undefined && live.age > live.settled)));
      if (!ended) continue;
      const show = line.next.shift();
      if (!show) {
        line.now = null;
        continue;
      }
      const now: { live?: Live | null } = (line.now = {});
      this.present(show).then(
        (shown) => (now.live = shown),
        (error) => {
          console.error(error);
          now.live = null; // показ не вышел — следующий всё равно начнётся
        },
      );
    }
  }

  /** Показать применение. Возвращает предмет на столе или на голове; null — показ уже закончился (в моих руках). */
  private async present(show: ItemShow): Promise<Live | null> {
    const lines = this.lines;
    const gltf = await loadItemModel(show.item);
    if (lines !== this.lines) return null;
    if (show.item === 'ITEM_PISTOL') {
      if (gltf) return this.shoot(show, gltf);
      this.hit(show.targetSeat!, show.seat); // модель не загрузилась — без показа, но попал
    }
    if (!gltf) return null;
    const worn = WORN[show.item];
    const onHead = worn && show.seat !== 0 ? await this.putOnHead(show.item, show.seat, worn.root, worn.fits, () => worn.clips, worn.hold) : null;
    if (onHead) return onHead;
    const at = (show.item === 'ITEM_BLINDFOLD' || show.item === 'ITEM_CARD_PRESS') && show.targetSeat !== undefined ? show.targetSeat : show.seat;
    let position = this.spotFor(at);
    // Виски — между двумя игроками.
    if (show.item === 'ITEM_WHISKEY' && show.targetSeat !== undefined) {
      position = position.lerp(this.spotFor(show.targetSeat), 0.5);
      // Напротив — это середина стола, а там лежит взятка: пьют посреди раунда, поэтому бутылка — сбоку от карт.
      if (position.length() < 2) position = seatPoint(show.seat, WHISKEY_ASIDE, 0, 0);
    }
    const fp = show.seat === 0 && this.firstPerson?.ready ? this.firstPerson : null;
    if (fp && (await this.playMine(show, gltf, fp, position))) return null;
    if (lines !== this.lines) return null; // пока предмет был в руках, партию сменили
    if (!fp && show.seat === 0 && show.item === 'ITEM_PINK_GLASSES') {
      // Смотрю сверху: рук не видно — только розовый оттенок и цифры козырей.
      this.onGlassesWorn();
      return null;
    }
    // Сигара, которую возьмёт персонаж, — у края сукна со стороны его свободной руки (иначе не дотянуться).
    const handSide = show.item === 'ITEM_CIGAR' ? this.actors?.freeSide(show.seat) ?? null : null;
    if (handSide) position = seatPoint(show.seat, handSide === 'R' ? CIGAR_REACH_SIDE : -CIGAR_REACH_SIDE, 0, FELT_RADIUS * CIGAR_REACH_SPOT);
    const root = new THREE.Group();
    const model = gltf.scene.clone(true);
    dressItem(model, show.item, true);
    // Узел повязки появляется только на голове; на столе она развязана.
    if (show.item === 'ITEM_BLINDFOLD') model.getObjectByName('Blindfold_Knot')?.removeFromParent();
    root.add(model);
    root.position.copy(position);
    root.scale.setScalar(fp ? METRE * ITEM_SCALE : 0.0001);
    // Лицом к центру стола.
    root.lookAt(new THREE.Vector3(0, position.y, 0));
    this.group.add(root);
    const mixer = new THREE.AnimationMixer(model);
    // Сигара: свой дым (кубики в Three.js); кубики дыма из модели прячем — они ехали одной колонной.
    let smoke: CigarSmoke | undefined;
    if (show.item === 'ITEM_CIGAR') {
      const ember = model.getObjectByName('Cigar_Ember');
      const gltfSmoke = model.getObjectByName('Cigar_Smoke');
      if (gltfSmoke) gltfSmoke.visible = false;
      if (ember) smoke = new CigarSmoke(model, ember);
    }
    const clips = (USE_SEQUENCE[show.item] ?? [USE_ACTION[show.item]])
      .map((name) => THREE.AnimationClip.findByName(gltf.animations, name))
      .filter((clip): clip is THREE.AnimationClip => !!clip);
    const queue: { at: number; run: () => void }[] = [];
    const running: THREE.AnimationAction[] = [];
    const owned: THREE.Material[] = [];
    let duration = 0;
    let takeAt = -1;
    let glow: Live['ember'];
    for (const clip of clips) {
      // Сигару возьмёт персонаж: перед затяжкой рука берёт её со стола (Cigar_Puff — позже).
      if (handSide && clip.name === 'Cigar_Puff') {
        takeAt = duration;
        duration += CIGAR_SMOKE.puffClip;
      }
      // Следующая анимация сменяет прошлые, если двигает те же части (сигару берут, а потом
      // подносят ко рту); прошлые с другими частями остаются в последнем кадре (пробка на столе).
      const start = (): void => playOver(mixer, clip, running);
      if (duration === 0) start();
      else queue.push({ at: duration, run: start });
      this.cue(queue, clip.name, duration, model);
      if (clip.name === 'Cigar_Light') {
        // Огонёк загорается, когда к нему поднесли зажигалку, и дальше тлеет.
        const ember = emberMaterial(model);
        if (ember) {
          owned.push(ember);
          ember.emissiveIntensity = 0;
          glow = { material: ember, litAt: duration + CIGAR_LIT_AT, puffAt: Infinity };
        }
        if (smoke) queue.push({ at: duration + CIGAR_LIT_AT, run: () => smoke.setLit(true) });
      }
      if (clip.name === 'Cigar_Puff' && glow) glow.puffAt = duration + CIGAR_PUFF_AT;
      if (clip.name === 'Cigar_Puff' && smoke) queue.push({ at: duration + CIGAR_PUFF_AT, run: () => smoke.puff() });
      duration += clip.duration;
      // Кладут сигару, когда рука её отпустила.
      if (handSide && clip.name === 'Cigar_Puff') duration = Math.max(duration, takeAt + CIGAR_SMOKE.release);
    }
    // Виски: оба, кто чокнулся, выпили — навеселе.
    if (show.item === 'ITEM_WHISKEY') {
      const drinkers = [show.seat, show.targetSeat].filter((seat, i, all): seat is number => seat !== undefined && all.indexOf(seat) === i);
      queue.push({
        at: duration,
        run: () =>
          drinkers.forEach((seat) => {
            // Я пью сам — бокал в моей руке; соперник захмелеет сразу.
            if (seat === 0 && this.firstPerson?.ready) void this.firstPerson.drink(gltf, DRUNK_SECONDS);
            else if (seat === 0) this.firstPerson?.drunk(DRUNK_SECONDS);
            else {
              playItemSound('gulp');
              this.actors?.drunk(seat, DRUNK_SECONDS);
            }
          }),
      });
    }
    // Поставили на стол: у каждого предмета свой стук.
    queue.push({ at: fp ? 0 : 0.12, run: () => playItemSound(SET_SOUND[show.item]) });
    if (show.item === 'ITEM_ENVELOPE') {
      for (let i = 0; i < (show.stash ? 1 : ENVELOPE_BARS); i++) queue.push({ at: duration + i * BAR_STAGGER + BAR_DROP * 0.85, run: () => playItemSound(show.stash ? 'card-in' : 'coin') });
      this.cue(queue, 'Envelope_Close', duration + ENVELOPE_BARS * BAR_STAGGER + BAR_DROP, model);
    }
    queue.sort((a, b) => a.at - b.at);
    if (clips.length === 0) duration = 2;
    const live: Live = { root, mixer, left: show.item === 'ITEM_ENVELOPE' ? Infinity : duration + HOLD, age: 0, placed: !!fp, leaving: 0, queue, owned, smoke, ember: glow };
    const body = model.getObjectByName('Cigar_Body');
    if (handSide && body && takeAt >= 0) {
      live.hand = { seat: show.seat, side: handSide, body, takeAt, exhaled: false, clipPos: body.position.clone(), clipQuat: body.quaternion.clone() };
    }
    if (show.item === 'ITEM_CHESS_KNIGHT' && show.ownerSeat !== undefined && show.ownerSeat !== null && show.ownerSeat !== show.seat) {
      live.from = position.clone();
      live.to = this.spotFor(show.ownerSeat);
      live.travel = duration;
    }
    if (show.item === 'ITEM_ENVELOPE') {
      this.envelopes.get(show.seat)?.root.removeFromParent();
      this.envelopes.set(show.seat, live);
      // Открыть → положить слитки → закрыть. Слитков всегда три: настоящее число выдало бы скрытый заказ.
      live.barsFrom = duration;
      live.closeAt = duration + ENVELOPE_BARS * BAR_STAGGER + BAR_DROP;
      live.settled = live.closeAt + 1.2;
      live.closeClip = THREE.AnimationClip.findByName(gltf.animations, 'Envelope_Close');
      if (show.stash) {
        // Карта — рубашкой ко всем: какую убрали, никто не узнает.
        const card = new Card3D();
        card.setFace(null);
        card.mesh.visible = false;
        model.add(card.mesh);
        live.bars = [card.mesh];
        live.stash = true;
      } else void loadGoldBar().then((template) => {
        if (!template) return;
        live.bars = Array.from({ length: ENVELOPE_BARS }, () => {
          const bar = template.clone();
          bar.scale.setScalar(BAR_IN_ENVELOPE);
          bar.visible = false;
          model.add(bar);
          return bar;
        });
      });
    }
    this.live.push(live);
    return live;
  }

  /** Заказы раскрыты: закрытые конверты на этих местах открываются и уходят. */
  revealEnvelopes(stillHidden: number[]): void {
    for (const [seat, live] of this.envelopes) {
      if (stillHidden.includes(seat)) continue;
      this.envelopes.delete(seat);
      live.queue = []; // звуки закрывания, если ещё не прозвучали, уже не нужны
      live.closeAt = undefined; // раскрыли раньше, чем конверт закрылся — сразу открываем
      void loadItemModel('ITEM_ENVELOPE').then((gltf) => {
        const clip = gltf && THREE.AnimationClip.findByName(gltf.animations, 'Envelope_Reveal');
        live.mixer.stopAllAction();
        if (clip) {
          const action = live.mixer.clipAction(clip);
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
          action.play();
        }
        this.cue(live.queue!, 'Envelope_Reveal', live.age, live.root);
        live.left = (clip?.duration ?? 1.5) + HOLD;
      });
    }
  }

  /** Убрать всё со стола и из рук (новая партия, выход в меню). */
  clear(): void {
    this.firstPerson?.cancel();
    this.crumbs.clear();
    for (const live of this.live) this.release(live);
    this.live = [];
    this.lines = new Map();
    this.envelopes.clear();
    this.blindfolds.clear();
    this.headOwner.clear();
    this.aimed.clear();
    this.setDead([]);
    this.blood.clear();
  }

  private release(live: Live): void {
    live.mixer.stopAllAction();
    live.root.removeFromParent();
    for (const material of live.owned ?? []) material.dispose();
    live.onEnd?.();
    live.smoke?.dispose();
    if (live.gun) {
      if (live.gun.side) this.actors?.holdGun(live.gun.seat, live.gun.side, null, live.gun.revolver.grip, 0, TEMP);
      live.gun.revolver.dispose();
    }
    if (live.hand) this.actors?.smokeCigar(live.hand.seat, live.hand.side, null, 0);
  }

  update(delta: number): void {
    for (const live of this.live) {
      // Сигару в руке переставляет персонаж; анимации предмета — от её собственной позы.
      if (live.hand) {
        live.hand.body.position.copy(live.hand.clipPos);
        live.hand.body.quaternion.copy(live.hand.clipQuat);
      }
      live.mixer.update(delta);
      if (live.hand) {
        live.hand.clipPos.copy(live.hand.body.position);
        live.hand.clipQuat.copy(live.hand.body.quaternion);
      }
      live.age += delta;
      while (live.queue?.length && live.age >= live.queue[0].at) live.queue.shift()!.run();
      live.left -= delta;
      if (live.bars && live.barsFrom !== undefined) {
        // Слитки сверху опускаются в открытый конверт и пропадают в кармане.
        live.bars.forEach((bar, i) => {
          const k = (live.age - live.barsFrom! - i * BAR_STAGGER) / BAR_DROP;
          bar.visible = k > 0 && k < 1;
          if (!bar.visible) return;
          const t = k * k;
          bar.position.set(live.stash ? 0 : (i - 1) * 0.025, (live.stash ? 0.2 : 0.14) - 0.12 * t, 0.01);
          bar.rotation.set(0, live.stash ? 0 : (i - 1) * 0.3, 0);
          bar.scale.setScalar((live.stash ? CARD_IN_ENVELOPE : BAR_IN_ENVELOPE) * (k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25));
        });
      }
      if (live.closeAt !== undefined && live.age >= live.closeAt) {
        live.closeAt = undefined;
        if (live.closeClip) {
          live.mixer.stopAllAction();
          const action = live.mixer.clipAction(live.closeClip);
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
          action.play();
        }
      }
      if (live.from && live.to && live.travel) {
        // Конь перебирается к владельцу 7♠ за время своих прыжков.
        const k = Math.min(1, live.age / live.travel);
        live.root.position.lerpVectors(live.from, live.to, k * k * (3 - 2 * k));
      }
      const appear = live.placed ? 1 : Math.min(1, live.age / FADE);
      if (live.smoke) {
        // Сигару убирают — гаснет: новых кубиков нет, летящие дотаивают.
        if (live.left <= 0) live.smoke.setLit(false);
        live.smoke.update(delta);
      }
      if (live.ember) live.ember.material.emissiveIntensity = emberGlow(live.age - live.ember.litAt, live.age - live.ember.puffAt);
      if (live.hand) this.holdCigar(live, live.hand);
      if (live.gun) {
        const { revolver, seat, side, target } = live.gun;
        revolver.pose(live.age);
        const at = target === 0 ? seatPoint(0, 0, 2.6, FELT_RADIUS * 1.1) : this.actors?.chest(target);
        if (side && at) this.actors!.holdGun(seat, side, live.age < GUN.end ? revolver.model : null, revolver.grip, live.age, at);
        else if (!side) revolver.model.position.x = -0.08 * recoil(live.age);
      }
      if (live.left <= 0) live.leaving += delta;
      const vanish = 1 - Math.min(1, live.leaving / FADE);
      live.root.scale.setScalar(METRE * ITEM_SCALE * Math.max(0.0001, appear * vanish));
    }
    this.live = this.live.filter((live) => {
      if (live.leaving < FADE) return true;
      this.release(live);
      return false;
    });
    this.nextShows();
    this.mouthSmoke.update(delta);
    this.crumbs.update(delta);
    this.blood.update(delta);
  }

  /**
   * Сигара в руке персонажа: сообщить ему, сколько секунд идёт затяжка (берёт, зажимает пальцами и ставит
   * её он сам — после своих рук); выдох — дым изо рта.
   */
  private holdCigar(live: Live, hand: NonNullable<Live['hand']>): void {
    const actors = this.actors;
    if (!actors) return;
    const p = live.age - hand.takeAt;
    actors.smokeCigar(hand.seat, hand.side, p >= 0 && live.left > 0 ? hand.body : null, p);
    if (p < CIGAR_SMOKE.exhale || !actors.mouth(hand.seat, MOUTH, FACE)) return;
    if (!hand.exhaled) {
      hand.exhaled = true;
      playItemSound('exhale');
      this.mouthSmoke.exhale(this.toGroup(MOUTH, FACE), FACE);
    } else this.mouthSmoke.follow(this.toGroup(MOUTH, FACE), FACE);
  }

  /** Точка `point` и направление `dir` из мира — в систему группы предметов (на месте). */
  private toGroup(point: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 {
    TEMP.copy(point).add(dir);
    this.group.worldToLocal(point);
    this.group.worldToLocal(TEMP);
    dir.subVectors(TEMP, point).normalize();
    return point;
  }
}
