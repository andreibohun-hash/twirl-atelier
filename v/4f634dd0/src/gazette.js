// gazette.js — «Вечерний Подол»: первая полоса наутро после выхода. Чистые данные и выбор, без DOM и three.
// Газета пишет только о том, что игрок правда сделал: платье, руки, прошлые заказы. Неудача смешная, а не обидная.
// Линия на девять заказов: цветочница Айрис, скрипачка Юна и прима Амара сходятся на зимнем балу.
import { FABRICS, FAMILIES, TRIMS, DECOR, CLIENTS, byId, ORDERS } from './data.js';

export const PAPER = { ru: 'Вечерний Подол', en: 'The Evening Hem' };

/** Заголовок и подзаголовок по итогу: top — от 2,5 сердечка, fine — от 1,5, odd — ниже. {name} — имя клиентки в именительном.
 *  Письмо заказа иногда приносит другая клиентка (GUESTS в data.js): её полоса — 'заказ:клиентка'. */
export const HEADLINES = {
  roses: {
    top:  [{ ru: 'Цветочница перетанцевала оркестр', en: 'Florist Outdances the Band' }, { ru: 'Музыканты сдались на девятом вальсе. Айрис просила десятый.', en: 'The band gave up at waltz nine. Iris asked for ten.' }],
    fine: [{ ru: 'В саду появилась новая роза', en: 'A New Rose in the Garden' }, { ru: 'Садовник клянётся, что не сажал.', en: 'The gardener swears he never planted it.' }],
    odd:  [{ ru: 'Садовник обознался', en: 'Gardener Makes a Mistake' }, { ru: 'Полил гостью. Гостья не обиделась.', en: 'He watered a guest. The guest did not mind.' }],
  },
  encore: {
    top:  [{ ru: 'Сад вызвал Юну на бис', en: 'Garden Calls Yuna Back for More' }, { ru: 'На бис остались даже соловьи.', en: 'Even the nightingales stayed for more.' }],
    fine: [{ ru: 'В саду снова щёлкают камеры', en: 'Cameras Click in the Garden Again' }, { ru: 'Юна нашла свой лучший ракурс.', en: 'Yuna found her best angle.' }],
    odd:  [{ ru: 'Юна переиграла садового фотографа', en: 'Yuna Outplays the Garden Photographer' }, { ru: 'На каждом снимке новая поза.', en: 'A new pose in every picture.' }],
  },
  tea: {
    top:  [{ ru: 'Скрипачка сбежала с репетиции', en: 'Violinist Skips Rehearsal' }, { ru: 'Дирижёр нашёл Юну на траве, в третьем танце подряд.', en: 'The conductor found Yuna on the lawn, on her third dance.' }],
    fine: [{ ru: 'Чай остыл, никто не заметил', en: 'Tea Goes Cold, Nobody Notices' }, { ru: 'Все смотрели на Юну. Она — в чашку.', en: 'Everyone was watching Yuna. Yuna was watching her cup.' }],
    odd:  [{ ru: 'Чаепитие с приключениями', en: 'A Tea Party to Remember' }, { ru: 'Юна сказала, что так и задумано. Ей поверили.', en: 'Yuna says it was meant to look like that. We believe her.' }],
  },
  'tea:iris': {
    top:  [{ ru: 'Цветочница сбежала с рынка', en: 'Florist Skips Market Day' }, { ru: 'Айрис нашли на траве, в третьем танце подряд.', en: 'Iris was found on the lawn, on her third dance.' }],
    fine: [{ ru: 'Чай остыл, никто не заметил', en: 'Tea Goes Cold, Nobody Notices' }, { ru: 'Все смотрели на Айрис. Она — на пчёл.', en: 'Everyone was watching Iris. Iris was watching the bees.' }],
    odd:  [{ ru: 'Чаепитие с приключениями', en: 'A Tea Party to Remember' }, { ru: 'Айрис сказала, что так и задумано. Ей поверили.', en: 'Iris says it was meant to look like that. We believe her.' }],
  },
  premiere: {
    top:  [{ ru: 'Опера забыла смотреть на сцену', en: 'Opera Forgets the Stage' }, { ru: 'Прима вошла в зал. Увертюру начали заново.', en: 'The prima walked in. They had to restart the overture.' }],
    fine: [{ ru: 'Амара вошла. Зал встал', en: 'Amara Arrives, House Rises' }, { ru: 'Половина искала свои места, но выглядело красиво.', en: 'Half were looking for their seats, but it looked grand.' }],
    odd:  [{ ru: 'Премьера выдержала и это платье', en: 'Premiere Survives the Dress' }, { ru: 'Прима зовёт это авангардом. Критики записывают.', en: 'The prima calls it avant-garde. The critics are taking notes.' }],
  },
  moon: {
    top:  [{ ru: 'Луна села. Айрис — нет', en: 'The Moon Set. Iris Did Not' }, { ru: 'Последний танец продлили до завтрака.', en: 'The last dance was extended until breakfast.' }],
    fine: [{ ru: 'Бал кружился вокруг одной юбки', en: 'Ball Revolves Around One Skirt' }, { ru: 'К цветочнице стояли в очереди. С блокнотами.', en: 'They queued for the florist. With notebooks.' }],
    odd:  [{ ru: 'Бал обошёлся без жертв', en: 'Ball Ends Without Casualties' }, { ru: 'Подол наступил на троих. Все трое извинились.', en: 'The hem stepped on three guests. All three apologised.' }],
  },
  'moon:yuna': {
    top:  [{ ru: 'Луна села. Юна — нет', en: 'The Moon Set. Yuna Did Not' }, { ru: 'Оркестр ушёл спать. Она доиграла одна.', en: 'The band went to bed. She played on alone.' }],
    fine: [{ ru: 'Бал кружился вокруг одной юбки', en: 'Ball Revolves Around One Skirt' }, { ru: 'К скрипачке стояли в очереди. С блокнотами.', en: 'They queued for the violinist. With notebooks.' }],
    odd:  [{ ru: 'Бал обошёлся без жертв', en: 'Ball Ends Without Casualties' }, { ru: 'Подол наступил на троих. Все трое извинились.', en: 'The hem stepped on three guests. All three apologised.' }],
  },
  box: {
    top:  [{ ru: 'Кто эта дама в третьей ложе?', en: 'Who Is the Lady in Box Three?' }, { ru: 'Айрис, цветочница. Все букеты в тот вечер унесли к ней.', en: 'Iris, the florist. Every bouquet that night went to her.' }],
    fine: [{ ru: 'Все бинокли — на третью ложу', en: 'All Glasses on Box Three' }, { ru: 'Прима кивнула цветочнице со сцены. Лично.', en: 'The prima nodded to the florist from the stage.' }],
    odd:  [{ ru: 'В третьей ложе попросили погасить свет', en: 'Box Three Asks for Less Light' }, { ru: 'Айрис говорит, в темноте цветы пахнут сильнее.', en: 'Iris says flowers smell stronger in the dark.' }],
  },
  'box:yuna': {
    top:  [{ ru: 'Кто эта дама в третьей ложе?', en: 'Who Is the Lady in Box Three?' }, { ru: 'Юна из оркестра. Впервые слушала, а не играла.', en: 'Yuna, from the orchestra. For once she listened.' }],
    fine: [{ ru: 'Все бинокли — на третью ложу', en: 'All Glasses on Box Three' }, { ru: 'Прима кивнула скрипачке со сцены. Лично.', en: 'The prima nodded to the violinist from the stage.' }],
    odd:  [{ ru: 'В третьей ложе попросили погасить свет', en: 'Box Three Asks for Less Light' }, { ru: 'Юна говорит, в темноте лучше слышно.', en: 'Yuna says you hear better in the dark.' }],
  },
  lanterns: {
    top:  [{ ru: 'Озеро подало жалобу', en: 'Lake Files a Complaint' }, { ru: '«Этот синий был занят», — пишет оно.', en: '“That blue was taken,” it writes.' }],
    fine: [{ ru: 'Шептались до последнего фонаря', en: 'Whispers Until the Last Lantern' }, { ru: 'Амара довольна: за этим и шла.', en: 'Amara is pleased. That was the plan.' }],
    odd:  [{ ru: 'Фонари погасили пораньше', en: 'Lanterns Put Out Early' }, { ru: 'Прима спросила имя портного. С улыбкой. Нам страшно.', en: 'The prima asked for the tailor’s name. Smiling. We are scared.' }],
  },
  'lanterns:yuna': {
    top:  [{ ru: 'Озеро подало жалобу', en: 'Lake Files a Complaint' }, { ru: '«Этот синий был занят», — пишет оно.', en: '“That blue was taken,” it writes.' }],
    fine: [{ ru: 'Шептались до последнего фонаря', en: 'Whispers Until the Last Lantern' }, { ru: 'Юна записала шёпот нотами. Вышел вальс.', en: 'Yuna wrote the whispers down. They made a waltz.' }],
    odd:  [{ ru: 'Фонари погасили пораньше', en: 'Lanterns Put Out Early' }, { ru: 'Юна говорит, так даже лучше: слышно озеро.', en: 'Yuna says it is better so: you can hear the lake.' }],
  },
  snow: {
    top:  [{ ru: 'Первый снег сыграл соло', en: 'First Snow Plays a Solo' }, { ru: 'Юна вышла одна. Вышла — и не убежала.', en: 'Yuna stepped out alone. And did not run.' }],
    fine: [{ ru: 'Скрипка согрела зимний дворец', en: 'Violin Warms the Winter Palace' }, { ru: 'Гардероб остался без работы.', en: 'The cloakroom had nothing to do.' }],
    odd:  [{ ru: 'Соло прозвучало в чужом пальто', en: 'Solo Performed in a Borrowed Coat' }, { ru: 'Зал всё равно плакал. Пальто тоже.', en: 'The hall wept anyway. So did the coat.' }],
  },
  'snow:amara': {
    top:  [{ ru: 'Прима растопила первый снег', en: 'Prima Melts the First Snow' }, { ru: 'Взяла одну ноту. С крыш закапало.', en: 'She held one note. The roofs began to drip.' }],
    fine: [{ ru: 'Амара согрела зимний дворец', en: 'Amara Warms the Winter Palace' }, { ru: 'Гардероб остался без работы.', en: 'The cloakroom had nothing to do.' }],
    odd:  [{ ru: 'Ария прозвучала в чужом пальто', en: 'Aria Performed in a Borrowed Coat' }, { ru: 'Зал всё равно плакал. Пальто тоже.', en: 'The hall wept anyway. So did the coat.' }],
  },
  crown: {
    top:  [{ ru: 'Королева зимы продаёт фиалки', en: 'Winter Queen Sells Violets' }, { ru: 'По будням, с девяти. Очередь на два квартала.', en: 'Weekdays from nine. The queue is two blocks long.' }],
    fine: [{ ru: 'Бал открыла цветочница', en: 'Florist Opens the Ball' }, { ru: 'Юна играла, Амара пела, Айрис кружилась.', en: 'Yuna played, Amara sang, Iris twirled.' }],
    odd:  [{ ru: 'Корона съехала. Королева — нет', en: 'Crown Slips. Queen Does Not' }, { ru: 'Айрис поправила её на ходу и попросила музыку громче.', en: 'Iris fixed it mid-step and asked for louder music.' }],
  },
  'crown:amara': {
    top:  [{ ru: 'Королева зимы взяла верхнее до', en: 'Winter Queen Hits the High C' }, { ru: 'Лёд на озере подпевал.', en: 'The ice on the lake sang along.' }],
    fine: [{ ru: 'Бал открыла прима', en: 'Prima Opens the Ball' }, { ru: 'Юна играла, Айрис бросала цветы, Амара кружилась.', en: 'Yuna played, Iris threw flowers, Amara twirled.' }],
    odd:  [{ ru: 'Корона съехала. Королева — нет', en: 'Crown Slips. Queen Does Not' }, { ru: 'Амара поправила её на ходу и взяла ноту выше.', en: 'Amara fixed it mid-step and went a note higher.' }],
  },
  // свободные заказы — по месту выхода
  '@garden': {
    top:  [{ ru: 'Сад зацвёл второй раз', en: 'Garden Blooms Twice' }, { ru: 'Садовник подозревает одно платье.', en: 'The gardener suspects a dress.' }],
    fine: [{ ru: 'Тихий вечер, громкое платье', en: 'Quiet Evening, Loud Dress' }, { ru: 'Соседи просили повторить.', en: 'The neighbours asked for more.' }],
    odd:  [{ ru: 'Платье ушло через живую изгородь', en: 'Dress Exits Through the Hedge' }, { ru: '{name} вышла следом, смеясь.', en: '{name} followed, laughing.' }],
  },
  '@opera': {
    top:  [{ ru: 'Антракт продлили из-за вестибюля', en: 'Interval Extended, Blame the Foyer' }, { ru: 'Там кружилась {name}.', en: '{name} was twirling there.' }],
    fine: [{ ru: 'Бинокли смотрели не туда', en: 'Opera Glasses Point the Wrong Way' }, { ru: 'На сцене не обиделись.', en: 'The stage took it well.' }],
    odd:  [{ ru: 'Зал решил, что это костюм', en: 'Audience Takes Dress for a Costume' }, { ru: '{name} поклонилась. Ей хлопали стоя.', en: '{name} took a bow. Standing ovation.' }],
  },
  '@ball': {
    top:  [{ ru: 'Паркет просит отпуск', en: 'Dance Floor Requests Leave' }, { ru: 'После вчерашнего его можно понять.', en: 'After last night, who could blame it.' }],
    fine: [{ ru: 'Оркестр сбился со счёта', en: 'Band Loses Count' }, { ru: 'Засмотрелся. С кем не бывает.', en: 'It was staring. It happens.' }],
    odd:  [{ ru: 'Танцевали вдвоём: она и подол', en: 'A Dance for Two: Her and the Hem' }, { ru: 'Вёл подол.', en: 'The hem was leading.' }],
  },
  '@winter': {
    top:  [{ ru: 'Лёд растаял на глазах', en: 'Ice Melts on Sight' }, { ru: 'Каток закрыт до новых морозов.', en: 'The rink is closed until further frost.' }],
    fine: [{ ru: 'Снег шёл только в её сторону', en: 'Snow Falls in One Direction' }, { ru: 'Метеорологи разводят руками.', en: 'Meteorologists shrug.' }],
    odd:  [{ ru: 'Платье приняли за сугроб', en: 'Dress Mistaken for a Snowdrift' }, { ru: 'Ненадолго. Дети счастливы.', en: 'Briefly. The children are delighted.' }],
  },
};

