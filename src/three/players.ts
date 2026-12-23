// Персонажи за столом и персонаж в «Гардеробе».

import * as THREE from 'three';
import { type CharacterEvent, type Feeling, personalityOf } from './behavior';
import { type Activity, type CardPose, Character, type HeadFit, type HeadFits, type Skin } from './character';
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
  private look = new THREE.Vector3();
  /** Какой игрок партии сидит на каждом месте (от него зависит характер персонажа). */
  private playerOfSeat: number[] = [];

  constructor(stage: Stage) {
    this.stage = stage;
    stage.onFrame((time, delta) => {
      for (const [seat, character] of this.characters) {
        // Своего персонажа видно, только когда камера смотрит со стороны.
        if (seat === 0) character.group.visible = this.stage.awayFromSeat();
        if (!character.group.visible) continue; // меня не видно — и двигать незачем
        this.updateLook(seat, character);
        character.update(time, delta);
      }
    });
  }

  /**
   * Куда смотрит персонаж — решает его поведение (character.gaze): на ходящего (сам ходящий — на стол),
   * на конкретного соперника (по его месту за столом), в свои карты или на стол.
   */
  private updateLook(seat: number, character: Character): void {
    const gaze = character.gaze;
    const active = this.active;
    if (gaze.kind === 'seat' && SEATS[gaze.seat] && gaze.seat !== seat) {
      const target = SEATS[gaze.seat];
      character.lookAt(this.look.set(target.x, 2.5, target.z));
      return;
    }
    if (gaze.kind !== 'active' || active === null || active === seat) {
      character.lookAt(this.look.set(0, 1, 0));
      return;
    }
    const target = SEATS[active];
    character.lookAt(this.look.set(target.x, 2.5, target.z));
  }

  /** Рассадить игроков. `skins[seat]` — внешний вид; место 0 — я сам. */
  seat(skins: (Skin | null)[]): void {
    for (const character of this.characters.values()) {
      this.stage.scene.remove(character.group);
      // Своё освобождение: геометрия и материал персонажа общие с кэшем собранных моделей.
      character.dispose();
    }
    this.characters.clear();
    skins.forEach((skin, seat) => {
      if (!skin) return;
      const spot = SEATS[seat];
      const character = new Character(skin, true, personalityOf(this.playerOfSeat[seat] ?? seat));
      const distance = Math.hypot(spot.x, spot.z);
      const scale = (distance + SIT_OFFSET) / distance;
      character.group.position.set(spot.x * scale, FLOOR_Y, spot.z * scale);
      character.group.rotation.y = spot.angle;
      character.group.visible = seat !== 0;
      this.characters.set(seat, character);
      this.stage.scene.add(character.group);
    });
    this.updateOthers();
  }

  /** Каждый смотрит только на тех, кто реально сидит за столом. */
  private updateOthers(): void {
    const seats = [...this.characters.keys()];
    for (const [seat, character] of this.characters) character.behavior.others = seats.filter((other) => other !== seat);
  }

  /**
   * Кто из игроков партии на каком месте (`players[seat]` — номер игрока). Характер закреплён за игроком,
   * а не за костюмом: на всех компьютерах у одного и того же игрока один и тот же характер.
   */
  setPlayers(players: number[]): void {
    this.playerOfSeat = players.slice();
    for (const [seat, character] of this.characters) character.setPersonality(personalityOf(players[seat] ?? seat));
    this.updateOthers();
  }

  /** Событие партии для персонажа на месте `seat`: как отреагировать, решает его характер. */
  event(seat: number, event: CharacterEvent): void {
    this.characters.get(seat)?.event(event);
  }

  /** Событие для всех персонажей за столом. */
  eventAll(event: CharacterEvent): void {
    for (const character of this.characters.values()) character.event(event);
  }

  /** Показать эмоцию персонажу на `seconds` секунд. */
  feel(seat: number, feeling: Feeling, seconds: number): void {
    this.characters.get(seat)?.feel(feeling, seconds);
  }

  /**
   * Заранее подготовить видеокарту к персонажам (и другим предметам `extra`): шейдеры и текстуры.
   * Иначе в первую секунду партии игра заметно подвисает.
   */
  async warmUp(skin: Skin, extra: THREE.Object3D[] = []): Promise<void> {
    const sample = new Character(skin);
    sample.group.position.set(0, -40, 0); // под полом, не видно
    await this.stage.warmUp([sample.group, ...extra]);
    sample.dispose();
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

  /** Бросаемая карта в кисти-кольце игрока (замах); null — персонажа или кольца нет. */
  throwCardPose(seat: number): CardPose | null {
    return this.characters.get(seat)?.throwCardPose() ?? null;
  }

  /** Через сколько секунд анимации карта вылетит из руки игрока (null — не бросает или персонажа нет). */
  throwReleaseIn(seat: number): number | null {
    return this.characters.get(seat)?.throwReleaseIn ?? null;
  }

  /** У кого на руках нет карт (места): они убирают руки со стола. */
  setEmpty(seats: Set<number>): void {
    for (const [seat, character] of this.characters) character.setEmpty(seats.has(seat));
  }

  /** Кто в этом раунде держит карты на столе, как в покере, и только приподнимает край (места). */
  setPoker(seats: Set<number>): void {
    for (const [seat, character] of this.characters) character.setPoker(seat !== 0 && seats.has(seat));
  }

  /** Рука персонажа, свободная от карт (null — на месте никого). */
  freeSide(seat: number): 'L' | 'R' | null {
    return this.characters.get(seat)?.freeSide ?? null;
  }

  /** Сигара в руке персонажа (Cigar_Body) и секунды затяжки — каждый кадр; null — сигары больше нет. */
  smokeCigar(seat: number, side: 'L' | 'R', object: THREE.Object3D | null, phase: number): void {
    this.characters.get(seat)?.smokeCigar(side, object, phase);
  }

  /** Рот персонажа и куда смотрит лицо (мир). false — персонажа нет или модель ещё грузится. */
  mouth(seat: number, mouth: THREE.Vector3, forward: THREE.Vector3): boolean {
    return this.characters.get(seat)?.mouth(mouth, forward) ?? false;
  }

  /** Посадка головного предмета у персонажа на месте `seat`; null — персонажа нет. */
  headFit(seat: number, fits: HeadFits): HeadFit | null {
    return this.characters.get(seat)?.headFit(fits) ?? null;
  }

  /** Надеть предмет на голову персонажа (розовые очки); null — снять. false — персонажа нет. */
  wearOnHead(seat: number, object: THREE.Object3D | null, fits: HeadFits | null): boolean {
    return this.characters.get(seat)?.wearOnHead(object, fits) ?? false;
  }

  /** Выпил виски: на `seconds` секунд навеселе. */
  drunk(seat: number, seconds: number): void {
    this.characters.get(seat)?.drunk(seconds);
  }

  /** Пистолет в руке персонажа (каждый кадр); null — убрал. */
  holdGun(seat: number, side: 'L' | 'R', object: THREE.Object3D | null, grip: THREE.Vector3, phase: number, at: THREE.Vector3): void {
    this.characters.get(seat)?.holdGun(side, object, grip, phase, at);
  }

  /** Грудь персонажа (мир); null — на месте никого. */
  chest(seat: number): THREE.Vector3 | null {
    return this.characters.get(seat)?.chest(new THREE.Vector3()) ?? null;
  }

  /** Убит до конца раунда (или снова за столом). */
  setDead(seat: number, on: boolean, quiet: boolean): void {
    this.characters.get(seat)?.setDead(on, quiet);
  }

  nod(seat: number): void {
    this.characters.get(seat)?.nod();
  }

  /** Руки персонажа на месте `seat` берутся за дело (тасовка, раздача) или отпускают его (null). */
  setActivity(seat: number, activity: Activity): void {
    this.characters.get(seat)?.setActivity(activity);
    // Начали раздавать — все следят, как ложатся карты (до cards_received).
    if (activity === 'deal') this.eventAll({ type: 'deal_started' });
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
    for (const character of this.characters.values()) {
      character.setActivity(null);
      character.behavior.stopWatching();
    }
  }
}
