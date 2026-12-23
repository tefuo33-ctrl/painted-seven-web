// Экран «Предметы и комбинации» (главное меню): как получить предмет, какие комбинации есть и что
// делает каждый предмет. Всё — по коду (src/engine/items.ts, src/engine/recipes.ts) и
// docs/gameplay/ITEM_CATALOG.md; частоты — из docs/gameplay/item-sim (100 000 партий с ботами).
// Если правила предметов поменяются — поменять и здесь.

import { ACTIVE_RECIPES, ITEM_IDS, ITEM_INVENTORY_CAPACITY, type ItemId, type RecipeId, type Suit } from '../engine';
import { type TextKey, getLanguage, rankLetter, t } from '../i18n';
import { RECIPE_COLOR } from '../shared/recipeColors';
import { itemIcon } from '../three/itemIcons';
import { suitIconSvg } from './suitIcons';

/** Пример карт рецепта: ранги и масть каждой карты — у троек пример из ДВУХ мастей (так тоже собирается). */
const EXAMPLE: Record<RecipeId, { ranks: number[]; suits: Suit[] }> = {
  RECIPE_COURT: { ranks: [11, 12, 13], suits: ['hearts', 'hearts', 'clubs'] },
  RECIPE_CROWN: { ranks: [12, 13, 14], suits: ['spades', 'hearts', 'hearts'] },
  RECIPE_LOW_STAIR: { ranks: [6, 7, 8], suits: ['diamonds', 'spades', 'diamonds'] },
  RECIPE_MID_STAIR: { ranks: [7, 8, 9], suits: ['clubs', 'clubs', 'hearts'] },
  RECIPE_HIGH_STAIR: { ranks: [8, 9, 10], suits: ['hearts', 'diamonds', 'hearts'] },
  RECIPE_FOUR_KIND: { ranks: [10, 10, 10, 10], suits: ['spades', 'clubs', 'diamonds', 'hearts'] },
};

/**
 * Как часто рецепт бывает в руке из 9 карт — «примерно одна рука из N». Тройки до двух мастей: 26,1–26,2%
 * (10 000 партий через движок, RECIPES_V2 в tools/item-sim), каре: 1,91% (by_hand_size.csv).
 */
const ONE_IN: Record<RecipeId, number> = {
  RECIPE_COURT: 4,
  RECIPE_CROWN: 4,
  RECIPE_LOW_STAIR: 4,
  RECIPE_MID_STAIR: 4,
  RECIPE_HIGH_STAIR: 4,
  RECIPE_FOUR_KIND: 52,
};

interface ItemFacts {
  when: string;
  target: string;
  lasts: string;
  sees: string;
}

interface GuideText {
  how: string;
  howList: string[];
  recipes: string;
  recipesLead: string;
  oneIn: (n: number) => string;
  example: string;
  items: string;
  itemsLead: string;
  when: string;
  target: string;
  lasts: string;
  sees: string;
  facts: Record<ItemId, ItemFacts>;
}

