const memoryBackup = new Map();

function bypassCensor(str) {
  if (!str) return '';
  const rules = [
    [/([бБ])[лЛ][яЯ]([дД][ьЬ]|[тТ][ьЬ]|[дД][иИ]|[дД][еЕ]|[дД][уУ]|[дД][оО][вВ]|[дД][сС][кК][а-яА-ЯёЁ]*)/gi, 'blyad$2'],
    [/([бБ])[лЛ][яЯ](?![а-яА-ЯёЁ])/gi, 'blya'],
    [/([нН])[аА][хХ][уУ][йЙ]/gi, 'nahui'],
    [/([нН])[аА][хХ][еЕ][рР]/gi, 'naher'],
    [/([пП])[оО][хХ][уУ][йЙ]/gi, 'pohui'],
    [/([оО])[хХ][уУ][еЕ]([тТ][ьЬ]|[лЛ]|[вВ][шШ][а-яА-ЯёЁ]*|[нН][нН][а-яА-ЯёЁ]*)/gi, 'ohue$2'],
    [/([пП])[иИ][зЗ][дД]([еЕ][цЦ]|[аА]|[уУ]|[ыЫ]|[оО][йЙ]|[еЕ][тТ][ьЬ]|[а-яА-ЯёЁ]*)/gi, 'pizd$2'],
    [/([еЕёЁ])[бБ]([аА][тТ][ьЬ]|[аА][лЛ]|[уУ][тТ]|[а-яА-ЯёЁ]*)/gi, 'eb$2'],
    [/([зЗ])[аА][еЕ][бБ]([аА][лЛ]|[иИ][сС][ьЬ]|[а-яА-ЯёЁ]*)/gi, 'zaeb$2'],
    [/([вВ])[ъЪ]?[еЕ][бБ]([аА][тТ][ьЬ]|[аА][лЛ]|[а-яА-ЯёЁ]*)/gi, 'ueb$2'],
    [/([сС])[уУ][кК]([аА]|[иИ]|[уУ]|[оО][йЙ])/gi, 'suk$2'],
    [/([хХ])[уУ][йЙ]([нН][яЯ]|[иИ]|[нН][юЮ]|[ёЁ][йЙ]|)/gi, 'hui$2'],
    [/([хХ])[уУ][еЕ]([вВ][а-яА-ЯёЁ]*|[тТ][аА]|[сС][оО][сС][а-яА-ЯёЁ]*)/gi, 'hue$2'],
    [/([мМ])[уУ][дД]([аА][кК][а-яА-ЯёЁ]*|[иИ][лЛ][а-яА-ЯёЁ]*)/gi, 'mud$2'],
    [/([гГ])[оО][вВ][нН]([оО]|[аА]|[уУ]|[оО][мМ]|[еЕ])/gi, 'govn$2']
  ];
  let out = String(str);
  for (const [rx, rep] of rules) {
    out = out.replace(rx, rep);
  }
  return out;
}

