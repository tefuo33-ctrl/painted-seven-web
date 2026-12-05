// Персонажи за столом и персонаж в «Гардеробе».

import * as THREE from 'three';
import { type Activity, type CardPose, Character, type Emotion, type Mood, type Skin } from './character';
export type { ShuffleStyle } from './character';
import { type Stage } from './stage';
import { FLOOR_Y, SEATS } from './table';

/** Где персонаж сидит относительно центра кресла (ближе к спинке). */
const SIT_OFFSET = 0.15;

export class Players {
  private stage: Stage;
  private characters = new Map<number, Character>();
  private anchor = new THREE.Vector3();
  /** Чей сейчас ход (место) — на него смотрят остальные. */
  private active: number | null = null;
  /** Кто на кого сейчас косится: место → (на кого смотрит, до какого момента). */
  private glances = new Map<number, { at: number; until: number }>();
  private look = new THREE.Vector3();

  constructor(stage: Stage) {
    this.stage = stage;
    stage.onFrame((time, delta) => {
      for (const [seat, character] of this.characters) {
        // Своего персонажа видно, только когда камера смотрит со стороны.
        if (seat === 0) character.group.visible = this.stage.awayFromSeat();
        this.updateLook(seat, character, time, delta);
        character.update(time, delta);
      }
    });
  }

  /**
   * Куда смотрит персонаж: ходящий — на стол (а если задумался, то в свои карты — это решает он сам),
   * остальные — на ходящего, но время от времени поглядывают друг на друга.
   */
  private updateLook(seat: number, character: Character, time: number, delta: number): void {
    const active = this.active;
    if (active === null || active === seat) {
      character.lookAt(this.look.set(0, 1, 0));
      this.glances.delete(seat);
      return;
    }
    let glance = this.glances.get(seat);
    if (glance && time > glance.until) {
      this.glances.delete(seat);
      glance = undefined;
    }
    // Примерно раз в 5 секунд кто-нибудь переводит взгляд на другого игрока.
    if (!glance && Math.random() < delta * 0.2) {
      const others = [...this.characters.keys()].filter((other) => other !== seat);
      if (others.length > 0) {
        glance = { at: others[Math.floor(Math.random() * others.length)], until: time + 1.2 + Math.random() * 1.8 };
        this.glances.set(seat, glance);
      }
    }
    const target = SEATS[glance ? glance.at : active];
    character.lookAt(this.look.set(target.x, 2.5, target.z));
  }

  /** Рассадить игроков. `skins[seat]` — внешний вид; место 0 — я сам. */
  seat(skins: (Skin | null)[]): void {
    for (const character of this.characters.values()) {
      this.stage.scene.remove(character.group);
      disposeObject(character.group);
    }
    this.characters.clear();
    skins.forEach((skin, seat) => {
      if (!skin) return;
      const spot = SEATS[seat];
      const character = new Character(skin);
      const distance = Math.hypot(spot.x, spot.z);
      const scale = (distance + SIT_OFFSET) / distance;
      character.group.position.set(spot.x * scale, FLOOR_Y, spot.z * scale);
      character.group.rotation.y = spot.angle;
      character.group.visible = seat !== 0;
      this.characters.set(seat, character);
      this.stage.scene.add(character.group);
    });
  }

  /**
   * Заранее подготовить видеокарту к персонажам (и другим предметам `extra`): шейдеры и текстуры.
   * Иначе в первую секунду партии игра заметно подвисает.
   */
  async warmUp(skin: Skin, extra: THREE.Object3D[] = []): Promise<void> {
    const sample = new Character(skin);
    sample.group.position.set(0, -40, 0); // под полом, не видно
    await this.stage.warmUp([sample.group, ...extra]);
    disposeObject(sample.group);
  }

  clear(): void {
    this.seat([]);
  }

  /** Точка у кистей игрока — там он держит веер карт. */
  handPosition(seat: number): THREE.Vector3 | null {
    const character = this.characters.get(seat);
    if (!character) return null;
    return character.handAnchor.getWorldPosition(this.anchor).clone();
  }

  /** Карта веера в кулаке игрока на месте `seat` (хват из Blender); null — персонажа или хвата нет. */
  fanPose(seat: number, index: number, count: number): CardPose | null {
    return this.characters.get(seat)?.fanPose(index, count) ?? null;
  }

  /** Карта колоды на левой ладони раздающего на месте `seat`; null — персонажа или хвата нет. */
  deckPose(seat: number, index: number): CardPose | null {
    return this.characters.get(seat)?.deckPose(index) ?? null;
  }

  /** Все поворачивают голову к тому, кто ходит (сам ходящий смотрит на стол). */
  lookAtSeat(active: number | null): void {
    this.active = active;
    for (const [seat, character] of this.characters) {
      // Ждёт своего хода — чтобы задуматься, если решает долго.
      character.setWaiting(active === seat);
    }
  }

  /** Показать эмоцию (и позу тела) персонажу на месте `seat` на `seconds` секунд. */
  emote(seat: number, emotion: Emotion, seconds: number, mood?: Mood): void {
    this.characters.get(seat)?.emote(emotion, seconds, mood);
  }

  /** Бросок карты сверху вниз (рукой с веером). */
  throwCard(seat: number): void {
    this.characters.get(seat)?.throwCard();
  }

  /**
   * Ладонь игрока: при броске — бросающей руки (там летит карта), иначе — левой (в ней колода при раздаче).
   * null — персонажа нет.
   */
  palmPosition(seat: number, side?: 'L' | 'R'): THREE.Vector3 | null {
    const character = this.characters.get(seat);
    if (!character) return null;
    return character.palm(side ?? character.throwingSide ?? 'L', new THREE.Vector3());
  }

  /** Через сколько секунд анимации карта вылетит из руки игрока (null — не бросает или персонажа нет). */
  throwReleaseIn(seat: number): number | null {
    return this.characters.get(seat)?.throwReleaseIn ?? null;
  }

  /** У кого на руках нет карт (места): они убирают руки со стола. */
  setEmpty(seats: Set<number>): void {
    for (const [seat, character] of this.characters) character.setEmpty(seats.has(seat));
  }

  nod(seat: number): void {
    this.characters.get(seat)?.nod();
  }

  /** Руки персонажа на месте `seat` берутся за дело (тасовка, раздача) или отпускают его (null). */
  setActivity(seat: number, activity: Activity): void {
    this.characters.get(seat)?.setActivity(activity);
  }

  /** Кто проигрывает (место за столом, или null — никто): он сидит, держа карты обеими руками. */
  setLosing(seat: number | null): void {
    for (const [s, character] of this.characters) character.setLosing(s === seat);
  }

  /** Жест у персонажа (почесать затылок). */
  gesture(seat: number): void {
    this.characters.get(seat)?.gesture();
  }

  /** Все персонажи бросают дела (раздачу прервали). */
  clearActivity(): void {
    for (const character of this.characters.values()) character.setActivity(null);
  }
}

/** Освободить память видеокарты: геометрию, материалы и текстуры предмета. */
function disposeObject(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      for (const value of Object.values(material)) if ((value as THREE.Texture)?.isTexture) (value as THREE.Texture).dispose();
      material.dispose();
    }
  });
}