const RU: GuideText = {
  how: 'Как получить предмет',
  howList: [
    'После раздачи игра ищет в ваших картах комбинации. Нашлись — слева над рукой появляется кнопка. Нажмите её: откроется список, а карты комбинаций засветятся. Нажмите ещё раз — погаснут. Это видите только вы.',
    'Чтобы получить предмет, выполните заказ: возьмите ровно столько взяток, сколько заказали. Заказ «0» без единой взятки тоже считается.',
    'В конце раунда вы получаете случайные предметы из девяти: за одну или две комбинации — один предмет, за три и больше — два. Пистолет — суперредкий: выпадает в 5 случаях из 100.',
    'Важны карты, которые вам раздали. Разыгрывать саму комбинацию не нужно.',
    'В «Минусах» и «Плюсах» заказа нет: там каждый игрок получает по 2 предмета в начале раунда.',
    `У вас может лежать ${ITEM_INVENTORY_CAPACITY} предмета. Они стоят на столе справа от вас, и их видят все. Если места нет, можно отдать свой предмет за новый или отказаться. Не решили до следующего раунда — награда сгорает.`,
    'Предметы хранятся до конца партии. Применять их можно подряд, даже два одинаковых в одном раунде.',
    'Под шёлковой повязкой кнопка появится только после вашего заказа. В «Тёмной» заказывают до раздачи — кнопка появится после раздачи.',
    'Соперники видят, что вы получили предмет и какой, но не видят ваших комбинаций и карт.',
    'Предметы включаются в «Правилах партии»: с ботами по умолчанию включены, в сети — выключены. Выключено — обычная игра без предметов.',
  ],
  recipes: 'Комбинации',
  recipesLead: 'Тройки собираются из карт одной или двух мастей (например, дама пик, король и туз червей); трёх и четырёх мастей — нет. Хоть одна комбинация бывает примерно в трёх руках из четырёх по 9 карт; в руках поменьше — реже. В среднем с ботами выходит около четырёх предметов на игрока за партию.',
  oneIn: (n) => `Примерно одна рука из ${n} (9 карт)`,
  example: 'Пример',
  items: 'Предметы',
  itemsLead: 'Все видят, кто, какой предмет и на кого применил. Скрытое — только то, что сказано ниже.',
  when: 'Когда',
  target: 'На кого',
  lasts: 'Сколько действует',
  sees: 'Кто видит',
  facts: {
    ITEM_BLINDFOLD: {
      when: 'В любой момент партии.',
      target: 'Противник (на одного — одна повязка за раз).',
      lasts: 'В следующем раунде — пока он не закажет. В «Минусах» и «Плюсах» — весь раунд. Через «Тёмную» переносится.',
      sees: 'Все видят значок повязки. Противник заказывает, не видя своих карт. В «Минусах» и «Плюсах» его карты перемешаны и закрыты: в свой ход светятся те, которыми можно пойти, и он выбирает наугад.',
    },
    ITEM_ENVELOPE: {
      when: 'В любой момент партии. После первой карты — спрячет заказ следующего раунда. В «Минусах» и «Плюсах» — после раздачи.',
      target: 'На себя.',
      lasts: 'До конца раунда: конверт открывается с последней картой. В «Минусах» вы убираете в него любую свою карту и последнюю взятку пропускаете. В «Плюсах» вместо убранной карты получаете козырную пятёрку (она младше шестёрки).',
      sees: 'Все видят конверт, но не ваш заказ и не убранную карту.',
    },
    ITEM_WHISKEY: {
      when: 'В любой момент партии. Заказов ещё нет — сработает, как только все закажут.',
      target: 'Противник, чей заказ отличается от вашего не больше чем на 3. В «Минусах» и «Плюсах» — у кого на одну взятку больше или меньше.',
      lasts: 'Сразу и до конца раунда: заказы меняются местами, взятки остаются у каждого свои. В «Минусах» и «Плюсах» меняются взятки.',
      sees: 'Все видят новые заказы или взятки.',
    },
    ITEM_CIGAR: {
      when: 'В любой момент партии. Заказов ещё нет — сработает, как только все закажут.',
      target: 'На себя: заказ +1 или −1 (от 0 до числа карт). В «Минусах» и «Плюсах» — взятка +1 или −1.',
      lasts: 'Сразу и до конца раунда.',
      sees: 'Все видят новый заказ или взятки.',
    },
    ITEM_MONOCLE: {
      when: 'В любой момент партии. Карты ещё не розданы — сработает после раздачи.',
      target: 'Противник с картами на руке.',
      lasts: 'Сразу: одна случайная карта его руки.',
      sees: 'Карту видите только вы.',
    },
    ITEM_CHESS_KNIGHT: {
      when: 'В любой момент партии. Карты ещё не розданы — сработает после раздачи.',
      target: 'Ни на кого.',
      lasts: 'Сразу: у кого семёрка пик (или «ни у кого»).',
      sees: 'Ответ видите только вы.',
    },
    ITEM_PINK_GLASSES: {
      when: 'В любой момент партии. Карт или козыря ещё нет — сработает, как только появятся.',
      target: 'Ни на кого.',
      lasts: 'Сразу: сколько козырей у каждого противника (7♠ не считается). У кого больше всех — выделено, при равенстве — все.',
      sees: 'Числа видите только вы.',
    },
    ITEM_CARD_PRESS: {
      when: 'В любой момент партии.',
      target: 'Противник.',
      lasts: 'Весь следующий раунд: он не может сыграть 7♠ как «самую сильную» (как «самую слабую» — может).',
      sees: 'Все видят значок 7♠ с запретом на его табличке.',
    },
    ITEM_PISTOL: {
      when: 'В любой момент партии. Первая карта раунда уже сыграна — выстрелит в начале следующего раунда.',
      target: 'Противник.',
      lasts: 'Один раунд: карты ему сдают, но он не заказывает и не ходит, только смотрит. Очков за этот раунд — 0.',
      sees: 'Все видят, что он убит.',
    },
  },
};

