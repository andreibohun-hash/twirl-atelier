// data.js — контент игры таблицами: ткани, отделка, декор, клиентки, места, пожелания, заказы.
// Единый источник идентификаторов: по ним называются файлы арта, материалы, иконки и правила ядра.
// Чистые данные без импортов: читается и игрой, и node (sim.mjs, test.mjs, tools/*).
// Числа баланса (цены, награды, теги) крутит тред «Правила»; id и состав списков меняет только оркестратор.

/** Семейства тканей: как ткань ведёт себя в физике. mass — кг/м², stretch/bend — податливость 0..1, drag — сопротивление воздуха, damp — затухание. */
export const FAMILIES = {
  satin:   { mass: 0.14, stretch: 0.10, bend: 0.25, drag: 0.35, damp: 0.10 },
  velvet:  { mass: 0.30, stretch: 0.06, bend: 0.55, drag: 0.22, damp: 0.20 },
  chiffon: { mass: 0.05, stretch: 0.16, bend: 0.06, drag: 0.85, damp: 0.06 },
  cotton:  { mass: 0.17, stretch: 0.05, bend: 0.45, drag: 0.40, damp: 0.16 },
  brocade: { mass: 0.34, stretch: 0.03, bend: 0.75, drag: 0.20, damp: 0.24 },
  sequin:  { mass: 0.32, stretch: 0.07, bend: 0.35, drag: 0.20, damp: 0.14 },
};

/** Ткани. color — основной цвет, color2 — второй (отлив, рисунок), map — файл рисунка assets/fabrics/<map>.webp (плитка), tile — сторона плитки в метрах.
 *  hue — слово для пожеланий по цвету; tags — свойства для пожеланий; price — монеты за открытие (0 — есть сразу). */
export const FABRICS = [
  { id: 'satin_rose',       family: 'satin',   color: '#d4567d', color2: '#ffc3cf', map: null,              tile: 1,    hue: 'pink',  tags: ['shine'],            price: 0,   name: { ru: 'Атлас «Роза»',        en: 'Rose satin' } },
  { id: 'cotton_meadow',    family: 'cotton',  color: '#f6ecd9', color2: '#7d9a62', map: 'cotton_meadow',   tile: 0.34, hue: 'light', tags: ['print', 'flowers', 'light'], price: 0, name: { ru: 'Хлопок «Луг»',  en: 'Meadow cotton' } },
  { id: 'chiffon_blush',    family: 'chiffon', color: '#f2b3bd', color2: '#fff1ee', map: null,              tile: 1,    hue: 'pink',  tags: ['airy', 'light'],    price: 0,   name: { ru: 'Шифон «Румянец»',     en: 'Blush chiffon' } },
  { id: 'satin_ivory',      family: 'satin',   color: '#efe2cf', color2: '#ffffff', map: null,              tile: 1,    hue: 'light', tags: ['shine', 'light'],   price: 0,   name: { ru: 'Атлас «Айвори»',      en: 'Ivory satin' } },
  { id: 'cotton_dots',      family: 'cotton',  color: '#c42f3a', color2: '#fff6ea', map: 'cotton_dots',     tile: 0.16, hue: 'red',   tags: ['print'],            price: 60,  name: { ru: 'Хлопок «Горошек»',    en: 'Polka cotton' } },
  { id: 'velvet_wine',      family: 'velvet',  color: '#6f0f2f', color2: '#c2476a', map: null,              tile: 1,    hue: 'red',   tags: ['dark'],             price: 90,  name: { ru: 'Бархат «Вино»',       en: 'Wine velvet' } },
  { id: 'satin_emerald',    family: 'satin',   color: '#0d7458', color2: '#7fe3b8', map: null,              tile: 1,    hue: 'green', tags: ['shine'],            price: 90,  name: { ru: 'Атлас «Изумруд»',     en: 'Emerald satin' } },
  { id: 'chiffon_sky',      family: 'chiffon', color: '#9fc6ee', color2: '#eef7ff', map: null,              tile: 1,    hue: 'blue',  tags: ['airy', 'light'],    price: 95,  name: { ru: 'Шифон «Небо»',        en: 'Sky chiffon' } },
  { id: 'cotton_citrus',    family: 'cotton',  color: '#dfeef2', color2: '#f0b429', map: 'cotton_citrus',   tile: 0.38, hue: 'gold',  tags: ['print', 'light'],   price: 75,  name: { ru: 'Хлопок «Цитрус»',     en: 'Citrus cotton' } },
  { id: 'satin_midnight',   family: 'satin',   color: '#1b2766', color2: '#7f93ff', map: null,              tile: 1,    hue: 'blue',  tags: ['shine', 'dark'],    price: 140, name: { ru: 'Атлас «Полночь»',     en: 'Midnight satin' } },
  { id: 'velvet_plum',      family: 'velvet',  color: '#3c1a56', color2: '#9a63c9', map: null,              tile: 1,    hue: 'plum',  tags: ['dark'],             price: 365, name: { ru: 'Бархат «Слива»',      en: 'Plum velvet' } },
  { id: 'brocade_gold',     family: 'brocade', color: '#e9d8ad', color2: '#b8862f', map: 'brocade_gold',    tile: 0.42, hue: 'gold',  tags: ['shine', 'print'],   price: 0,   name: { ru: 'Парча «Золото»',      en: 'Gold brocade' } },
  { id: 'sequin_champagne', family: 'sequin',  color: '#e7c594', color2: '#fff3d6', map: null,              tile: 1,    hue: 'gold',  tags: ['shine'],            price: 260, name: { ru: 'Пайетки «Шампань»',   en: 'Champagne sequins' } },
  { id: 'sequin_night',     family: 'sequin',  color: '#141a3a', color2: '#5a7bff', map: null,              tile: 1,    hue: 'blue',  tags: ['shine', 'dark'],    price: 240, name: { ru: 'Пайетки «Ночь»',      en: 'Night sequins' } },
];