/** Заметки. on(f) — правда ли это про сегодняшнее платье; w — насколько заметно; t — варианты [ru, en], чередуются от выпуска к выпуску.
 *  На полосу выходят две самые заметные, но разные по теме. */
export const NOTES = [
  // руки
  { topic: 'hand', w: 9, on: (f) => f.seam === 0 && f.thread, t: [
    ['Строчка гуляет, нитка яркая. «Так и надо», — решили все.', 'A wandering seam in bright thread. “A statement,” everyone agreed.'],
    ['Яркая нитка ушла гулять по талии. Вернулась к полуночи.', 'A bright thread went for a stroll around the waist. Back by midnight.']] },
  { topic: 'hand', w: 8, on: (f) => f.seam === 0 && !f.thread, t: [
    ['Шов на талии свернул влево. К вечеру так подшили все.', 'The waist seam took a left turn. By evening everyone had one.'],
    ['Строчка начала танцевать раньше хозяйки.', 'The seam started dancing before its owner did.'],
    ['Портные спорят о шве на талии. Пока побеждает шов.', 'Tailors are arguing about the waist seam. The seam is winning.']] },
  { topic: 'hand', w: 7.5, on: (f) => f.cut === 0, t: [
    ['Неровный подол объявлен смелым решением.', 'The uneven hem has been declared a bold choice.'],
    ['Подол кроили в темноте? Ателье не отрицает.', 'Was the hem cut in the dark? The atelier does not deny it.'],
    ['Край подола похож на берег. Кто-то очень любит море.', 'The hem looks like a coastline. Somebody loves the sea.']] },
  { topic: 'hand', w: 7, on: (f) => f.seam === 2 && f.thread, t: [
    ['Цветную строчку изучали в бинокль. Ошибок не нашли.', 'The bright topstitch was studied through opera glasses. No errors found.'],
    ['Цветная строчка прошла по талии как по линейке. Линейка завидует.', 'The bright topstitch ran ruler-straight. The ruler is jealous.']] },
  { topic: 'hand', w: 6, on: (f) => f.seam === 2 && f.cut === 2, t: [
    ['Говорят, в ателье режут ткань по линейке. Врут: на глаз.', 'They say the atelier cuts with a ruler. Not true. By eye.'],
    ['Швов не нашли. Искали с лупой.', 'No seams were found. We used a magnifying glass.'],
    ['Платье, кажется, не сшито, а выросло.', 'The dress appears to have been grown, not sewn.'],
    ['Конкуренты просят показать руки портного.', 'Rivals are asking to see the tailor’s hands.']] },
  // повороты
  { topic: 'turn', w: 8.7, on: (f) => f.turn === 'old' && f.sleeve < .5, t: [['Рукава старого платья ищут новую хозяйку.', 'The sleeves of an old dress seek a new owner.'], ['Из сундука пропало платье. Моль даёт показания.', 'A dress has left its trunk. The moths are being questioned.']] },
  { topic: 'turn', w: 8.6, on: (f) => f.turn === 'old', t: [['Старое платье узнали по походке.', 'The old dress was recognised by its walk.'], ['Из сундука пропало платье. Моль даёт показания.', 'A dress has left its trunk. The moths are being questioned.']] },
  { topic: 'turn', w: 8.6, on: (f) => f.turn === 'guess' && f.guessed > 1, t: [['Бровь признана средством связи.', 'The eyebrow has been declared a means of communication.'], ['Заказ приняли без единого слова. Почта в тревоге.', 'An order was placed without a word. The post office is worried.']] },
  { topic: 'turn', w: 8.6, on: (f) => f.turn === 'last' && f.thrift, t: [['В ателье искали лоскут. Лоскута не осталось.', 'The atelier looked for a scrap. There was no scrap.'], ['Отрез кончился стежок в стежок. Портные аплодируют.', 'The cloth ran out to the very stitch. Tailors applaud.']] },
  // не по погоде
  { topic: 'weather', w: 8.5, on: (f) => f.scene === 'garden' && f.family === 'velvet', t: [['Бархат в саду? Пчёлы в восторге, хозяйка — в тени.', 'Velvet in the garden? The bees approve. The wearer sought shade.']] },
  { topic: 'weather', w: 8, on: (f) => f.scene === 'winter' && f.bare, t: [['Открытые плечи в мороз. Первым сдался снег.', 'Bare shoulders in the frost. The snow gave in first.'], ['Плечи открыты, на улице минус десять. Плечи победили.', 'Bare shoulders, ten below. The shoulders won.']] },
  { topic: 'weather', w: 7, on: (f) => f.scene === 'winter' && f.family === 'chiffon', t: [['Шифон зимой: холодно всем, кроме неё.', 'Chiffon in winter. Everyone was cold but her.']] },
  // память города
  { topic: 'echo', w: 7.8, on: (f) => f.twin, t: [['Вторая за неделю в той же ткани. Ателье молчит и улыбается.', 'Second this week in the very same cloth. The atelier just smiles.'], ['Снова та же ткань. Лавки пишут: рулоны кончились.', 'The same cloth again. The shops report: sold out.']] },
  { topic: 'echo', w: 6.5, on: (f) => f.dots > 1, t: [['Горошек в городе уже у каждой второй. Началось, кажется, с нас.', 'Half the town is in polka dots now. We may have started it.']] },
  // ткань
  { topic: 'cloth', w: 6.2, on: (f) => f.family === 'sequin' && f.scene !== 'garden', t: [['Люстру попросили светить потише: отвлекает от платья.', 'The chandelier was asked to dim. It distracted from the dress.'], ['Пайетки находят до сих пор. Их никто не сдаёт.', 'Sequins are still being found. Nobody hands them in.']] },
  { topic: 'cloth', w: 6.1, on: (f) => f.family === 'sequin', t: [['Звёзды вышли пораньше: хотели посмотреть на пайетки.', 'The stars came out early to look at the sequins.']] },
  { topic: 'cloth', w: 5.6, on: (f) => f.family === 'brocade', t: [['Парча вошла первой, хозяйка — следом.', 'The brocade came in first. Its owner followed.'], ['Парча шуршала так, что гостей попросили говорить громче.', 'The brocade rustled so loudly that guests had to speak up.']] },
  { topic: 'cloth', w: 5.4, on: (f) => f.dots === 1, t: [['Горошек вернулся. Говорит, что и не уходил.', 'Polka dots are back. They say they never left.']] },
  { topic: 'cloth', w: 5, on: (f) => f.family === 'chiffon' && f.scene !== 'winter', t: [['Ветер извинился и попросил повторить.', 'The wind apologised and asked for an encore.'], ['Шифон дважды пытался улететь. Хозяйка не возражала.', 'The chiffon tried to fly off twice. Its owner did not object.']] },
  { topic: 'cloth', w: 4.6, on: (f) => f.family === 'velvet' && f.scene !== 'garden', t: [['Бархат хотелось потрогать. Троим разрешили.', 'Everyone wanted to touch the velvet. Three were allowed.'], ['Темнее, чем ночь за окном. Мы сверили.', 'Darker than the night outside. We compared.']] },
  { topic: 'cloth', w: 4.2, on: (f) => f.family === 'satin', t: [['В атласе отражались все гости. Гости поправили причёски.', 'The satin reflected every guest. Every guest fixed their hair.'], ['Атлас сиял так, что в порту сменили курс.', 'The satin gleamed so hard that ships changed course.']] },
  { topic: 'cloth', w: 4, on: (f) => f.family === 'cotton', t: [['Простой хлопок, а оглядывались все.', 'Plain cotton. And still every head turned.'], ['На хлопке ни складки. Утюг просит автограф.', 'Not a crease in the cotton. The iron wants an autograph.']] },
  // крой
  { topic: 'shape', w: 6.4, on: (f) => f.len >= .95, t: [['Шлейф прибыл на четыре секунды позже хозяйки.', 'The train arrived four seconds after its owner.'], ['Вечер окончен. Шлейф всё ещё входит.', 'The evening is over. The train is still arriving.']] },
  { topic: 'shape', w: 6, on: (f) => f.full >= .85, t: [['Ближе двух шагов к юбке не подошёл никто. Не смогли.', 'Nobody came within two steps of the skirt. Nobody could.'], ['Ради юбки открыли вторую створку.', 'They had to open the second door for the skirt.']] },
  { topic: 'shape', w: 5.8, on: (f) => f.len <= .3, t: [['Колени официально открывают сезон.', 'Knees are officially in season.'], ['Короче подол — длиннее вечер. Проверено.', 'Shorter hem, longer evening. Tested.']] },
  { topic: 'shape', w: 5.2, on: (f) => f.full <= .2 && f.len > .5, t: [['Сидело так, что все встали.', 'It sat so well that everyone stood up.'], ['Между платьем и фигурой не вошло даже слово.', 'Not even a word could fit between dress and figure.']] },
  { topic: 'shape', w: 4.4, on: (f) => f.puff >= .6, t: [['Рукава просят отдельное кресло.', 'The sleeves have requested their own chair.']] },
  // отделка
  { topic: 'trim', w: 6.6, on: (f) => f.pins >= 6, t: [['Украшения считали вчетвером. Сбились.', 'Four guests tried to count the ornaments. They lost track.'], ['Кто-то приколол всё, что было. И правильно.', 'Somebody pinned on everything there was. Quite right.']] },
  { topic: 'trim', w: 5.5, on: (f) => f.has('butterfly'), t: [['Бабочка на платье весь вечер не улетала. Проверяли.', 'The butterfly on the dress never flew away. We checked.']] },
  { topic: 'trim', w: 5.3, on: (f) => f.tag('bow'), t: [['Бант развязали? Нет. Пытались? Да.', 'Did the bow come undone? No. Did they try? Yes.'], ['Бант перетанцевал трёх кавалеров.', 'The bow outdanced three gentlemen.']] },
  { topic: 'trim', w: 5.1, on: (f) => f.tag('pearls'), t: [['Жемчужина укатилась под рояль. Искал весь оркестр.', 'A pearl rolled under the piano. The whole band went after it.'], ['Жемчуг светился сам. Свечи обиделись.', 'The pearls glowed on their own. The candles took offence.']] },
  { topic: 'trim', w: 4.8, on: (f) => f.roses >= 2, t: [['К розам на платье дважды прилетал шмель.', 'A bumblebee visited the roses on the dress. Twice.'], ['Розы живые или шёлковые? Спорят до сих пор.', 'Are the roses real or silk? The debate goes on.']] },
  { topic: 'trim', w: 4.1, on: (f) => f.tag('lace'), t: [['Кружево плела бабушка? Нет, но спасибо.', 'Did a grandmother make the lace? No, but thank you.'], ['Сквозь это кружево, говорят, видно завтра.', 'They say you can see tomorrow through that lace.']] },
  { topic: 'trim', w: 3.6, on: (f) => f.pins === 0 && f.edges === 0, t: [['Ни одного украшения. Смелость засчитана.', 'Not a single ornament. Courage noted.']] },
  // запасные: подходят всегда
  { topic: 'sky', w: 1.2, on: () => true, t: [['Погода: ясно, к вечеру вальс.', 'Weather: clear, waltzing by evening.'], ['Погода: местами кружева.', 'Weather: scattered lace.'], ['Погода: ветер, берегите подолы.', 'Weather: windy, mind your hems.']] },
  { topic: 'ad', w: 1, on: () => true, t: [['Объявление. Найдена перчатка. Танцует сама.', 'Notice. One glove found. Dances on its own.'], ['Объявление. Продаю рояль, внутри жемчужина.', 'For sale: one piano, pearl inside.'], ['Объявление. Ищу партнёра на пятницу. Юбка своя.', 'Partner wanted for Friday. Own skirt.']] },
];