const EN: GuideText = {
  how: 'How to get an item',
  howList: [
    'After the deal the game looks for combinations in your cards. If there are any, a button appears on the left above your hand. Press it: the list opens and the cards light up. Press again to turn them off. Only you see this.',
    'To get an item, make your bid: take exactly as many tricks as you bid. A bid of 0 with no tricks counts too.',
    'At the end of the round you get random items out of nine: one item for one or two combinations, two items for three or more. The pistol is super rare: 5 chances in 100.',
    'Only the cards you were dealt matter. You don’t have to play the combination.',
    'In “Minus” and “Plus” there is no bid: every player gets 2 items when the round starts.',
    `You can hold ${ITEM_INVENTORY_CAPACITY} items. They stand on the table to your right, and everyone can see them. If you are full, give one of yours for the new one or refuse. Undecided by the next round — the reward is lost.`,
    'Items stay until the end of the game. You can use them back to back, even two of the same in one round.',
    'Under the silk blindfold the button appears only after your bid. In “Dark” you bid before the deal — the button appears after the deal.',
    'Opponents see that you got an item and which one, but not your combinations or cards.',
    'Items are switched in “Game rules”: on by default with bots, off online. Off — the usual game without items.',
  ],
  recipes: 'Combinations',
  recipesLead: 'The three-card combinations may use one or two suits (for example queen of spades, king and ace of hearts); three or four suits don’t count. At least one combination comes in about three of four 9-card hands; smaller hands get them less often. With bots it is about four items per player per game.',
  oneIn: (n) => `About one hand in ${n} (9 cards)`,
  example: 'Example',
  items: 'Items',
  itemsLead: 'Everyone sees who used which item and on whom. Only what is said below is hidden.',
  when: 'When',
  target: 'On whom',
  lasts: 'How long',
  sees: 'Who sees',
  facts: {
    ITEM_BLINDFOLD: {
      when: 'Any time during the game.',
      target: 'An opponent (one blindfold at a time).',
      lasts: 'In the next round — until they bid. In “Minus” and “Plus” — the whole round. Carries over past “Dark”.',
      sees: 'Everyone sees the blindfold badge. The opponent bids without seeing their cards. In “Minus” and “Plus” their cards are shuffled face down: on their turn the playable ones glow and they pick one at random.',
    },
    ITEM_ENVELOPE: {
      when: 'Any time during the game. After the first card — it hides your next round’s bid. In “Minus” and “Plus” — after the deal.',
      target: 'Yourself.',
      lasts: 'Until the round ends: the envelope opens with the last card. In “Minus” you put any of your cards into it and skip the last trick. In “Plus” you get the five of trumps for that card (it is lower than the six).',
      sees: 'Everyone sees the envelope, but not your bid or the card inside.',
    },
    ITEM_WHISKEY: {
      when: 'Any time during the game. No bids yet — it works as soon as everyone has bid.',
      target: 'An opponent whose bid differs from yours by 3 at most. In “Minus” and “Plus” — one who is one trick apart from you.',
      lasts: 'At once, for the round: the bids swap; tricks already taken stay with each player. In “Minus” and “Plus” the tricks swap.',
      sees: 'Everyone sees the new bids or tricks.',
    },
    ITEM_CIGAR: {
      when: 'Any time during the game. No bids yet — it works as soon as everyone has bid.',
      target: 'Yourself: bid +1 or −1 (from 0 to the number of cards). In “Minus” and “Plus” — one trick more or less.',
      lasts: 'At once, for the round.',
      sees: 'Everyone sees the new bid or tricks.',
    },
    ITEM_MONOCLE: {
      when: 'Any time during the game. Cards not dealt yet — it works after the deal.',
      target: 'An opponent with cards in hand.',
      lasts: 'At once: one random card of their hand.',
      sees: 'Only you see the card.',
    },
    ITEM_CHESS_KNIGHT: {
      when: 'Any time during the game. Cards not dealt yet — it works after the deal.',
      target: 'Nobody.',
      lasts: 'At once: who holds the seven of spades (or “nobody”).',
      sees: 'Only you see the answer.',
    },
    ITEM_PINK_GLASSES: {
      when: 'Any time during the game. No cards or no trump yet — it works as soon as there are.',
      target: 'Nobody.',
      lasts: 'At once: how many trumps each opponent has (7♠ doesn’t count). The most is marked, ties all marked.',
      sees: 'Only you see the numbers.',
    },
    ITEM_CARD_PRESS: {
      when: 'Any time during the game.',
      target: 'An opponent.',
      lasts: 'The whole next round: they can’t play 7♠ as the strongest (as the weakest they can).',
      sees: 'Everyone sees the crossed 7♠ badge on their plate.',
    },
    ITEM_PISTOL: {
      when: 'Any time during the game. If the first card of the round is already played, it fires when the next round starts.',
      target: 'An opponent.',
      lasts: 'One round: they get cards but don’t bid or play, only watch. They score 0 for the round.',
      sees: 'Everyone sees that they are dead.',
    },
  },
};