/** Отделка: ложится пальцем вдоль края. width — м; art — assets/trims/<id>.webp (лента с альфой, повтор по длине repeat, м) или null, если рисует код. */
export const TRIMS = [
  { id: 'lace_scallop', width: 0.035, repeat: 0.10, art: 'lace_scallop', color: '#fff8ee', tags: ['lace'],          price: 0,   name: { ru: 'Кружево-фестон',   en: 'Scallop lace' } },
  { id: 'ribbon_satin', width: 0.022, repeat: 1,    art: null,           color: '#d4567d', tags: ['ribbon'],        price: 0,   name: { ru: 'Атласная лента',   en: 'Satin ribbon' } },
  { id: 'ruffle_self',  width: 0.070, repeat: 1,    art: null,           color: null,      tags: ['ruffle'],        price: 75,  name: { ru: 'Оборка',           en: 'Ruffle' } },
  { id: 'lace_flora',   width: 0.090, repeat: 0.24, art: 'lace_flora',   color: '#fff8ee', tags: ['lace', 'flowers'], price: 80, name: { ru: 'Кружево «Флора»', en: 'Flora lace' } },
  { id: 'pearls',       width: 0.010, repeat: 0.012, art: null,          color: '#fdf4e6', tags: ['pearls'],        price: 80,  name: { ru: 'Нить жемчуга',     en: 'Pearl string' } },
  { id: 'braid_gold',   width: 0.018, repeat: 0.03, art: 'braid_gold',   color: '#d9a845', tags: ['shine', 'gold'], price: 90,  name: { ru: 'Золотая тесьма',   en: 'Gold braid' } },
  { id: 'feather_soft', width: 0.080, repeat: 0.20, art: 'feather_soft', color: '#ffffff', tags: ['airy'],          price: 100, name: { ru: 'Пух марабу',       en: 'Marabou' } },
  { id: 'garland_pearl', width: 0.090, repeat: 0.16, art: null,          color: '#fdf4e6', tags: ['pearls'],        price: 130, name: { ru: 'Жемчужные гирлянды', en: 'Pearl garlands' } },
  { id: 'applique_rose', width: 0.280, repeat: 0.56, art: 'applique_rose', color: '#fff8ee', tags: ['lace', 'flowers'], price: 180, name: { ru: 'Аппликация «Розарий»', en: 'Rose appliqué' } },
];