/** Заголовки заказов с поворотом (data.js, TURNS): они важнее обычных — о повороте вечером и говорили. */
export const TURN_HEADS = {
  old: {
    top:  [{ ru: 'Бабушкино платье снова танцует', en: 'Grandma’s Dress Dances Again' }, { ru: 'Бабушка прислала телеграмму: «Наконец-то».', en: 'Grandma sent a telegram: “At last.”' }],
    fine: [{ ru: 'Платье помолодело на сорок лет', en: 'Dress Sheds Forty Years' }, { ru: 'Рецепт в ателье не раскрывают.', en: 'The atelier will not share the recipe.' }],
    odd:  [{ ru: 'Сундук просит платье обратно', en: 'Trunk Wants Its Dress Back' }, { ru: '{name} отказала. Вежливо.', en: '{name} declined. Politely.' }],
  },
  guess: {
    top:  [{ ru: 'В ателье читают мысли', en: 'The Atelier Reads Minds' }, { ru: '{name} промолчала. Вышло ровно то, о чём она молчала.', en: '{name} said nothing. That is exactly what she got.' }],
    fine: [{ ru: 'Угадали почти всё', en: 'Nearly All of It Guessed' }, { ru: 'Остальное {name} подсказала бровями.', en: '{name} gave away the rest with her eyebrows.' }],
    odd:  [{ ru: 'Сюрприз удался. Даже слишком', en: 'The Surprise Worked Too Well' }, { ru: '{name} удивляется до сих пор.', en: '{name} is still surprised.' }],
  },
  last: {
    top:  [{ ru: 'Последний шёлк вышел на поклон', en: 'The Last of the Silk Takes a Bow' }, { ru: 'От отреза осталась одна нитка. Её берегут.', en: 'One thread is left of it. It is being kept.' }],
    fine: [{ ru: 'Шёлка хватило на овацию', en: 'Enough Silk for an Ovation' }, { ru: 'На занавеску уже не хватило бы.', en: 'Not enough for a curtain, though.' }],
    odd:  [{ ru: 'Ткань кончилась раньше вечера', en: 'Cloth Runs Out Before the Evening' }, { ru: '{name} довольна: ничего лишнего.', en: '{name} is pleased: nothing extra.' }],
  },
};