const DE: GuideText = {
  how: 'So bekommst du einen Gegenstand',
  howList: [
    'Nach dem Geben sucht das Spiel Kombinationen in deinen Karten. Gibt es welche, erscheint links über deiner Hand eine Taste. Drücke sie: Die Liste öffnet sich und die Karten leuchten. Noch einmal drücken — sie gehen aus. Das siehst nur du.',
    'Erfülle deine Ansage, um einen Gegenstand zu bekommen: genau so viele Stiche wie angesagt. Ansage 0 ohne Stich zählt auch.',
    'Am Rundenende bekommst du zufällige von neun Gegenständen: einen für ein oder zwei Kombinationen, zwei für drei oder mehr. Die Pistole ist superselten: 5 von 100.',
    'Es zählen die ausgeteilten Karten. Die Kombination musst du nicht ausspielen.',
    'In „Minus“ und „Plus“ gibt es keine Ansage: Dort bekommt jeder zu Rundenbeginn 2 Gegenstände.',
    `Du kannst ${ITEM_INVENTORY_CAPACITY} Gegenstände haben. Sie stehen rechts von dir auf dem Tisch, und alle sehen sie. Ist kein Platz, gib einen eigenen für den neuen ab oder lehne ab. Bis zur nächsten Runde nicht entschieden — die Belohnung verfällt.`,
    'Gegenstände bleiben bis zum Partieende. Du kannst sie direkt nacheinander einsetzen, auch zwei gleiche in einer Runde.',
    'Unter der Seidenbinde erscheint die Taste erst nach deiner Ansage. In „Dunkel“ sagt man vor dem Geben an — die Taste erscheint nach dem Geben.',
    'Gegner sehen, dass und welchen Gegenstand du bekommen hast, aber nicht deine Kombinationen und Karten.',
    'Gegenstände schaltest du in „Partieregeln“: mit Bots standardmäßig an, online aus. Aus — normales Spiel ohne Gegenstände.',
  ],
  recipes: 'Kombinationen',
  recipesLead: 'Die Dreier-Kombinationen dürfen aus einer oder zwei Farben sein (z. B. Pik-Dame, Herz-König und Herz-Ass); drei oder vier Farben zählen nicht. Mindestens eine Kombination gibt es etwa in drei von vier Händen mit 9 Karten; in kleineren seltener. Mit Bots ergibt das etwa vier Gegenstände pro Spieler und Partie.',
  oneIn: (n) => `Etwa eine von ${n} Händen (9 Karten)`,
  example: 'Beispiel',
  items: 'Gegenstände',
  itemsLead: 'Alle sehen, wer welchen Gegenstand auf wen einsetzt. Verborgen ist nur, was unten steht.',
  when: 'Wann',
  target: 'Auf wen',
  lasts: 'Wie lange',
  sees: 'Wer sieht es',
  facts: {
    ITEM_BLINDFOLD: {
      when: 'Jederzeit in der Partie.',
      target: 'Ein Gegner (je Gegner eine Binde zugleich).',
      lasts: 'In der nächsten Runde — bis er ansagt. In „Minus“ und „Plus“ die ganze Runde. Über „Dunkel“ wird sie verschoben.',
      sees: 'Alle sehen das Binden-Symbol. Der Gegner sagt an, ohne seine Karten zu sehen. In „Minus“ und „Plus“ liegen seine Karten gemischt und verdeckt: Ist er dran, leuchten die spielbaren und er wählt blind.',
    },
    ITEM_ENVELOPE: {
      when: 'Jederzeit in der Partie. Nach der ersten Karte – verbirgt die Ansage der nächsten Runde. In „Minus“ und „Plus“ nach dem Geben.',
      target: 'Auf dich selbst.',
      lasts: 'Bis zum Ende der Runde: der Umschlag öffnet sich mit der letzten Karte. In „Minus“ legst du eine beliebige Karte hinein und lässt den letzten Stich aus. In „Plus“ bekommst du dafür die Trumpf-Fünf (niedriger als die Sechs).',
      sees: 'Alle sehen den Umschlag, aber nicht deine Ansage oder die Karte darin.',
    },
    ITEM_WHISKEY: {
      when: 'Jederzeit in der Partie. Noch keine Ansagen – wirkt, sobald alle angesagt haben.',
      target: 'Ein Gegner, dessen Ansage höchstens um 3 abweicht. In „Minus“ und „Plus“ einer mit genau einem Stich Unterschied.',
      lasts: 'Sofort, für die Runde: die Ansagen werden getauscht, genommene Stiche bleiben. In „Minus“ und „Plus“ werden die Stiche getauscht.',
      sees: 'Alle sehen die neuen Ansagen oder Stiche.',
    },
    ITEM_CIGAR: {
      when: 'Jederzeit in der Partie. Noch keine Ansagen – wirkt, sobald alle angesagt haben.',
      target: 'Auf dich selbst: Ansage +1 oder −1 (von 0 bis zur Kartenzahl). In „Minus“ und „Plus“: ein Stich mehr oder weniger.',
      lasts: 'Sofort, für die Runde.',
      sees: 'Alle sehen die neue Ansage oder Stiche.',
    },
    ITEM_MONOCLE: {
      when: 'Jederzeit in der Partie. Noch nicht gegeben – wirkt nach dem Geben.',
      target: 'Ein Gegner mit Karten.',
      lasts: 'Sofort: eine zufällige Karte seiner Hand.',
      sees: 'Die Karte siehst nur du.',
    },
    ITEM_CHESS_KNIGHT: {
      when: 'Jederzeit in der Partie. Noch nicht gegeben – wirkt nach dem Geben.',
      target: 'Niemand.',
      lasts: 'Sofort: wer die Pik-Sieben hat (oder „niemand“).',
      sees: 'Die Antwort siehst nur du.',
    },
    ITEM_PINK_GLASSES: {
      when: 'Jederzeit in der Partie. Noch keine Karten oder kein Trumpf – wirkt, sobald es sie gibt.',
      target: 'Niemand.',
      lasts: 'Sofort: wie viele Trümpfe jeder Gegner hat (7♠ zählt nicht). Die meisten markiert, bei Gleichstand alle.',
      sees: 'Die Zahlen siehst nur du.',
    },
    ITEM_CARD_PRESS: {
      when: 'Jederzeit in der Partie.',
      target: 'Ein Gegner.',
      lasts: 'Die ganze nächste Runde: er kann 7♠ nicht als stärkste spielen (als schwächste schon).',
      sees: 'Alle sehen das durchgestrichene 7♠ auf seinem Namensschild.',
    },
    ITEM_PISTOL: {
      when: 'Jederzeit in der Partie. Ist die erste Karte der Runde schon gespielt, schießt sie zu Beginn der nächsten Runde.',
      target: 'Ein Gegner.',
      lasts: 'Eine Runde: Er bekommt Karten, sagt aber nicht an und spielt nicht, er sieht nur zu. Er bekommt 0 Punkte.',
      sees: 'Alle sehen, dass er tot ist.',
    },
  },
};

