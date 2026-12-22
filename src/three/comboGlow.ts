// Свечение карт комбинации (рецепта предмета): видно, только пока игрок открыл панель «Комбинации».
// Намеренно не похоже на покер (у того — ровная переливающаяся кайма): здесь край карты из крупных
// пикселей, и по вееру слева направо бежит волна — на гребне пиксели вырастают наружу и светлеют.

import * as THREE from 'three';

/** Сколько пикселей свечения в ширине карты (карта 1 × 1,5 — сетка ложится ровно и по высоте). */
const PIXELS = 24;
/** Самый высокий гребень, в пикселях. */
const REACH = 3;
/** Больше цветов на одной карте не различить: остальные рецепты не показываем. */
export const MAX_GLOW_COLORS = 3;

const vertexShader = /* glsl */ `
  varying vec2 vPoint;
  void main() {
    vPoint = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec2 uHalf;      // половина карты
  uniform float uPixel;    // сторона пикселя
  uniform float uTime;
  uniform float uOffset;   // место карты в веере: волна идёт через всю руку
  uniform float uLevel;    // 0…1 — появляется и гаснет
  uniform float uGold;     // 0…1 — короткий золотой контур: комбинация нашлась
  uniform vec3 uColors[${MAX_GLOW_COLORS}];
  uniform int uCount;
  varying vec2 vPoint;

  void main() {
    // Весь рисунок считается по середине пикселя — отсюда крупные квадратики.
    vec2 cell = floor((vPoint + uHalf) / uPixel);
    vec2 point = (cell + 0.5) * uPixel - uHalf;
    vec2 outside = abs(point) - uHalf;
    // Ряд от края карты наружу: 1, 2, 3. Само лицо карты не трогаем.
    float row = floor(max(outside.x, outside.y) / uPixel) + 1.0;
    if (row < 1.0) discard;

    // Нашлась комбинация: тонкий золотой контур, по нему пробегает свет, снаружи — слабый ореол.
    float glint = exp(-pow((point.x + uOffset) * 0.55 + point.y * 0.25 - (1.0 - uGold) * 6.0 + 1.0, 2.0) * 2.5);
    vec4 gold = vec4(mix(vec3(0.95, 0.68, 0.22), vec3(1.0, 0.93, 0.7), glint), min(1.0, uGold * 3.0) * (row < 1.5 ? 0.9 : row < 2.5 ? 0.28 : 0.1));

    float phase = (point.x + uOffset) * 2.6 + point.y * 1.5 - uTime * 3.2;
    float wave = 0.5 + 0.5 * sin(phase);
    float height = floor((1.0 + wave * ${(REACH - 1).toFixed(1)}) * uLevel + 0.5);
    bool wavy = row <= height;
    // Самый кончик гребня — через один пиксель: край рассыпается, а не обрезан.
    if (row > 2.5 && mod(cell.x + cell.y, 2.0) > 0.5) wavy = false;
    if (!wavy) {
      if (uGold <= 0.0) discard;
      gl_FragColor = gold;
      #include <colorspace_fragment>
      return;
    }

    // Карта в двух-трёх комбинациях: каждая следующая волна — цвета следующей комбинации.
    int index = int(mod(floor((phase + 1.5708) / 6.28319), float(uCount)));
    vec3 color = uColors[0];
    if (index == 1) color = uColors[1];
    if (index == 2) color = uColors[2];
    // Три ступени яркости, без плавных переходов.
    float shine = floor(wave * 2.99) / 2.0;
    color = mix(color * 0.72, mix(color, vec3(1.0), 0.45), shine);

    float alpha = 1.0 - 0.18 * (row - 1.0);
    gl_FragColor = vec4(color, alpha * min(1.0, uLevel * 2.0));
    #include <colorspace_fragment>
  }
`;

let geometry: THREE.PlaneGeometry | null = null;

/** Свечение одной карты; кладётся ребёнком на её меш, чуть над лицом. */
export class ComboGlow {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private uniforms;

  constructor(width: number, height: number) {
    const pixel = width / PIXELS;
    geometry ??= new THREE.PlaneGeometry(width + pixel * REACH * 2, height + pixel * REACH * 2);
    this.uniforms = {
      uHalf: { value: new THREE.Vector2(width / 2, height / 2) },
      uPixel: { value: pixel },
      uTime: { value: 0 },
      uOffset: { value: 0 },
      uLevel: { value: 0 },
      uGold: { value: 0 },
      uColors: { value: Array.from({ length: MAX_GLOW_COLORS }, () => new THREE.Color()) },
      uCount: { value: 1 },
    };
    const material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.raycast = () => undefined; // нажимают на карту, а не на свечение соседней
  }

  /** `offset` — место карты в руке; `level` 0…1 — насколько свечение проявилось, `gold` 1…0 — золотой контур. */
  update(colors: readonly string[] | null, offset: number, time: number, level: number, gold = 0): void {
    const u = this.uniforms;
    if (colors) {
      u.uCount.value = Math.min(colors.length, MAX_GLOW_COLORS);
      for (let i = 0; i < u.uCount.value; i++) u.uColors.value[i].set(colors[i]);
    }
    if (colors || gold > 0) u.uOffset.value = offset;
    u.uGold.value = gold;
    u.uTime.value = time;
    u.uLevel.value = level;
    this.mesh.visible = level > 0 || gold > 0;
  }
}