const grade = (hearts) => hearts >= 2.5 ? 'top' : hearts >= 1.5 ? 'fine' : 'odd';
/** Что газета знает о платье. album — прошлые платья, сегодняшнего там ещё нет или оно последнее (last). */
export function facts(order, dress, res, album = []) {
  const s = dress.shape, skirt = byId(FABRICS, dress.fabric.skirt), pins = dress.decor || [], runs = dress.trims || [], kinds = new Set([...pins, ...runs].map((x) => x.kind));
  const past = album.filter((a) => a.dress && a.dress !== dress && a.order !== order.id).slice(-3), other = past.at(-1);
  const tags = new Set([...kinds].flatMap((k) => (byId(TRIMS, k) || byId(DECOR, k))?.tags || [])), dots = (d) => d?.fabric?.skirt === 'cotton_dots';
  return {
    scene: order.scene, family: FAMILIES[skirt?.family] ? skirt.family : 'cotton', len: s.len, full: s.full, puff: s.sleeve > .1 ? s.puff || 0 : 0, bare: s.sleeve <= .05 || s.drop >= .6,
    seam: res.seam?.word ?? 1, cut: res.cut?.word ?? 1, thread: !!dress.thread, pins: pins.length, edges: runs.length, roses: pins.filter((p) => byId(DECOR, p.kind)?.tags.includes('flowers')).length,
    dots: dots(dress) ? 1 + past.filter((a) => dots(a.dress)).length : 0, twin: !!other && other.client !== order.client && other.dress.fabric?.skirt === dress.fabric.skirt,
    turn: order.turn || null, sleeve: s.sleeve, guessed: dress.guess?.hit?.length || 0, thrift: order.turn === 'last' && !!res.turn?.good,
    has: (k) => kinds.has(k), tag: (t) => tags.has(t),
  };
}
const fill = (t, order) => { const c = byId(CLIENTS, order.client)?.name || { ru: '', en: '' }; return { ru: t.ru.replace('{name}', c.ru), en: t.en.replace('{name}', c.en) }; };
/** Первая полоса. → { paper, no, head, sub, notes: [2], mood: 'top'|'fine'|'odd' }; каждый текст — пара { ru, en }. */
export function gazette(order, dress, res, album = []) {
  const no = album.filter((a) => a.dress !== dress).length + 1, mood = grade(res.hearts), [head, sub] = (TURN_HEADS[order.turn] || HEADLINES[order.id + ':' + order.client] || HEADLINES[order.id] || HEADLINES['@' + order.scene] || HEADLINES['@ball'])[mood], f = facts(order, dress, res, album);
  const notes = [], seen = new Set();
  for (const n of NOTES.filter((x) => x.on(f)).sort((a, b) => b.w - a.w)) { if (seen.has(n.topic)) continue; seen.add(n.topic); const [ru, en] = n.t[(no + notes.length) % n.t.length]; notes.push({ ru, en }); if (notes.length === 2) break; }
  return { paper: PAPER, no, head: fill(head, order), sub: fill(no === 1 && order.news || sub, order), notes, mood };
}