/** Декор: прикалывается тапом. model — assets/props/<id>.glb; size — м по большей стороне; tint — красится ли в выбранный цвет. */
export const DECOR = [
  { id: 'bow_silk',      size: 0.11, tint: true,  tags: ['bow'],              price: 0,   name: { ru: 'Бант',              en: 'Silk bow' } },
  { id: 'rose_silk',     size: 0.07, tint: true,  tags: ['flowers'],          price: 0,   name: { ru: 'Шёлковая роза',     en: 'Silk rose' } },
  { id: 'gem_drop',      size: 0.03, tint: true,  tags: ['shine', 'gem'],     price: 75,  name: { ru: 'Камень-капля',      en: 'Drop gem' } },
  { id: 'bow_long',      size: 0.34, tint: true,  tags: ['bow'],              price: 90,  name: { ru: 'Бант с лентами',    en: 'Trailing bow' } },
  { id: 'pearl_cluster', size: 0.05, tint: false, tags: ['pearls'],           price: 60,  name: { ru: 'Гроздь жемчуга',    en: 'Pearl cluster' } },
  { id: 'peony',         size: 0.12, tint: true,  tags: ['flowers'],          price: 245, name: { ru: 'Пион',              en: 'Peony' } },
  { id: 'butterfly',     size: 0.08, tint: true,  tags: ['airy'],             price: 150, name: { ru: 'Бабочка',           en: 'Butterfly' } },
  { id: 'brooch_star',   size: 0.06, tint: false, tags: ['shine', 'gem', 'gold'], price: 250, name: { ru: 'Брошь-звезда',  en: 'Star brooch' } },
];

/** Клиентки. Взрослые женщины; assets/heroines/<id>/… */
export const CLIENTS = [
  { id: 'iris',  name: { ru: 'Айрис', en: 'Iris' } },
  { id: 'yuna',  name: { ru: 'Юна',   en: 'Yuna' } },
  { id: 'amara', name: { ru: 'Амара', en: 'Amara' } },
];

/** Реплики клиенток по моментам: drape — первая ткань легла, wish — исполнено пожелание, sewn — платье сшито (even — строчка ровная, wobbly — кривая), twirl — первый полный твирл, photo — снимок. */
export const LINES = {
  iris: {
    drape: { ru: 'Ой, какая мягкая!',          en: 'Oh, it’s so soft!' },
    wish:  { ru: 'Да! Вот это!',               en: 'Yes! That’s it!' },
    sewn:  { ru: 'Сидит как влитое!',          en: 'Fits like a dream!' },
    even:  { ru: 'Швов будто и нет!', en: 'It’s like there are no seams!' },
    wobbly: { ru: 'Шов с характером. Как я!', en: 'That seam has character. Like me!' },
    twirl: { ru: 'Я лечу!',                    en: 'I’m flying!' },
    photo: { ru: 'Запомните меня такой!',      en: 'Remember me like this!' },
  },
  yuna: {
    drape: { ru: 'Нежно. Мне нравится.',       en: 'Gentle. I like it.' },
    wish:  { ru: 'Именно это я и имела в виду.', en: 'Exactly what I meant.' },
    sewn:  { ru: 'Ни одной лишней складки.',   en: 'Not a fold out of place.' },
    even:  { ru: 'Строчка ровная. Я проверила.', en: 'The seam is straight. I checked.' },
    wobbly: { ru: 'Шов гуляет. Зато живой.', en: 'The seam wanders. It feels alive.' },
    twirl: { ru: 'Ещё раз. Для науки.',        en: 'Again. For science.' },
    photo: { ru: 'Готово. Я почти не моргнула.', en: 'Done. I hardly blinked.' },
  },
  amara: {
    drape: { ru: 'Вот это — ткань.',           en: 'Now that is fabric.' },
    wish:  { ru: 'Вы читаете мои мысли.',      en: 'You read my mind.' },
    sewn:  { ru: 'Можно открывать двери.',     en: 'You may open the doors.' },
    even:  { ru: 'Безупречная строчка.', en: 'Flawless stitching.' },
    wobbly: { ru: 'Дерзкий шов. Мне идёт.', en: 'A daring seam. It suits me.' },
    twirl: { ru: 'Пусть смотрят.',             en: 'Let them look.' },
    photo: { ru: 'С этой стороны я тоже хороша.', en: 'This side is good, too.' },
  },
};

/** Слова про руки, от худшего к лучшему. Индекс — word из core.handsGrade. Показывают итог шага (ui.verdict) и карточка заказа. */
export const HANDS = {
  cut:  { name: { ru: 'Крой',    en: 'Cut' },  redo: { ru: 'Новый отрез', en: 'Fresh cloth' },
    words: [{ ru: 'с характером', en: 'has character' }, { ru: 'почти чисто', en: 'nearly clean' }, { ru: 'чисто', en: 'clean' }] },
  seam: { name: { ru: 'Строчка', en: 'Seam' }, redo: { ru: 'Распороть',   en: 'Unpick it' },
    words: [{ ru: 'с характером', en: 'has character' }, { ru: 'почти ровно', en: 'almost straight' }, { ru: 'ровно', en: 'straight' }] },
};