const TEXT: Record<string, GuideText> = { ru: RU, en: EN, de: DE };

function suitIcon(suit: Suit): string {
  const red = suit === 'diamonds' || suit === 'hearts';
  return `<span class="suit ${red ? 'red' : 'black'} suit-${suit}" role="img">${suitIconSvg(suit)}</span>`;
}

/** Пример карт: ранг + пиксельный значок масти. */
function exampleHtml(recipe: RecipeId): string {
  const { ranks, suits } = EXAMPLE[recipe];
  return ranks.map((rank, i) => `<span class="guide-card">${rankLetter(rank)}${suitIcon(suits[i])}</span>`).join('');
}

/** Содержимое экрана «Предметы и комбинации». `onIcon` — перерисовать, когда дорисуется значок предмета. */
export function itemsGuideHtml(onIcon: () => void): string {
  const text = TEXT[getLanguage()] ?? RU;
  const how = text.howList.map((line) => `<li>${line}</li>`).join('');
  const recipes = ACTIVE_RECIPES.map((id) => `<li class="guide-recipe" style="--combo:${RECIPE_COLOR[id]}">
      <span class="guide-recipe-head"><span class="guide-swatch"></span><b>${t(`recipe.${id}` as TextKey)}</b></span>
      <span class="guide-cards">${exampleHtml(id)}</span>
      <span class="guide-rule">${t(`recipe.${id}.rule` as TextKey)}</span>
      <span class="guide-often">${text.oneIn(ONE_IN[id])}</span>
    </li>`).join('');
  const items = ITEM_IDS.map((id) => {
    const facts = text.facts[id];
    const icon = itemIcon(id, onIcon);
    const picture = icon ? `<img class="guide-item-icon" src="${icon}" alt="">` : '<span class="guide-item-icon">✦</span>';
    return `<li class="guide-item">
      <span class="guide-item-head">${picture}<span><b>${t(`item.${id}` as TextKey)}</b><span class="guide-about">${t(`item.${id}.about` as TextKey)}</span></span></span>
      <dl>
        <dt>${text.when}</dt><dd>${facts.when}</dd>
        <dt>${text.target}</dt><dd>${facts.target}</dd>
        <dt>${text.lasts}</dt><dd>${facts.lasts}</dd>
        <dt>${text.sees}</dt><dd>${facts.sees}</dd>
      </dl>
    </li>`;
  }).join('');
  return `<div class="guide">
    <h3>${text.how}</h3>
    <ul class="guide-how">${how}</ul>
    <h3>${text.recipes}</h3>
    <p class="guide-lead">${text.recipesLead}</p>
    <ul class="guide-recipes">${recipes}</ul>
    <h3>${text.items}</h3>
    <p class="guide-lead">${text.itemsLead}</p>
    <ul class="guide-items">${items}</ul>
  </div>`;
}