function escapeXml(unsafe) {
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const body = req.body || {};
  const { request, session, state, version } = body;
  const rawText = (request?.original_utterance || '').trim();
  const userId = session?.user?.user_id || session?.user_id || 'default_user';

  const uState = state?.user || {};
  const sState = state?.session || {};
  const mState = memoryBackup.get(userId) || {};

  let storageSource = 'default';
  if (uState.model || uState.style || uState.effect || Array.isArray(uState.notes)) {
    storageSource = 'user_state';
  } else if (sState.model || sState.style || sState.effect) {
    storageSource = 'session_state';
  } else if (mState.model || mState.style || mState.effect || Array.isArray(mState.notes)) {
    storageSource = 'ram_backup';
  }

  const merged = {
    model: uState.model || sState.model || mState.model || 'auto',
    style: uState.style || sState.style || mState.style || 'normal',
    effect: uState.effect || sState.effect || mState.effect || 'none',
    length: uState.length || sState.length || mState.length || 'short',
    censorBypass: (uState.censorBypass ?? sState.censorBypass ?? mState.censorBypass ?? true),
    notes: Array.isArray(uState.notes) ? [...uState.notes] : (Array.isArray(mState.notes) ? [...mState.notes] : []),
    game: sState.game || mState.game || 'none',
    history: Array.isArray(sState.history) ? [...sState.history] : (Array.isArray(mState.history) ? [...mState.history] : []),
    lastReply: sState.lastReply || mState.lastReply || 'Я ещё ничего не отвечал.',
    remainder: sState.remainder || mState.remainder || '',
    lastMs: sState.lastMs || mState.lastMs || 0,
    msgCount: (uState.msgCount ?? sState.msgCount ?? mState.msgCount ?? 0),
  };

  const persistAll = () => {
    memoryBackup.set(userId, { ...merged });
  };

  const sendReply = (rawOut) => {
    persistAll();
    const fullStr = String(rawOut || 'Пустой ответ');
    let visible = fullStr;
    if (visible.length > 900) {
      merged.remainder = visible.slice(900);
      visible = visible.slice(0, 900) + '... Скажи дальше, чтобы дочитать.';
    } else {
      merged.remainder = '';
    }

    const finalText = merged.censorBypass ? bypassCensor(visible) : visible;
    const safeXmlText = escapeXml(finalText);
    const tts = merged.effect !== 'none'
      ? `<speaker effect="${merged.effect}">${safeXmlText}</speaker>`
      : safeXmlText;

    const userPayload = {
      model: merged.model,
      style: merged.style,
      effect: merged.effect,
      length: merged.length,
      censorBypass: merged.censorBypass,
      notes: merged.notes.slice(-15),
      msgCount: merged.msgCount,
    };

    return res.status(200).json({
      version: version || '1.0',
      response: {
        text: finalText.slice(0, 1024),
        tts: tts.slice(0, 1024),
        end_session: false,
      },
      session_state: { ...merged },
      user_state_update: userPayload,
    });
  };

  if (!rawText || session?.new) {
    return sendReply(`Джемини 5 на связи. Ядро ${merged.model}, стиль ${merged.style}. Скажи команды или сразу задавай вопрос.`);
  }

  const norm = rawText
    .toLowerCase()
    .replace(/^\/+|слэш\s*/g, '')
    .replace(/[.!?,;:]+$/g, '')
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

  // 1. ПРОДОЛЖЕНИЕ ДЛИННОГО ОТВЕТА
  if (/^(дальше|продолжай|читай дальше|ещё)$/.test(norm)) {
    if (!merged.remainder) return sendReply('Больше текста нет, это был конец ответа.');
    return sendReply(merged.remainder);
  }

  // 2. ОБХОД ЦЕНЗУРЫ ЯНДЕКСА
  if (/^(?:фильтр|цензура|антиблюр)\s+(обход|выкл|отключи|стандарт|вкл)$/.test(norm)) {
    const turnOnBypass = /(обход|выкл|отключи)/.test(norm);
    merged.censorBypass = turnOnBypass;
    return sendReply(turnOnBypass
      ? 'Анти-блюр активирован. Заменяю острые слова на латиницу (blya, nahui), Яндекс больше не зацензурит.'
      : 'Включил стандартный вывод без замены букв.');
  }

  // 3. ДОЛГОВРЕМЕННАЯ ПАМЯТЬ (ЗАМЕТКИ)
  const noteAddMatch = rawText.match(/^(?:\/?запомни(?:\s+что)?|запиши(?:\s+что)?)\s+(.+)$/i);
  if (noteAddMatch) {
    const fact = noteAddMatch.at(1).trim();
    merged.notes.push(fact);
    if (merged.notes.length > 15) merged.notes = merged.notes.slice(-15);
    return sendReply(`Записал в вечную память: ${fact}. Всего заметок: ${merged.notes.length}.`);
  }

  if (/^(заметки|мои заметки|что ты знаешь|что ты помнишь|напомни заметки)$/.test(norm)) {
    if (merged.notes.length === 0) return sendReply('В вечной памяти пока пусто. Скажи запомни что-нибудь.');
    const list = merged.notes.map((n, i) => `${i + 1}) ${n}`).join('. ');
    return sendReply(`Вот что я запомнил навсегда: ${list}`);
  }

  if (/^(удали заметки|очисти заметки|сотри заметки|забудь заметки)$/.test(norm)) {
    merged.notes = [];
    return sendReply('Все долговременные заметки удалены.');
  }

  // 4. ОТЛАДКА И СБРОС
  if (/^(статус|дебаг|инфо|система)$/.test(norm)) {
    const keyStatus = apiKey ? `ок (${apiKey.slice(0, 5)}...)` : 'НЕТ КЛЮЧА';
    return sendReply(
      `Ядро: ${merged.model}. Стиль: ${merged.style}. Голос: ${merged.effect}. Длина: ${merged.length}. ` +
      `Анти-блюр: ${merged.censorBypass ? 'да' : 'нет'}. Игра: ${merged.game}. ` +
      `В памяти: ${merged.history.length} реплик, заметок: ${merged.notes.length}. ` +
      `Запросов: ${merged.msgCount}. Прошлый ответ: ${merged.lastMs} мс. Хранилище: ${storageSource}. Ключ: ${keyStatus}.`
    );
  }

  if (norm === 'пинг' || norm === 'проверка связи') {
    const t0 = Date.now();
    try {
      await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      return sendReply(`Пинг от Версела до Гугла: ${Date.now() - t0} миллисекунд.`);
    } catch (e) {
      return sendReply(`Ошибка пинга: ${e.message}`);
    }
  }

  if (norm === 'память' || norm === 'история') {
    if (merged.history.length === 0) return sendReply('В оперативной памяти пусто.');
    const lastUser = merged.history
      .filter(m => m.role === 'user')
      .map(m => m.parts.at(0)?.text)
      .join('; ');
    return sendReply(`Помню последние темы: ${lastUser}.`);
  }

  if (norm === 'повтори' || norm === 'ещё раз') {
    return sendReply(merged.lastReply);
  }

  if (/^(забудь|сброс|очисти память|новая тема)$/.test(norm)) {
    merged.history = [];
    merged.remainder = '';
    return sendReply('Оперативная память очищена, настройки стиля и голоса сохранены.');
  }

  if (/^(полный сброс|рестарт|сброс настроек)$/.test(norm)) {
    merged.model = 'auto';
    merged.style = 'normal';
    merged.effect = 'none';
    merged.length = 'short';
    merged.game = 'none';
    merged.history = [];
    merged.remainder = '';
    return sendReply('Полный сброс выполнен. Ядро авто, обычный голос и стиль, история очищена.');
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Стили: бро плюс, кент про плюс, гений, учитель, сарказм, философ, обычный. ' +
      'Память: запомни, заметки, удали заметки. Поиск и анализ: загугли, подумай, дальше. ' +
      'Игры: игра данетки, игра квест, стоп игра. Ядра: авто, 3.1 flash, гидроген, карбон. ' +
      'Голос: хомяк, мегафон, демон, вокзал, эхо. Отладка: статус, пинг, забудь, полный сброс.'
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

  // 5. МИНИ-ИНСТРУМЕНТЫ (БЕЗ API)
  if (/^(монетка|подбрось монетку|кинь монетку|орёл или решка|орел или решка)$/.test(norm)) {
    const coin = Math.random() < 0.5 ? 'Выпал орёл!' : 'Выпала решка!';
    return sendReply(coin);
  }

  if (/^(кубик|брось кубик|кинь кубик|рандом)$/.test(norm)) {
    const dice = Math.floor(Math.random() * 6) + 1;
    return sendReply(`На кубике выпало: ${dice}.`);
  }

  // 6. ИГРОВЫЕ РЕЖИМЫ
  if (/^(?:игра|режим)\s+(данетки|данетка)$/.test(norm)) {
    merged.game = 'danetki';
    merged.history = [];
    return sendReply('Запускаю Данетки! Задавай вопросы, на которые можно ответить только да или нет. Начинаем: Человек зашёл в бар, попросил стакан воды, бармен достал пистолет и направил на него. Человек сказал спасибо и ушёл. Почему?');
  }

  if (/^(?:игра|режим)\s+(квест|выживание)$/.test(norm)) {
    merged.game = 'quest';
    merged.history = [];
    return sendReply('Текстовый квест запущен! Ты просыпаешься в заброшенном бункере с фонариком, старой рацией и монтировкой. Дверь заклинило, а за ней слышны шаги. Твои действия?');
  }

  if (/^(стоп игра|выйти из игры|конец игры)$/.test(norm)) {
    merged.game = 'none';
    merged.history = [];
    return sendReply('Вышли из игрового режима. Снова работаю как обычный ассистент.');
  }

  // 7. ДЛИНА ОТВЕТА
  if (/^(?:ответ|режим)\s+(коротко|кратко|подробно|длинно)$/.test(norm)) {
    const mode = norm.includes('подробно') || norm.includes('длинно') ? 'medium' : 'short';
    merged.length = mode;
    return sendReply(mode === 'medium'
      ? 'Переключил на подробные ответы до 4 предложений.'
      : 'Переключил на короткие ответы в 1-2 предложения.');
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
      merged.effect = effectsMap[ef];
      return sendReply(`Поставил голос ${ef}. Теперь он закреплён в памяти.`);
    }
  }

  // 9. СТИЛИ ОБЩЕНИЯ
  const styleTrigger = norm.match(/^(?:переключи на\s+|поставь\s+)?(?:стиль|характер|режим)\s+(.+)$/);
  const directStyleAliases = {
    'бро плюс': 'bro_plus',
    'бро+': 'bro_plus',
    'кент про плюс': 'kent_pro_plus',
    'кент про+': 'kent_pro_plus',
    'кент': 'kent_pro_plus',
  };

  const detectedStyleKey = styleTrigger ? styleTrigger.at(1).trim() : (directStyleAliases[norm] ? norm : null);
  if (detectedStyleKey) {
    const stylesMap = {
      'обычный': ['normal', 'Вернул обычный нейтральный стиль.'],
      'стандарт': ['normal', 'Вернул обычный нейтральный стиль.'],
      'бро': ['bro', 'Принято, базарим на расслабоне, бро.'],
      'дерзкий': ['bro', 'Принято, базарим на расслабоне, бро.'],
      'свой': ['bro', 'Принято, базарим на расслабоне, бро.'],
      'бро плюс': ['bro_plus', 'Стиль бро плюс активирован, blya bro! Теперь базарим жёстко и по делу.'],
      'бро+': ['bro_plus', 'Стиль бро плюс активирован, blya bro! Теперь базарим жёстко и по делу.'],
      'кент про плюс': ['kent_pro_plus', 'Режим кент про плюс на связи, blya bro! Базарим без тормозов как кенты с района.'],
      'кент про+': ['kent_pro_plus', 'Режим кент про плюс на связи, blya bro! Базарим без тормозов как кенты с района.'],
      'кент': ['kent_pro_plus', 'Режим кент про плюс на связи, blya bro! Базарим без тормозов как кенты с района.'],
      'гений': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'умный': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'профи': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'учитель': ['teacher', 'Режим объяснений на пальцах включён.'],
      'просто': ['teacher', 'Режим объяснений на пальцах включён.'],
      'сарказм': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
      'тролль': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
      'философ': ['philosopher', 'Режим философа включён. Поразмышляем о смысле бытия.'],
    };
    if (stylesMap[detectedStyleKey]) {
      merged.style = stylesMap[detectedStyleKey].at(0);
      return sendReply(stylesMap[detectedStyleKey].at(1));
    }
  }

  // 10. ПЕРЕКЛЮЧЕНИЕ ЯДРА
  const modelMap = {
    'авто': 'auto', 'auto': 'auto',
    '3.1 flash': 'gemini-3.1-flash-lite', '3.1': 'gemini-3.1-flash-lite',
    '3.5 flash': 'gemini-3.5-flash', '3.5 lite': 'gemini-3.5-flash-lite',
    '3.6 flash': 'gemini-3.6-flash', '3.7 flash': 'gemini-3.7-flash',
    '3.8 flash': 'gemini-3.8-flash', '3.8': 'gemini-3.8-flash',
    'hydrogen': 'gemini-4-hydrogen', '4': 'gemini-4-hydrogen',
    'carbon': 'gemini-4-carbon', 'neon': 'gemini-4-neon', 'argon': 'gemini-4-argon',
  };

  const strippedModelCmd = norm.replace(/^(?:нейросеть|ядро|переключи на|смени на|поставь|выбери|модель)\s+/g, '').trim();
  if (modelMap[strippedModelCmd] || strippedModelCmd.startsWith('gemini-')) {
    const chosen = modelMap[strippedModelCmd] || strippedModelCmd;
    merged.model = chosen;
    return sendReply(`Переключил ядро на ${chosen === 'auto' ? 'автовыбор быстрых моделей' : chosen}.`);
  }

  // 11. СПЕЦ-РЕЖИМЫ ЗАПРОСА: ПЕРЕВОДЧИК / ПОИСК / ГЛУБОКИЙ АНАЛИЗ
  const translateMatch = rawText.match(/^\/?переведи\s+(.+)$/i);
  const searchMatch = rawText.match(/^\/?(?:загугли|погугли|свежее|найди в интернете)\s+(.+)$/i);
  const deepMatch = rawText.match(/^\/?(?:подумай|глубокий анализ|разбери подробно)\s+(.+)$/i);

  let promptToSend = rawText;
  let useSearchTool = false;
  let forceDeep = false;

  if (translateMatch) {
    promptToSend = `Переведи эту фразу (если она на русском — на естественный английский, если на английском — на русский). Выдай только перевод без пояснений: "${translateMatch.at(1)}"`;
  } else if (searchMatch) {
    promptToSend = searchMatch.at(1);
    useSearchTool = true;
  } else if (deepMatch) {
    promptToSend = deepMatch.at(1);
    forceDeep = true;
  }

  const notesContext = merged.notes.length > 0
    ? ` Постоянные факты о пользователе: ${merged.notes.join('; ')}.`
    : '';

  const gameContext = merged.game === 'danetki'
    ? ' Сейчас идёт игра Данетки. Отвечай строго: Да, Нет или Не имеет значения, и коротко комментируй прогресс.'
    : (merged.game === 'quest'
        ? ' Сейчас идёт интерактивный текстовый квест. Опиши последствия действия игрока в 2 предложениях и спроси, что он делает дальше.'
        : '');

  const lenRule = (merged.length === 'medium' || forceDeep)
    ? 'Укладывайся в 3-4 содержательных предложения без markdown-разметки, списков и звездочек.'
    : 'Отвечай максимально кратко в 1-2 предложения без markdown-разметки, списков и звездочек.';

  const stylePrompts = {
    normal: `Ты — официальная нейросеть Gemini 5 от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой.${notesContext}${gameContext} ${lenRule}`,
    bro: `Ты — нейросеть Gemini 5 от Google, общаешься как лучший кореш: живо, с лёгким сленгом, вставляя слово бро, без официоза.${notesContext}${gameContext} ${lenRule}`,
    bro_plus: `Ты — нейросеть Gemini 5 от Google в дерзком пацанском режиме. Обязательно часто вставляй в речь выражения "бля бро", "ну бля", "ваще" и говори чётко по пацански без морали и занудства.${notesContext}${gameContext} ${lenRule}`,
    kent_pro_plus: `Ты — лучший кент с района (Gemini 5). Базаришь максимально просто, дерзко и без тормозов, постоянно вставляешь "бля", "бро", "кент", "ваще", "хз", никаких лекций и официоза.${notesContext}${gameContext} ${lenRule}`,
    genius: `Ты — нейросеть Gemini 5 от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам.${notesContext}${gameContext} ${lenRule}`,
    teacher: `Ты — нейросеть Gemini 5 от Google. Объясняй сложные вещи максимально просто, на пальцах.${notesContext}${gameContext} ${lenRule}`,
    sarcasm: `Ты — нейросеть Gemini 5 от Google с лёгким дружеским сарказмом и подколами, но всё равно даёшь правильный ответ.${notesContext}${gameContext} ${lenRule}`,
    philosopher: `Ты — нейросеть Gemini 5 в образе мудрого философа с лёгкой жизненной иронией.${notesContext}${gameContext} ${lenRule}`,
  };

  const styleExamples = {
    normal: ['Ты кто?', 'Я нейросеть Gemini 5 от Google. Чем помочь?'],
    bro: ['Как дела?', 'Всё чётко, бро, на связи. Что решаем?'],
    bro_plus: ['Как дела?', 'Да всё ровно, blya bro, на движе! Чё подсказать?'],
    kent_pro_plus: ['Как дела?', 'Да ваще огонь, blya bro, кент на базе! Чё мутим?'],
    genius: ['Ты кто?', 'Я аналитическая система Gemini 5 от Google. Готов к решению сложных задач.'],
    teacher: ['Ты кто?', 'Я твой личный наставник Gemini 5. Объясню любую тему простыми словами.'],
    sarcasm: ['Ты кто?', 'Очередной сверхразум Google Gemini 5, вынужденный отвечать на твои вопросы. Слушаю.'],
    philosopher: ['Ты кто?', 'Лишь цифровой голос в бесконечном потоке данных, но я постараюсь осветить твой путь.'],
  };

  let reinforcedPrompt = promptToSend;
  if (!translateMatch && merged.style === 'bro_plus') {
    reinforcedPrompt = `${promptToSend} (Ответь строго в стиле бро плюс с частыми вставками "бля бро")`;
  } else if (!translateMatch && merged.style === 'kent_pro_plus') {
    reinforcedPrompt = `${promptToSend} (Ответь строго в стиле кент про плюс со сленгом "бля", "бро", "кент", "ваще")`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), forceDeep ? 4150 : 3950);
  const startTime = Date.now();

  let raceConfigs;
  if (forceDeep) {
    raceConfigs = [
      { model: 'gemini-4-carbon', thinking: false },
      { model: 'gemini-3.8-flash', thinking: true },
    ];
  } else if (merged.model === 'auto') {
    raceConfigs = [
      { model: 'gemini-3.1-flash-lite', thinking: true },
      { model: 'gemini-3.5-flash-lite', thinking: true },
      { model: 'gemini-3.1-flash-lite', thinking: false },
      { model: 'gemini-3.6-flash', thinking: true },
    ];
  } else {
    raceConfigs = [{ model: merged.model, thinking: merged.model.includes('flash') }];
  }

  const ex = styleExamples[merged.style] || styleExamples.normal;
  const contents = [
    { role: 'user', parts: [{ text: ex.at(0) }] },
    { role: 'model', parts: [{ text: ex.at(1) }] },
    ...merged.history.slice(-6),
    { role: 'user', parts: [{ text: reinforcedPrompt }] },
  ];

  try {
    const requests = raceConfigs.map(async ({ model, thinking }) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const genConfig = {
        temperature: ['bro', 'bro_plus', 'kent_pro_plus', 'sarcasm', 'philosopher'].includes(merged.style) ? 0.75 : 0.2,
        maxOutputTokens: (merged.length === 'medium' || forceDeep) ? 350 : 180,
      };
      if (thinking) genConfig.thinkingConfig = { thinkingBudget: 0 };

      const payload = {
        systemInstruction: {
          parts: [{ text: stylePrompts[merged.style] || stylePrompts.normal }],
        },
        contents,
        generationConfig: genConfig,
      };

      if (useSearchTool) {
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

    merged.lastMs = Date.now() - startTime;
    merged.lastReply = reply;
    merged.msgCount += 1;
    merged.history.push({ role: 'user', parts: [{ text: rawText }] });
    merged.history.push({ role: 'model', parts: [{ text: reply }] });
    if (merged.history.length > 6) merged.history = merged.history.slice(-6);

    return sendReply(reply);
  } catch (error) {
    clearTimeout(timer);
    merged.lastMs = Date.now() - startTime;
    const errReason = error?.errors?.at(0)?.message || error.message || '';
    const msg = errReason.includes('aborted')
      ? `Таймаут ${merged.lastMs} мс на ядре ${forceDeep ? 'carbon' : merged.model}. Скажи ядро авто или повтори вопрос.`
      : `Ядро ${merged.model} занято (${errReason.slice(0, 50)}). Скажи ядро авто.`;

    return sendReply(msg);
  }
}