/** Места. Фон — assets/plates/<id>.jpg. atelier — мастерская, остальные — выходы. */
export const SCENES = [
  { id: 'atelier', name: { ru: 'Мастерская',      en: 'The atelier' } },
  { id: 'garden',  name: { ru: 'Вечер в саду',    en: 'Garden party' } },
  { id: 'opera',   name: { ru: 'Премьера в опере', en: 'Opera premiere' } },
  { id: 'ball',    name: { ru: 'Лунный бал',      en: 'Moonlit ball' } },
  { id: 'winter',  name: { ru: 'Зимний дворец',   en: 'Winter palace' } },
];

/** Пожелания клиентки: одна иконка — одно видимое свойство платья. Иконка — assets/ui/wish_<id>.webp. Проверяет ядро (evaluate). */
export const WISHES = {
  flowers: { ru: 'цветы',            en: 'flowers' },
  airy:    { ru: 'лёгкая ткань',     en: 'airy fabric' },
  short:   { ru: 'выше колена',      en: 'above the knee' },
  floor:   { ru: 'в пол',            en: 'floor-length' },
  full:    { ru: 'пышная юбка',      en: 'full skirt' },
  slim:    { ru: 'по фигуре',        en: 'slim fit' },
  sleeves: { ru: 'с рукавами',       en: 'sleeves' },
  open:    { ru: 'открытые плечи',   en: 'bare shoulders' },
  train:   { ru: 'шлейф',            en: 'a train' },
  shine:   { ru: 'сияет',            en: 'it shines' },
  bow:     { ru: 'бант',             en: 'a bow' },
  lace:    { ru: 'кружево',          en: 'lace' },
  pearls:  { ru: 'жемчуг',           en: 'pearls' },
  dark:    { ru: 'тёмное',           en: 'dark' },
  light:   { ru: 'светлое',          en: 'light' },
  red:     { ru: 'красное',          en: 'red' },
  blue:    { ru: 'синее',            en: 'blue' },
  gold:    { ru: 'золото',           en: 'gold' },
};

/** Заказы по порядку. opens — что открывается бесплатно после сдачи (ткань, отделка, декор). */
export const ORDERS = [
  { n: 1, id: 'roses',    client: 'iris',  scene: 'garden', wishes: ['flowers', 'airy'],            coins: 18, opens: ['cotton_dots'],                    line: { ru: 'Сад, закат и я в лёгком платье!',       en: 'A garden, a sunset and me in something light!' } },
  { n: 2, id: 'tea',      client: 'yuna',  scene: 'garden', wishes: ['short', 'bow'],                coins: 20, opens: ['ruffle_self', 'gem_drop'],        line: { ru: 'Коротко, с бантом — и танцевать.',      en: 'Short, with a bow — and dancing.' } },
  { n: 3, id: 'premiere', client: 'amara', scene: 'opera',  wishes: ['floor', 'red'],                coins: 24, opens: ['velvet_wine', 'pearls'],          line: { ru: 'Премьера. Пусть обернутся все.',        en: 'Opening night. Let every head turn.' } },
  { n: 4, id: 'moon',     client: 'iris',  scene: 'ball',   wishes: ['shine', 'full'],               coins: 28, opens: ['satin_emerald', 'bow_long'],      line: { ru: 'Хочу кружиться, пока луна не сядет.',   en: 'I want to twirl until the moon sets.' } },
  { n: 5, id: 'box',      client: 'yuna',  scene: 'opera',  wishes: ['slim', 'dark', 'pearls'],      coins: 32, opens: ['satin_midnight', 'lace_flora'],   line: { ru: 'Ложа, полумрак, жемчуг.',               en: 'A box seat, low light, pearls.' } },
  { n: 6, id: 'lanterns', client: 'amara', scene: 'ball',   wishes: ['blue', 'open', 'train'],       coins: 36, opens: ['chiffon_sky', 'butterfly'],       line: { ru: 'Синее, как озеро ночью. И шлейф.',      en: 'Blue like the lake at night. And a train.' } },
  { n: 7, id: 'snow',     client: 'yuna',  scene: 'winter', wishes: ['light', 'sleeves', 'lace'],    coins: 39, opens: ['feather_soft', 'sequin_night'],   line: { ru: 'Как первый снег. И чтобы не замёрзнуть.', en: 'Like first snow. But warm.' } },
  { n: 8, id: 'crown',    client: 'iris',  scene: 'winter', wishes: ['gold', 'full', 'train'],       coins: 45, opens: ['sequin_champagne', 'brooch_star'], line: { ru: 'Сегодня я — королева зимы.',           en: 'Tonight I am the queen of winter.' } },
];

export const byId = (list, id) => list.find((x) => x.id === id) || null;