/** Что клиентка говорит о прошлом платье — первой строкой в письме. mine — прошлое платье было её. Повод берётся из тех же фактов, что у газеты. */
export const REMARKS = {
  iris: {
    mine:    [['Прошлое платье я так и не сняла. Почти.', 'I never took the last dress off. Almost.'], ['Меня узнают на улице! По юбке.', 'People know me in the street now! By the skirt.']],
    wobbly:  [['Шов убежал? Правильно, пусть гуляет!', 'The seam ran off? Good, let it wander!']],
    even:    [['Строчка — как стебелёк! Ровная-ровная.', 'That stitching! Straight as a stem.']],
    train:   [['Я шла за тем шлейфом три квартала!', 'I followed that train for three blocks!']],
    dots:    [['Горошек! Теперь всё вокруг в горошек.', 'Polka dots! I see them everywhere now.']],
    shine:   [['Блестело так, что мои фиалки повернулись.', 'It shone so bright that my violets turned to look.']],
    roses:   [['Те розы лучше моих. А я цветочница!', 'Those roses beat mine. And I’m a florist!']],
    bow:     [['Тот бант! Я бы за ним на край света.', 'That bow! I’d follow it anywhere.']],
    pearls:  [['Жемчуг — как роса в шесть утра.', 'Those pearls! Like dew at six in the morning.']],
    short:   [['Коротко — это смело. Хочу так же смело!', 'Short is brave. I want to be brave too!']],
    full:    [['Та юбка закрыла мне весь оркестр. И не жалко!', 'That skirt hid the whole band from me. Worth it!']],
    velvet:  [['Тот бархат… можно я его просто поглажу?', 'That velvet… may I just stroke it?']],
    chiffon: [['Видели, как оно летело? Я тоже хочу.', 'Did you see it fly? I want that too.']],
    lace:    [['Кружево — как мороз на моём окне!', 'That lace! Like frost on my shop window.']],
    old:     [['То старое платье моложе меня!', 'That old dress is younger than me!']],
    guess:   [['Вы читаете мысли? Тогда уже всё знаете!', 'You read minds? Then you know already!']],
    thrift:  [['Весь отрез, до ниточки! Вот это да!', 'The whole cut, to the last thread! Wow!']],
    any:     [['Газету я уже прочла. Дважды!', 'I’ve read the paper. Twice!']],
  },
  yuna: {
    mine:    [['В прошлом платье я не взяла ни одной фальшивой ноты.', 'I did not miss a single note in the last dress.'], ['Меня попросили повернуться. На репетиции.', 'They asked me to turn around. At rehearsal.']],
    wobbly:  [['Шов там сбился с ритма. Мне понравилось.', 'The seam lost the beat there. I liked it.']],
    even:    [['Я проверила швы по снимку. Ровные.', 'I checked the seams in the photograph. Straight.']],
    train:   [['Шлейф вошёл точно в сильную долю. Я засекла.', 'The train came in on the downbeat. I timed it.']],
    dots:    [['Горошек. Я его сыграла: выходит стаккато.', 'Polka dots. I tried playing them. Staccato.']],
    shine:   [['Блестело громче, чем медные.', 'It was louder than the brass section.']],
    roses:   [['Розы я сосчитала. Больше, чем нот в адажио.', 'I counted the roses. More than notes in an adagio.']],
    bow:     [['Тот бант держался лучше, чем мой смычок.', 'That bow behaved better than mine.']],
    pearls:  [['Жемчужины на равных расстояниях. Спасибо.', 'The pearls were evenly spaced. Thank you.']],
    short:   [['Коротко и точно. Как хорошая пьеса.', 'Short and exact. Like a good piece.']],
    full:    [['Юбка заняла два такта. И четыре стула.', 'That skirt took up two bars. And four chairs.']],
    velvet:  [['Бархат звучит низко. Как виолончель.', 'Velvet sounds low. Like a cello.']],
    chiffon: [['Шифон почти не слышно. Это похвала.', 'You can hardly hear chiffon. That is praise.']],
    lace:    [['В том кружеве рисунок не сбился ни разу. Редкость.', 'The pattern in that lace never slipped. Rare.']],
    old:     [['Старое платье звучит теплее нового.', 'An old dress sounds warmer than a new one.']],
    guess:   [['Говорят, вы угадываете. Проверим.', 'They say you can guess. We shall see.']],
    thrift:  [['Остаток ткани — ноль. Красивое число.', 'Cloth left over: zero. A beautiful number.']],
    any:     [['Газету читала. Прогноз погоды верный.', 'I read the paper. The forecast was accurate.']],
  },
  amara: {
    mine:    [['О прошлом платье всё ещё пишут. Я храню вырезки.', 'They still write about my last dress. I keep the cuttings.'], ['Вчера меня вызвали на бис. Платье — дважды.', 'I got one encore last night. The dress got two.']],
    wobbly:  [['Кривой шов? Уверенный взгляд — и это мода.', 'A crooked seam? Look confident and it’s fashion.']],
    even:    [['В той строчке ни одной фальшивой ноты.', 'Not one false note in that stitching.']],
    train:   [['Шлейф должен опаздывать. Тот — опоздал безупречно.', 'A train should be late. That one was late perfectly.']],
    dots:    [['Горошек. Дерзко для вторника.', 'Polka dots. Daring for a Tuesday.']],
    shine:   [['Блестело. Люстра звонила мне жаловаться.', 'It sparkled. The chandelier called me to complain.']],
    roses:   [['Розы мне бросают на сцену. Ваши свежее.', 'They throw me roses on stage. Yours looked fresher.']],
    bow:     [['Тот бант кланялся лучше нашего тенора.', 'That bow took a better bow than our tenor.']],
    pearls:  [['Тот жемчуг слышно с галёрки. Одобряю.', 'You could hear those pearls from the gallery. I approve.']],
    short:   [['Коротко. Дирижёр дважды терял палочку.', 'Short. The conductor dropped his baton. Twice.']],
    full:    [['Такую юбку объявляют отдельно.', 'A skirt like that deserves its own announcement.']],
    velvet:  [['Бархат. Наконец кто-то одет не хуже занавеса.', 'Velvet. At last, someone dressed as well as the curtain.']],
    chiffon: [['Шифон. Одно неосторожное «ля» — и улетит.', 'Chiffon. One careless high note and it’s gone.']],
    lace:    [['Видела кружево. Паук в гримёрной подал в отставку.', 'I saw the lace. The spider in my dressing room resigned.']],
    old:     [['Из сундука — на первую полосу. Уважаю.', 'From a trunk to the front page. Respect.']],
    guess:   [['Угадали без слов. Мой режиссёр так не умеет.', 'You guessed without a word. My director can’t.']],
    thrift:  [['Ни сантиметра впустую. Как хорошая ария.', 'Not an inch wasted. Like a good aria.']],
    any:     [['О вас пишут. Значит, шьёте не зря.', 'They write about you. You must be doing something right.']],
  },
};
const TOPICS = [
  ['old', (f) => f.turn === 'old'], ['guess', (f) => f.turn === 'guess' && f.guessed > 1], ['thrift', (f) => f.thrift], ['wobbly', (f) => f.seam === 0 || f.cut === 0], ['train', (f) => f.len >= .95], ['dots', (f) => f.dots > 0], ['shine', (f) => f.family === 'sequin' || f.family === 'brocade'], ['roses', (f) => f.roses >= 2],
  ['bow', (f) => f.tag('bow')], ['pearls', (f) => f.tag('pearls')], ['short', (f) => f.len <= .3], ['full', (f) => f.full >= .85], ['even', (f) => f.seam === 2 && f.cut === 2], ['velvet', (f) => f.family === 'velvet'],
  ['chiffon', (f) => f.family === 'chiffon'], ['lace', (f) => f.tag('lace')], ['any', () => true],
];
/** Первая строка письма: клиентка client о прошлом платье. last = { client, facts }, no — номер выпуска, taken — темы, занятые соседним письмом. → { ru, en, topic } */
export function remark(client, last, no = 1, taken = []) {
  const R = REMARKS[client] || REMARKS.iris, topic = last.client === client ? 'mine' : TOPICS.find(([id, on]) => !taken.includes(id) && on(last.facts))?.[0] || 'any', L = R[topic], [ru, en] = L[no % L.length];
  return { ru, en, topic };
}
/** Почта на утро: orders — core.letters(save), grade — core.handsGrade. Первая строка каждого письма — о последнем сданном платье; двум письмам разом один повод не достаётся.
 *  → [{ order, note: { ru, en } | null }], note пуст, пока ни одного платья не сдано. */
