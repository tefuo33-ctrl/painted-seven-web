// Персонажи за столом и персонаж в «Гардеробе».

import * as THREE from 'three';
import { Character, type Emotion, type Mood, type Skin } from './character';
import { type Stage } from './stage';
import { FLOOR_Y, SEATS } from './table';

/** Где персонаж сидит относительно центра кресла (ближе к спинке). */
const SIT_OFFSET = 0.15;

export class Players {
  private stage: Stage;
  private characters = new Map<number, Character>();
  private anchor = new THREE.Vector3();

  constructor(stage: Stage) {
    this.stage = stage;
    stage.onFrame((time, delta) => {
      for (const [seat, character] of this.characters) {
        // Своего персонажа видно, только когда камера смотрит со стороны.
        if (seat === 0) character.group.visible = this.stage.awayFromSeat();
        character.update(time, delta);
      }
    });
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

  /** Все поворачивают голову к тому, кто ходит (сам ходящий смотрит на стол). */
  lookAtSeat(active: number | null): void {
    const center = new THREE.Vector3(0, 1, 0);
    for (const [seat, character] of this.characters) {
      // Ждёт своего хода — чтобы задуматься, если решает долго.
      character.setWaiting(active === seat);
      if (active === null || active === seat) {
        character.lookAt(center);
      } else {
        const spot = SEATS[active];
        character.lookAt(new THREE.Vector3(spot.x, 2.5, spot.z));
      }
    }
  }

  /** Показать эмоцию (и позу тела) персонажу на месте `seat` на `seconds` секунд. */
  emote(seat: number, emotion: Emotion, seconds: number, mood?: Mood): void {
    this.characters.get(seat)?.emote(emotion, seconds, mood);
  }

  throwCard(seat: number): void {
    this.characters.get(seat)?.throwCard();
  }

  nod(seat: number): void {
    this.characters.get(seat)?.nod();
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
