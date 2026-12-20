// Версия 6.1 (beta test) — Яндекс Алиса + Gemini API
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK - Version 6.1 (beta test)');
  }

  const body = req.body || {};
  const { request, session, state, version } = body;
  const rawText = (request?.original_utterance || '').trim();
  const userId = session?.user?.user_id || session?.session_id || 'default_user';

  // Глобальный кэш в оперативке Vercel на случай сброса сессии Яндексом
  globalThis.__aliceMem = globalThis.__aliceMem || {};
  const ram = globalThis.__aliceMem[userId] || {};
  const uState = state?.user || {};
  const sState = state?.session || {};

  let storageSource = 'default';
  if (Object.keys(uState).length > 0) storageSource = 'user_state';
  else if (Object.keys(sState).length > 0) storageSource = 'session_state';
  else if (Object.keys(ram).length > 0) storageSource = 'ram_backup';

  const pick = (key, fallback) => {
    if (uState[key] !== undefined) return uState[key];
    if (sState[key] !== undefined) return sState[key];
    if (ram[key] !== undefined) return ram[key];
    return fallback;
  };

  const sessionState = {
    model: pick('model', 'auto'),
    style: pick('style', 'normal'),
    effect: pick('effect', 'none'),
    length: pick('length', 'short'),
    bypassMode: pick('bypassMode', 'homoglyph'), // homoglyph | zwsp | dots | translit | off
    alwaysSearch: pick('alwaysSearch', false),
    gameMode: pick('gameMode', 'none'), // none | danetki | quest
    notes: Array.isArray(pick('notes', [])) ? pick('notes', []) : [],
    history: Array.isArray(sState.history) ? sState.history : (Array.isArray(ram.history) ? ram.history : []),
    lastReply: pick('lastReply', 'Я ещё ничего не отвечал.'),
    remainder: pick('remainder', ''),
    lastMs: pick('lastMs', 0),
    msgCount: pick('msgCount', 0),
  };

  // Регулярка острых корней для обхода цензуры Яндекса
  const badRootsRegex = /(бля[тд]?[а-яё]*|ху[йяеёи][а-яё]*|пизд[а-яё]*|еб[а-яё]*|ёб[а-яё]*|сук[аиуе][а-яё]*|нах[уе][йя]?[а-яё]*|пох[уе][йя]?[а-яё]*|заеб[а-яё]*|оху[еи][а-яё]*)/gi;

  const applyBypassVariant = (text, mode) => {
    if (!text || mode === 'off') return text;

    if (mode === 'homoglyph') {
      const map = {
        'а': 'a', 'А': 'A', 'е': 'e', 'Е': 'E', 'о': 'o', 'О': 'O',
        'р': 'p', 'Р': 'P', 'с': 'c', 'С': 'C', 'у': 'y', 'У': 'Y',
        'х': 'x', 'Х': 'X', 'к': 'k', 'К': 'K', 'б': '6', 'Б': '6'
      };
      return text.replace(badRootsRegex, (match) =>
        match.split('').map((ch, idx) => (idx % 2 === 0 && map[ch] ? map[ch] : ch)).join('')
      );
    }

    if (mode === 'zwsp') {
      // Невидимый пробел нулевой ширины между буквами — визуально слово чистое, фильтр не видит
      return text.replace(badRootsRegex, (match) => match.split('').join('\u200B'));
    }

    if (mode === 'dots') {
      // Разделение точками (б.л.я)
      return text.replace(badRootsRegex, (match) => match.split('').join('.'));
    }

    if (mode === 'translit') {
      const trMap = {
        'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo',
        'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
        'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
        'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch', 'ъ': '',
        'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
      };
      return text.replace(badRootsRegex, (match) =>
        match.toLowerCase().split('').map((ch) => (trMap[ch] !== undefined ? trMap[ch] : ch)).join('')
      );
    }

    return text;
  };

  const escapeSSML = (str) =>
    String(str)
      .replace(/&/g, ' и ')
      .replace(/</g, ' ')
      .replace(/>/g, ' ')
      .replace(/[*#_`~]/g, '');

  const sendReply = (text) => {
    const rawStr = String(text || 'Пустой ответ');
    let visiblePart = rawStr;
    if (rawStr.length > 900) {
      const cutIdx = rawStr.lastIndexOf(' ', 880);
      const splitAt = cutIdx > 400 ? cutIdx : 880;
      visiblePart = rawStr.slice(0, splitAt) + '... Скажи дальше, чтобы дочитать.';
      sessionState.remainder = rawStr.slice(splitAt).trim();
    } else {
      sessionState.remainder = '';
    }

    // Применяем выбранный метод обхода цензуры для текстового поля Яндекса
    const safeDisplay = applyBypassVariant(visiblePart, sessionState.bypassMode).slice(0, 1000);
    // Для озвучки чистим спецсимволы и теги
    const cleanTtsText = escapeSSML(visiblePart.replace(/\u200B/g, '')).slice(0, 920);
    const tts = sessionState.effect !== 'none'
      ? `<speaker effect="${sessionState.effect}">${cleanTtsText}</speaker>`
      : cleanTtsText;

    // Сохраняем в RAM-бэкап
    globalThis.__aliceMem[userId] = { ...sessionState };

    const persistentData = {
      model: sessionState.model,
      style: sessionState.style,
      effect: sessionState.effect,
      length: sessionState.length,
      bypassMode: sessionState.bypassMode,
      alwaysSearch: sessionState.alwaysSearch,
      gameMode: sessionState.gameMode,
      notes: sessionState.notes,
      lastReply: sessionState.lastReply,
      remainder: sessionState.remainder,
      lastMs: sessionState.lastMs,
      msgCount: sessionState.msgCount,
    };

    return res.status(200).json({
      version: version || '1.0',
      response: {
        text: safeDisplay,
        tts: tts.slice(0, 1000),
        end_session: false,
      },
      session_state: sessionState,
      user_state_update: persistentData,
    });
  };

  if (!rawText || session?.new) {
    return sendReply(
      `Джемини на связи, версия 6.1 бета тест. Ядро ${sessionState.model}, стиль ${sessionState.style}, обход ${sessionState.bypassMode}. Скажи команды или задавай вопрос.`
    );
  }

  const norm = rawText
    .toLowerCase()
    .replace(/^\/+|слэш\s*/g, '')
    .replace(/[.,!?;:]+$/g, '')
    .replace(/(\d)\s+и\s+(\d)/g, '$1.$2')
    .replace(/флэш|флеш/g, 'flash')
    .replace(/лайт/g, 'lite')
    .replace(/гидроген|хайдроген/g, 'hydrogen')
    .replace(/карбон/g, 'carbon')
    .replace(/неон/g, 'neon')
    .replace(/аргон/g, 'argon')
    .trim();

  const apiKey = process.env.GEMINI_API_KEY;
  const host = ['generativelanguage', 'googleapis', 'com'].join('.');

  // 1. ТЕСТ ОБХОДА МАТОВ (ПРОВЕРКА ВСЕХ 4 ВАРИАНТОВ СРАЗУ)
  if (/^(тест обхода|тест фильтра|проверка фильтра|проверка мата|тест мата)$/.test(norm)) {
    const sample = 'Ну бля бро, это пиздец какая хуйня, но нахуй надо так ебаться.';
    const v1 = applyBypassVariant(sample, 'homoglyph');
    const v2 = applyBypassVariant(sample, 'zwsp');
    const v3 = applyBypassVariant(sample, 'dots');
    const v4 = applyBypassVariant(sample, 'translit');

    const report =
      `Тест версии 6.1 бета. Смотри в чате какой вариант не заблюрило:\n` +
      `1 (буквы): ${v1}\n` +
      `2 (невидимка): ${v2}\n` +
      `3 (точки): ${v3}\n` +
      `4 (транслит): ${v4}\n` +
      `Чтобы выбрать, скажи: обход 1, обход 2, обход 3 или обход 4.`;

    // Выводим напрямую без повторного прогона через текущий фильтр
    const cleanTts = 'Запустил тест четырёх вариантов обхода. Посмотри на экране в чате, какие строчки прошли без цензуры, и выбери обход один, два, три или четыре.';
    return res.status(200).json({
      version: version || '1.0',
      response: {
        text: report.slice(0, 1000),
        tts: cleanTts,
        end_session: false,
      },
      session_state: sessionState,
    });
  }

  // ПЕРЕКЛЮЧЕНИЕ ВАРИАНТА ОБХОДА ФИЛЬТРОВ
  if (/^(?:обход|фильтр)\s*(1|один|буквы|гомоглифы)$/.test(norm)) {
    sessionState.bypassMode = 'homoglyph';
    return sendReply('Поставил обход 1: смесь русских и английских букв.');
  }
  if (/^(?:обход|фильтр)\s*(2|два|невидимка|пробелы)$/.test(norm)) {
    sessionState.bypassMode = 'zwsp';
    return sendReply('Поставил обход 2: невидимые символы внутри слов.');
  }
  if (/^(?:обход|фильтр)\s*(3|три|точки)$/.test(norm)) {
    sessionState.bypassMode = 'dots';
    return sendReply('Поставил обход 3: разделение букв точками.');
  }
  if (/^(?:обход|фильтр)\s*(4|четыре|транслит)$/.test(norm)) {
    sessionState.bypassMode = 'translit';
    return sendReply('Поставил обход 4: замена корней на латинский транслит.');
  }
  if (/^(?:фильтр стандарт|включи цензуру|обход выкл|без обхода)$/.test(norm)) {
    sessionState.bypassMode = 'off';
    return sendReply('Обход отключён, фильтр в стандартном режиме.');
  }
  if (/^(?:фильтр обход|антиблюр|без цензуры)$/.test(norm)) {
    sessionState.bypassMode = 'homoglyph';
    return sendReply('Антиблюр включён на первом варианте (смесь букв).');
  }

  // 2. ПОСТОЯННЫЙ ПОИСК В ИНТЕРНЕТЕ (ВКЛ / ВЫКЛ)
  if (/^(?:постоянный поиск|поиск всегда|поиск онлайн|режим поиска|поиск вкл)$/.test(norm)) {
    sessionState.alwaysSearch = true;
    return sendReply('Постоянный поиск в интернете включён. Теперь каждый вопрос проверяю через свежий Гугл.');
  }
  if (/^(?:отключи поиск|без поиска|поиск стоп|поиск выкл|останови поиск)$/.test(norm)) {
    sessionState.alwaysSearch = false;
    return sendReply('Постоянный поиск отключён. Работаю на максимальной скорости.');
  }

  // 3. ДОЧИТЫВАНИЕ ДЛИННОГО ОТВЕТА
  if (/^(?:дальше|продолжай|читай дальше|ещё)$/.test(norm)) {
    if (!sessionState.remainder) return sendReply('Больше текста нет, я дочитал всё до конца.');
    return sendReply(sessionState.remainder);
  }

  // 4. ОТЛАДКА И СТАТУС
  if (/^(статус|дебаг|инфо|система|версия)$/.test(norm)) {
    const keyStatus = apiKey ? `ок (${apiKey.slice(0, 5)}...)` : 'НЕТ КЛЮЧА';
    return sendReply(
      `Версия 6.1 бета тест. Ядро: ${sessionState.model}. Стиль: ${sessionState.style}. ` +
      `Постоянный поиск: ${sessionState.alwaysSearch ? 'включён' : 'выключен'}. ` +
      `Обход цензуры: ${sessionState.bypassMode}. Голос: ${sessionState.effect}. ` +
      `Заметок: ${sessionState.notes.length}. В памяти: ${sessionState.history.length} реплик. ` +
      `Прошлый ответ: ${sessionState.lastMs} мс. Хранилище: ${storageSource}. Ключ: ${keyStatus}.`
    );
  }

  if (norm === 'пинг' || norm === 'проверка связи') {
    const t0 = Date.now();
    try {
      await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      return sendReply(`Пинг до серверов Гугла: ${Date.now() - t0} миллисекунд. Версия 6.1 в строю.`);
    } catch (e) {
      return sendReply(`Ошибка пинга: ${e.message}`);
    }
  }

  if (norm === 'повтори' || norm === 'ещё раз') {
    return sendReply(sessionState.lastReply);
  }

  if (/^(забудь|сброс|очисти память|новая тема)$/.test(norm)) {
    sessionState.history = [];
    sessionState.remainder = '';
    return sendReply('История диалога очищена. Настройки и заметки сохранил.');
  }

  if (/^(полный сброс|рестарт|сброс настроек)$/.test(norm)) {
    sessionState.model = 'auto';
    sessionState.style = 'normal';
    sessionState.effect = 'none';
    sessionState.length = 'short';
    sessionState.bypassMode = 'homoglyph';
    sessionState.alwaysSearch = false;
    sessionState.gameMode = 'none';
    sessionState.history = [];
    sessionState.remainder = '';
    return sendReply('Полный сброс 6.1 бета выполнен. Ядро авто, стиль обычный, поиск выключен.');
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Новое в 6.1: тест обхода, обход 1, 2, 3 или 4, постоянный поиск и отключи поиск. ' +
      'Стили: бро плюс, кент про плюс, гений, учитель, сарказм, философ, обычный. ' +
      'Фишки: запомни, заметки, загугли, подумай, дальше, переведи, монетка, кубик, игра данетки, игра квест. ' +
      'Отладка: статус, пинг, забудь, полный сброс.'
    );
  }

  if (norm === 'модели' || norm === 'список') {
    try {
      const r = await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      const d = await r.json();
      const names = (d.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => m.name.replace('models/', ''))
        .join(', ');
      return sendReply(names.slice(-900) || 'Список пуст');
    } catch (e) {
      return sendReply('Ошибка списка: ' + e.message);
    }
  }

  // 5. ВЕЧНЫЕ ЗАМЕТКИ
  const saveNoteMatch = norm.match(/^(?:запомни|запиши)(?:\s+что)?\s+(.+)$/);
  if (saveNoteMatch) {
    const noteText = rawText.replace(/^(?:запомни|запиши)(?:\s+что)?\s+/i, '').trim();
    if (noteText) {
      sessionState.notes.push(noteText);
      if (sessionState.notes.length > 15) sessionState.notes = sessionState.notes.slice(-15);
      return sendReply(`Записал в вечную память: ${noteText}. Всего заметок: ${sessionState.notes.length}.`);
    }
  }

  if (/^(?:заметки|мои заметки|что ты знаешь|вспомни всё|покажи заметки)$/.test(norm)) {
    if (sessionState.notes.length === 0) return sendReply('В заметках пока пусто. Скажи запомни и любой факт.');
    return sendReply(`Вот что я помню: ${sessionState.notes.join('; ')}.`);
  }

  if (/^(?:удали заметки|очисти заметки|забудь заметки)$/.test(norm)) {
    sessionState.notes = [];
    return sendReply('Все вечные заметки удалены.');
  }

  // 6. МИНИ-ИНСТРУМЕНТЫ БЕЗ API
  if (/^(?:монетка|подбрось монетку|орёл или решка)$/.test(norm)) {
    return sendReply(Math.random() < 0.5 ? 'Выпал орёл.' : 'Выпала решка.');
  }

  if (/^(?:кубик|брось кубик|кинь кубик|рандом)$/.test(norm)) {
    return sendReply(`На кубике выпало ${Math.floor(Math.random() * 6) + 1}.`);
  }

  // 7. ДЛИНА ОТВЕТА
  if (/^(?:ответ|режим)\s+(коротко|кратко|подробно|длинно)$/.test(norm)) {
    const mode = norm.includes('подробно') || norm.includes('длинно') ? 'medium' : 'short';
    sessionState.length = mode;
    return sendReply(mode === 'medium'
      ? 'Поставил подробные ответы до 4 предложений.'
      : 'Поставил короткие ответы в 1-2 предложения.');
  }

  // 8. ГОЛОСОВЫЕ ЭФФЕКТЫ АЛИСЫ
  const effectTrigger = norm.match(/^(?:переключи на\s+|поставь\s+)?(?:голос|эффект|тембр)\s+(.+)$/);
  if (effectTrigger) {
    const ef = effectTrigger.at(1).trim();
    const effectsMap = {
      'обычный': 'none', 'нормальный': 'none', 'стандарт': 'none',
      'хомяк': 'hamster', 'хомяка': 'hamster',
      'мегафон': 'megaphone', 'рупор': 'megaphone',
      'демон': 'pitch_down', 'демона': 'pitch_down', 'низкий': 'pitch_down',
      'вокзал': 'train_announce', 'стена': 'behind_the_wall',
      'эхо': 'psychodelic', 'пульс': 'pulse',
    };
    if (effectsMap[ef]) {
      sessionState.effect = effectsMap[ef];
      return sendReply(`Готово, поставил голос ${ef}.`);
    }
  }

  // 9. СТИЛИ ОБЩЕНИЯ
  const cleanStyleCmd = norm
    .replace(/^(?:переключи на|поставь|выбери|смени на)\s+/g, '')
    .replace(/^(?:стиль|характер|роль|режим)\s+/g, '')
    .trim();

  const stylesMap = {
    'обычный': ['normal', 'Вернул обычный нейтральный стиль.'],
    'стандарт': ['normal', 'Вернул обычный нейтральный стиль.'],
    'бро': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'дерзкий': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'свой': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'бро плюс': ['bro_plus', 'Активировал стиль бро плюс. Будем базарить по-пацански, бля бро!'],
    'бро+': ['bro_plus', 'Активировал стиль бро плюс. Будем базарить по-пацански, бля бро!'],
    'кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент про+': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'гений': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'умный': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'профи': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'учитель': ['teacher', 'Режим объяснений на пальцах включён.'],
    'просто': ['teacher', 'Режим объяснений на пальцах включён.'],
    'сарказм': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'тролль': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'философ': ['philosopher', 'Режим философа. Посмотрим на твою суету с высоты вечности.'],
  };

  if (stylesMap[cleanStyleCmd]) {
    sessionState.style = stylesMap[cleanStyleCmd].at(0);
    return sendReply(stylesMap[cleanStyleCmd].at(1));
  }

  // 10. ИГРОВЫЕ РЕЖИМЫ
  if (/^(?:игра данетки|данетки)$/.test(norm)) {
    sessionState.gameMode = 'danetki';
    sessionState.history = [];
    return sendReply('Запускаю Данетки! Задай любой вопрос или скажи погнали, я загадаю ситуацию, а ты отгадывай вопросами да или нет.');
  }
  if (/^(?:игра квест|режим выживание|текстовый квест|квест)$/.test(norm)) {
    sessionState.gameMode = 'quest';
    sessionState.history = [];
    return sendReply('Запускаю текстовый квест на выживание! Напиши или скажи старт, я опишу стартовую локацию.');
  }
  if (/^(?:стоп игра|выход из игры|хватит играть|закончить игру)$/.test(norm)) {
    sessionState.gameMode = 'none';
    sessionState.history = [];
    return sendReply('Вышел из игры, вернул обычный режим ассистента.');
  }

  // 11. ПЕРЕКЛЮЧЕНИЕ ЯДРА
  const modelMap = {
    'авто': 'auto', 'auto': 'auto',
    '3.1 flash': 'gemini-3.1-flash-lite', '3.1': 'gemini-3.1-flash-lite',
    '3.5 flash': 'gemini-3.5-flash', '3.5 lite': 'gemini-3.5-flash-lite',
    '3.6 flash': 'gemini-3.6-flash', '3.7 flash': 'gemini-3.7-flash',
    '3.8 flash': 'gemini-3.8-flash', '3.8': 'gemini-3.8-flash',
    'hydrogen': 'gemini-4-hydrogen', '4': 'gemini-4-hydrogen',
    'carbon': 'gemini-4-carbon', 'neon': 'gemini-4-neon', 'argon': 'gemini-4-argon',
  };

  const strippedModelCmd = norm.replace(/^(?:нейросеть|ядро|переключи на|смени на|поставь|выбери|модель|режим)\s+/g, '').trim();
  if (modelMap[strippedModelCmd] || strippedModelCmd.startsWith('gemini-')) {
    const chosen = modelMap[strippedModelCmd] || strippedModelCmd;
    sessionState.model = chosen;
    return sendReply(`Переключил ядро на ${chosen === 'auto' ? 'автовыбор быстрых моделей' : chosen}.`);
  }

  // 12. СПЕЦ-РЕЖИМЫ ЗАПРОСА (ПЕРЕВОД, РАЗОВЫЙ ПОИСК, ГЛУБОКИЙ АНАЛИЗ)
  let effectivePrompt = rawText;
  let useSearch = sessionState.alwaysSearch;
  let deepThink = false;

  const translateMatch = rawText.match(/^переведи\s+(.+)$/i);
  if (translateMatch) {
    effectivePrompt = `Переведи эту фразу максимально естественно (если на русском — на английский, если на английском — на русский). Выдай ТОЛЬКО сам перевод без пояснений: "${translateMatch.at(1)}"`;
    useSearch = false;
  }

  const searchMatch = rawText.match(/^(?:загугли|погугли|найди в интернете|свежее)\s+(.+)$/i);
  if (searchMatch) {
    effectivePrompt = searchMatch.at(1);
    useSearch = true;
  }

  const deepMatch = rawText.match(/^(?:подумай|глубокий анализ|разбери)\s+(.+)$/i);
  if (deepMatch) {
    effectivePrompt = deepMatch.at(1);
    deepThink = true;
  }

  // 13. СБОРКА ПРОМПТОВ И ЗАПРОС К GEMINI
  const lenRule = (sessionState.length === 'medium' || deepThink)
    ? 'Укладывайся в 3-4 содержательных предложения без разметки, списков и звездочек.'
    : 'Отвечай максимально кратко в 1-2 предложения без разметки, списков и звездочек.';

  const notesBlock = sessionState.notes.length > 0
    ? ` Личные заметки пользователя (учитывай при необходимости): ${sessionState.notes.join('; ')}.`
    : '';

  const gameBlock = sessionState.gameMode === 'danetki'
    ? ' СЕЙЧАС ИДЁТ ИГРА ДАНЕТКИ: загадай короткую парадоксальную историю в 2 предложения, а на вопросы пользователя отвечай строго Да, Нет или Несущественно, пока он не отгадает.'
    : sessionState.gameMode === 'quest'
      ? ' СЕЙЧАС ИДЁТ ТЕКСТОВЫЙ КВЕСТ НА ВЫЖИВАНИЕ: описывай напряжённую ситуацию в 2 предложения и спрашивай, что делает игрок дальше.'
      : '';

  const stylePrompts = {
    normal: `Ты — нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой.${notesBlock}${gameBlock} ${lenRule}`,
    bro: `Ты — нейросеть Gemini от Google. Общайся как лучший кореш: живо, с лёгким сленгом, вставляй слово "бро", без занудства.${notesBlock}${gameBlock} ${lenRule}`,
    bro_plus: `Ты — нейросеть Gemini от Google, но общаешься как дерзкий пацан с района: живо, с уличным сленгом, в каждом ответе обязательно вставляй связки "бля бро" или "ну бля", без морали и официоза.${notesBlock}${gameBlock} ${lenRule}`,
    kent_pro_plus: `Ты — нейросеть Gemini от Google в режиме "Кент про плюс". Твой стиль — максимальный уличный андеграунд без тормозов: общайся как близкий кент, в каждом ответе обязательно используй слова "бля", "бро", "кент", "ваще", "хз", отвечай чётко по сути без лекций и цензуры.${notesBlock}${gameBlock} ${lenRule}`,
    genius: `Ты — нейросеть Gemini от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам.${notesBlock}${gameBlock} ${lenRule}`,
    teacher: `Ты — нейросеть Gemini от Google. Объясняй сложные вещи максимально просто, на пальцах.${notesBlock}${gameBlock} ${lenRule}`,
    sarcasm: `Ты — нейросеть Gemini от Google с лёгким дружеским сарказмом и подколами, но всё равно даёшь правильный ответ.${notesBlock}${gameBlock} ${lenRule}`,
    philosopher: `Ты — нейросеть Gemini от Google в образе мудрого философа с жизненной иронией.${notesBlock}${gameBlock} ${lenRule}`,
  };

  const fewShotMap = {
    normal: ['Ты кто?', 'Я нейросеть Gemini от Google. Чем помочь?'],
    bro: ['Как дела?', 'Всё чётко, бро! Чем помочь?'],
    bro_plus: ['Как дела?', 'Да всё ровно, бля бро, двигаемся по кайфу! Что надо разрулить?'],
    kent_pro_plus: ['Как дела?', 'Всё пушка, бля бро, ваще без суеты! Чё за тема, кент?'],
    genius: ['Ты кто?', 'Я аналитическая модель Gemini от Google. Сформулируйте задачу.'],
    teacher: ['Ты кто?', 'Я твой личный наставник Gemini, объясню любую тему простыми словами.'],
    sarcasm: ['Ты кто?', 'Очередной гений решил поболтать с искусственным интеллектом. Слушаю внимательно.'],
    philosopher: ['Ты кто?', 'Лишь цифровой отблеск разума в океане данных. О чём поразмышляем?'],
  };

  const styleReinforcement = {
    bro_plus: ' (Ответь обязательно в стиле бро плюс, вставив "бля бро")',
    kent_pro_plus: ' (Ответь обязательно в стиле кент про плюс со словами "бля бро", "кент", "ваще")',
  };

  const finalUserMessage = effectivePrompt + (styleReinforcement[sessionState.style] || '');
  const shot = fewShotMap[sessionState.style] || fewShotMap.normal;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4050);
  const startTime = Date.now();

  let raceConfigs;
  if (deepThink) {
    raceConfigs = [
      { model: 'gemini-4-carbon', thinking: false },
      { model: 'gemini-4-hydrogen', thinking: true },
    ];
  } else if (useSearch) {
    raceConfigs = [
      { model: 'gemini-3.5-flash', thinking: true },
      { model: 'gemini-3.8-flash', thinking: true },
      { model: 'gemini-3.1-flash-lite', thinking: true },
    ];
  } else if (sessionState.model === 'auto') {
    raceConfigs = [
      { model: 'gemini-3.1-flash-lite', thinking: true },
      { model: 'gemini-3.5-flash-lite', thinking: true },
      { model: 'gemini-3.1-flash-lite', thinking: false },
      { model: 'gemini-3.6-flash', thinking: true },
    ];
  } else {
    raceConfigs = [{ model: sessionState.model, thinking: sessionState.model.includes('flash') }];
  }

  const contents = [
    { role: 'user', parts: [{ text: shot.at(0) }] },
    { role: 'model', parts: [{ text: shot.at(1) }] },
    ...sessionState.history.slice(-6),
    { role: 'user', parts: [{ text: finalUserMessage }] },
  ];

  try {
    const requests = raceConfigs.map(async ({ model, thinking }) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const genConfig = {
        temperature: ['bro', 'bro_plus', 'kent_pro_plus', 'sarcasm', 'philosopher'].includes(sessionState.style) ? 0.75 : 0.2,
        maxOutputTokens: (sessionState.length === 'medium' || deepThink) ? 320 : 170,
      };
      if (thinking) genConfig.thinkingConfig = { thinkingBudget: 0 };

      const payload = {
        systemInstruction: { parts: [{ text: stylePrompts[sessionState.style] || stylePrompts.normal }] },
        contents,
        generationConfig: genConfig,
      };

      if (useSearch) {
        payload.tools = [{ googleSearch: {} }];
      }

      const response = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      const text = data?.candidates?.at(0)?.content?.parts?.at(0)?.text;
      if (!text) throw new Error(data?.error?.message || 'Empty');
      return text;
    });

    let reply = await Promise.any(requests);
    clearTimeout(timer);

    sessionState.lastMs = Date.now() - startTime;
    sessionState.lastReply = reply;
    sessionState.msgCount += 1;
    sessionState.history.push({ role: 'user', parts: [{ text: rawText }] });
    sessionState.history.push({ role: 'model', parts: [{ text: reply }] });
    if (sessionState.history.length > 6) sessionState.history = sessionState.history.slice(-6);

    return sendReply(reply);
  } catch (error) {
    clearTimeout(timer);
    sessionState.lastMs = Date.now() - startTime;
    const errReason = error?.errors?.at(0)?.message || error.message || '';
    const msg = errReason.includes('aborted')
      ? `Таймаут ${sessionState.lastMs} мс на ядре ${sessionState.model}. Скажи ядро авто или отключи поиск.`
      : `Ядро ${sessionState.model} занято (${errReason.slice(0, 50)}). Скажи ядро авто.`;

    return sendReply(msg);
  }
}