export function post(orders, album, no, grade) {
  const a = album.filter((x) => x.dress).at(-1), taken = [];
  return orders.map((order) => {
    if (!a) return { order, note: null };
    if (a.order === 'roses' && order.note) return { order, note: order.note };
    const was = byId(ORDERS, a.order) || { id: a.order, client: a.client, scene: a.scene }, hand = (k) => grade(k, a.dress.craft?.[k] ?? .7);
    const { ru, en, topic } = remark(order.client, { client: a.client, facts: facts(was, a.dress, { seam: hand('seam'), cut: hand('cut'), turn: a.turn }, album) }, no, taken); taken.push(topic); return { order, note: { ru, en } };
  });
}

/** Показ ателье: заголовок афиши и полосы наутро, по итогу и по очереди показов. */
export const SHOW = {
  top: [
    [{ ru: 'Зал встал и не сел', en: 'The House Rose and Stayed Up' }, { ru: 'Стулья вынесли за ненадобностью.', en: 'The chairs were taken away. Nobody needed them.' }],
    [{ ru: 'Мода сменилась в 20:40', en: 'Fashion Changed at 8:40 PM' }, { ru: 'На третьем выходе. Часы подтверждают.', en: 'During the third exit. The clock confirms it.' }],
    [{ ru: 'Показ закончился. Город — нет', en: 'The Show Is Over. The Town Is Not' }, { ru: 'Гуляют до сих пор. В том, что увидели.', en: 'They are still out there. Dressed accordingly.' }],
  ],
  fine: [
    [{ ru: 'Зал хлопал. Потом спорил', en: 'They Clapped. Then They Argued' }, { ru: 'Какое из трёх лучше, решали до утра.', en: 'The best of the three was settled by dawn. Almost.' }],
    [{ ru: 'Показ прошёл. Подолы остались', en: 'The Show Has Passed. The Hems Remain' }, { ru: 'В памяти, на снимках и на люстре.', en: 'In memory, in photographs and on the chandelier.' }],
  ],
  odd: [
    [{ ru: 'Показ не поняли. Зато запомнили', en: 'Nobody Understood the Show' }, { ru: 'К пятнице так оденутся все.', en: 'By Friday they will all dress like that.' }],
    [{ ru: 'Критики попросили воды', en: 'Critics Ask for Water' }, { ru: 'Показ продолжался. Критики — нет.', en: 'The show went on. The critics did not.' }],
  ],
};
/** Что вытворила каждая: платье в точку — и мимо. */
export const EXITS = {
  iris:  [[['Айрис помахала залу. Зал помахал в ответ. Дважды.', 'Iris waved at the hall. The hall waved back. Twice.'], ['Айрис раздала первому ряду фиалки. Второй ряд пересел.', 'Iris gave violets to the front row. The second row moved up.']],
    [['Айрис свернула не туда. Вышло ещё лучше.', 'Iris took a wrong turn. It went even better.']]],
  yuna:  [[['Юна вышла точно в такт. Дирижёр конспектировал.', 'Yuna walked exactly on the beat. The conductor took notes.'], ['Юна сделала сорок шагов. Все — четвертями.', 'Yuna took forty steps. All of them quarter notes.']],
    [['Юна пришла на два такта раньше. Оркестр извинился.', 'Yuna was two bars early. The band apologised.']]],
  amara: [[['Амара не спешила. Время подождало.', 'Amara did not hurry. Time waited.'], ['Амара дошла до края. Край подвинулся.', 'Amara reached the edge. The edge moved.']],
    [['Амара остановилась и посмотрела на критика. Критик ушёл.', 'Amara stopped and looked at a critic. The critic left.']]],
};
/** Полоса о показе. show = { n, exits, dresses, got, total }, no — номер выпуска. → то же, что gazette(): { paper, no, head, sub, notes: [2], mood } */
export function showPage({ n = 0, exits, dresses, got, total }, no = 1) {
  const mood = total >= .8 ? 'top' : total >= .5 ? 'fine' : 'odd', [head, sub] = SHOW[mood][n % SHOW[mood].length], order = [0, 1, 2].sort((a, b) => got[b] - got[a]), cloth = dresses.map((d) => d.fabric.skirt);
  const say = (i, k) => { const L = EXITS[exits[i].client][got[i] >= .5 ? 0 : 1], [ru, en] = L[(n + k) % L.length]; return { ru, en }; }, notes = [say(order[0], 0)];
  notes.push(cloth.every((c) => c === cloth[0]) ? { ru: 'Три выхода, одна ткань. Это называется «коллекция».', en: 'Three exits, one cloth. It is called a collection.' } : say(order[2], 0));
  return { paper: PAPER, no, head, sub, notes, mood };
}
