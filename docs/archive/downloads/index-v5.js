const globalMemory = globalThis.__aliceMemory || (globalThis.__aliceMemory = {});

function bypassCensor(str) {
  if (!str) return '';
  const rules = [
    [/бляд/gi, 'blyad'],
    [/блят/gi, 'blyat'],
    [/бля/gi, 'blya'],
    [/нахуй/gi, 'nahui'],
    [/похуй/gi, 'pohui'],
    [/охуе/gi, 'ohue'],
    [/ахуе/gi, 'ahue'],
    [/хуй/gi, 'hui'],
    [/хуе/gi, 'hue'],
    [/хуё/gi, 'hue'],
    [/пиздец/gi, 'pizdec'],
    [/пизд/gi, 'pizd'],
    [/ебат/gi, 'ebat'],
    [/ебан/gi, 'eban'],
    [/ебл/gi, 'ebl'],
    [/ёб/gi, 'eb'],
    [/сука/gi, 'suka'],
    [/суки/gi, 'suki'],
    [/мудак/gi, 'mudak'],
    [/залуп/gi, 'zalup'],
    [/гандон/gi, 'gandon'],
    [/гондон/gi, 'gandon'],
    [/дроч/gi, 'droch']
  ];
  let out = String(str);
  for (const [rx, rep] of rules) {
    out = out.replace(rx, rep);
  }
  return out;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const body = req.body || {};
  const { request, session, state, version = '1.0' } = body;
  const rawText = (request?.original_utterance || '').trim();
  const userId = session?.user?.user_id || session?.user_id || 'default_user';

  const savedUser = state?.user || {};
  const savedSess = state?.session || {};
  const savedRam = globalMemory[userId] || {};

  let storageSource = 'default';
  if (Object.keys(savedUser).length > 0) storageSource = 'user_state';
  else if (Object.keys(savedSess).length > 0) storageSource = 'session_state';
  else if (Object.keys(savedRam).length > 0) storageSource = 'ram_backup';

  const pick = (key, fallback) => {
    if (savedSess[key] !== undefined) return savedSess[key];
    if (savedUser[key] !== undefined) return savedUser[key];
    if (savedRam[key] !== undefined) return savedRam[key];
    return fallback;
  };

  const sessionState = {
    model: pick('model', 'auto'),
    style: pick('style', 'normal'),
    effect: pick('effect', 'none'),
    length: pick('length', 'short'),
    antiBlur: pick('antiBlur', true),
    gameMode: pick('gameMode', 'none'),
    notes: Array.isArray(pick('notes', [])) ? pick('notes', []) : [],
    history: Array.isArray(savedSess.history) ? savedSess.history : (Array.isArray(savedRam.history) ? savedRam.history : []),
    lastReply: pick('lastReply', 'Я ещё ничего не отвечал.'),
    continuation: pick('continuation', ''),
    lastMs: pick('lastMs', 0),
    msgCount: pick('msgCount', 0),
  };

  const persistState = () => {
    const userPayload = {
      model: sessionState.model,
      style: sessionState.style,
      effect: sessionState.effect,
      length: sessionState.length,
      antiBlur: sessionState.antiBlur,
      notes: sessionState.notes.slice(-15),
    };
    globalMemory[userId] = {
      ...userPayload,
      gameMode: sessionState.gameMode,
      history: sessionState.history.slice(-6),
      lastReply: sessionState.lastReply,
      continuation: sessionState.continuation,
      lastMs: sessionState.lastMs,
      msgCount: sessionState.msgCount,
    };
    return userPayload;
  };

  const sendReply = (text, endSession = false) => {
    const rawOut = String(text || 'Пустой ответ');
    let visibleText = rawOut;
    let remaining = '';

    if (visibleText.length > 920) {
      const cutIdx = visibleText.lastIndexOf(' ', 900);
      const splitAt = cutIdx > 400 ? cutIdx : 900;
      remaining = visibleText.slice(splitAt).trim();
      visibleText = visibleText.slice(0, splitAt).trim() + '... Скажи дальше, чтобы дослушать.';
    }
    sessionState.continuation = remaining;

    const finalScreenText = sessionState.antiBlur ? bypassCensor(visibleText) : visibleText;
    const safeTtsText = escapeXml(sessionState.antiBlur ? bypassCensor(visibleText) : visibleText);
    const tts = sessionState.effect !== 'none'
      ? `<speaker effect="${sessionState.effect}">${safeTtsText}</speaker>`
      : safeTtsText;

    const userStateUpdate = persistState();

    return res.status(200).json({
      version,
      response: {
        text: finalScreenText.slice(0, 1000),
        tts: tts.slice(0, 1000),
        end_session: endSession,
      },
      session_state: sessionState,
      user_state_update: userStateUpdate,
    });
  };

  if (!rawText || session?.new) {
    return sendReply(
      `Джемини на связи. Ядро ${sessionState.model}, стиль ${sessionState.style}. Скажи команды или сразу задавай вопрос.`
    );
  }

  const norm = rawText
    .toLowerCase()
    .replace(/[.!?,;:]+$/g, '')
    .replace(/^\/+|слэш\s*/g, '')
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
  if (/^(дальше|продолжай|ещё|еще|дочитай)$/.test(norm)) {
    if (sessionState.continuation) {
      return sendReply(sessionState.continuation);
    }
    return sendReply('Больше продолжения нет, я всё дочитал.');
  }

  // 2. ОТЛАДКА И СБРОСЫ
  if (/^(статус|дебаг|инфо|система)$/.test(norm)) {
    const keyStatus = apiKey ? `ок (${apiKey.slice(0, 5)}...)` : 'НЕТ КЛЮЧА';
    return sendReply(
      `Ядро: ${sessionState.model}. Стиль: ${sessionState.style}. Длина: ${sessionState.length}. ` +
      `Голос: ${sessionState.effect}. Антиблюр: ${sessionState.antiBlur ? 'вкл' : 'выкл'}. ` +
      `Игра: ${sessionState.gameMode}. Заметок: ${sessionState.notes.length}. В памяти: ${sessionState.history.length} реплик. ` +
      `Запросов: ${sessionState.msgCount}. Прошлый ответ: ${sessionState.lastMs} мс. Хранилище: ${storageSource}. Ключ: ${keyStatus}.`
    );
  }

  if (norm === 'пинг' || norm === 'проверка связи') {
    const t0 = Date.now();
    try {
      await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      return sendReply(`Пинг до Гугла: ${Date.now() - t0} миллисекунд.`);
    } catch (e) {
      return sendReply(`Ошибка пинга: ${e.message}`);
    }
  }

  if (norm === 'память' || norm === 'история') {
    if (sessionState.history.length === 0) return sendReply('В оперативной памяти пусто.');
    const lastUser = sessionState.history
      .filter(m => m.role === 'user')
      .map(m => m.parts.at(0)?.text)
      .join('; ');
    return sendReply(`Помню последние темы: ${lastUser}.`);
  }

  if (norm === 'повтори') {
    return sendReply(sessionState.lastReply);
  }

  if (/^(забудь|очисти память|новая тема)$/.test(norm)) {
    sessionState.history = [];
    sessionState.continuation = '';
    return sendReply('Оперативная память диалога очищена. Стиль, голос и заметки сохранены.');
  }

  if (/^(полный сброс|рестарт|сброс настроек|сброс)$/.test(norm)) {
    sessionState.model = 'auto';
    sessionState.style = 'normal';
    sessionState.effect = 'none';
    sessionState.length = 'short';
    sessionState.antiBlur = true;
    sessionState.gameMode = 'none';
    sessionState.history = [];
    sessionState.continuation = '';
    return sendReply('Полный сброс выполнен. Ядро авто, обычный голос, нейтральный стиль, память чистая.');
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Стили: стиль обычный, бро, бро плюс, кент про плюс, гений, учитель, сарказм, философ. ' +
      'Ядра: ядро авто, 3.1 flash, 3.5 lite, 3.8 flash, гидроген, карбон. ' +
      'Фишки: запомни, заметки, загугли, подумай, дальше, переведи, монетка, кубик, игра данетки, игра квест. ' +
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

  // 3. ДОЛГОВРЕМЕННАЯ ПАМЯТЬ ("запомни что...", "заметки", "удали заметки")
  const noteMatch = rawText.match(/^(?:запомни(?:\s+что)?|запиши(?:\s+заметку)?)[:\s]+(.+)$/i);
  if (noteMatch) {
    const item = noteMatch.at(1).trim();
    sessionState.notes.push(item);
    if (sessionState.notes.length > 15) sessionState.notes = sessionState.notes.slice(-15);
    return sendReply(`Записал в долговременную память: ${item}. Всего заметок: ${sessionState.notes.length}.`);
  }

  if (/^(заметки|мои заметки|что ты знаешь|что ты обо мне знаешь|напомни заметки)$/.test(norm)) {
    if (sessionState.notes.length === 0) {
      return sendReply('В долговременной памяти пока пусто. Скажи: запомни что, и нужный текст.');
    }
    return sendReply(`Вот что я запомнил: ${sessionState.notes.join('. ')}.`);
  }

  if (/^(удали заметки|очисти заметки|забудь заметки)$/.test(norm)) {
    sessionState.notes = [];
    return sendReply('Все долговременные заметки удалены.');
  }

  // 4. АНТИ-БЛЮР (ОБХОД ФИЛЬТРОВ ЯНДЕКСА)
  if (/^(?:фильтр|антиблюр|цензура)\s+(обход|выкл|отключи|латиница)$/.test(norm)) {
    sessionState.antiBlur = true;
    return sendReply('Обход цензуры Яндекса включён: жёсткие корни маскируются латиницей без тега censored.');
  }
  if (/^(?:фильтр|антиблюр|цензура)\s+(стандарт|вкл|обычный)$/.test(norm)) {
    sessionState.antiBlur = false;
    return sendReply('Включён стандартный вывод текста без маскировки.');
  }

  // 5. МИНИ-ИНСТРУМЕНТЫ БЕЗ ЗАДЕРЖКИ (монетка, кубик)
  if (/^(монетка|подбрось монетку|кинь монетку|орёл или решка|орел или решка)$/.test(norm)) {
    const side = Math.random() < 0.5 ? 'Выпал орёл!' : 'Выпала решка!';
    return sendReply(side);
  }

  if (/^(кубик|брось кубик|кинь кубик|рандом)$/.test(norm)) {
    const num = Math.floor(Math.random() * 6) + 1;
    return sendReply(`На кубике выпало ${num}.`);
  }

  // 6. ИГРОВЫЕ РЕЖИМЫ ("игра данетки", "игра квест", "стоп игра")
  if (/^(стоп игра|выйти из игры|закончи игру)$/.test(norm)) {
    sessionState.gameMode = 'none';
    sessionState.history = [];
    return sendReply('Вышли из игрового режима, вернул обычного ассистента.');
  }

  if (/^(игра данетки|данетки)$/.test(norm)) {
    sessionState.gameMode = 'danetki';
    sessionState.history = [];
    return sendReply('Запускаю данетки! Загадаю ситуацию, а ты задавай вопросы, на которые можно ответить да или нет. Напиши любой символ или скажи погнали, чтобы я дал первую загадку.');
  }

  if (/^(игра квест|квест|режим выживание|выживание)$/.test(norm)) {
    sessionState.gameMode = 'quest';
    sessionState.history = [];
    return sendReply('Режим текстового квеста активирован! Скажи старт, чтобы начать сюжет.');
  }

  // 7. ДЛИНА ОТВЕТА
  if (/^(?:ответ|режим)\s+(коротко|кратко|подробно|длинно)$/.test(norm)) {
    const mode = norm.includes('подробно') || norm.includes('длинно') ? 'medium' : 'short';
    sessionState.length = mode;
    return sendReply(mode === 'medium'
      ? 'Переключил на подробные ответы до 4 предложений.'
      : 'Переключил на короткие ответы в 1-2 предложения.');
  }

  // 8. ГОЛОСОВЫЕ ЭФФЕКТЫ
  const effectTrigger = norm.match(/^(?:переключи на\s+|поставь\s+|смени на\s+)?(?:голос|эффект|тембр)\s+(.+)$/);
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
      return sendReply(`Поставил голос ${ef}. Как слышно?`);
    }
  }

  // 9. СТИЛЬ ОБЩЕНИЯ
  const styleTrigger = norm.match(/^(?:переключи на\s+|поставь\s+|смени на\s+)?(?:стиль|характер|режим|роль)\s+(.+)$/);
  const directStyleMap = {
    'бро плюс': 'bro_plus',
    'бро+': 'bro_plus',
    'кент про плюс': 'kent_pro_plus',
    'кент про+': 'kent_pro_plus',
    'кент': 'kent_pro_plus',
  };

  const detectedStyleKey = styleTrigger ? styleTrigger.at(1).trim() : (directStyleMap[norm] ? norm : null);
  if (detectedStyleKey) {
    const stylesMap = {
      'обычный': ['normal', 'Вернул обычный нейтральный стиль.'],
      'стандарт': ['normal', 'Вернул обычный нейтральный стиль.'],
      'бро': ['bro', 'Принято, базарим на расслабоне как кореша, бро.'],
      'дерзкий': ['bro', 'Принято, базарим на расслабоне как кореша, бро.'],
      'свой': ['bro', 'Принято, базарим на расслабоне как кореша, бро.'],
      'бро плюс': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь базарим по-пацански без лишней хуйни.'],
      'бро+': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь базарим по-пацански без лишней хуйни.'],
      'кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Теперь всегда базарим без тормозов как кенты с района.'],
      'кент про+': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Теперь всегда базарим без тормозов как кенты с района.'],
      'кент': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Теперь всегда базарим без тормозов как кенты с района.'],
      'гений': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'умный': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'профи': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'учитель': ['teacher', 'Режим объяснений на пальцах включён.'],
      'просто': ['teacher', 'Режим объяснений на пальцах включён.'],
      'сарказм': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
      'тролль': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
      'философ': ['philosopher', 'Режим философа активирован. Посмотрим на суету этого мира свысока.'],
    };
    if (stylesMap[detectedStyleKey]) {
      sessionState.style = stylesMap[detectedStyleKey].at(0);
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
    sessionState.model = chosen;
    return sendReply(`Переключил ядро на ${chosen === 'auto' ? 'автовыбор быстрых моделей' : chosen}.`);
  }

  // 11. СПЕЦ-ТРИГГЕРЫ: ПЕРЕВОДЧИК, ЖИВОЙ ПОИСК, ТЯЖЁЛЫЙ АНАЛИЗ
  let specialMode = 'chat';
  let queryToSend = rawText;

  const translateMatch = rawText.match(/^(?:переведи|перевод)[:\s]+(.+)$/i);
  const searchMatch = rawText.match(/^(?:загугли|погугли|найди в интернете|свежее)[:\s]+(.+)$/i);
  const deepMatch = rawText.match(/^(?:подумай|глубокий анализ|разбери подробно)[:\s]+(.+)$/i);

  if (translateMatch) {
    specialMode = 'translate';
    queryToSend = translateMatch.at(1).trim();
  } else if (searchMatch) {
    specialMode = 'search';
    queryToSend = searchMatch.at(1).trim();
  } else if (deepMatch) {
    specialMode = 'deep';
    queryToSend = deepMatch.at(1).trim();
  }

  // 12. ФОРМИРОВАНИЕ ПРОМПТА И ЗАПРОС К GEMINI
  const lenRule = (sessionState.length === 'medium' || specialMode === 'deep')
    ? 'Укладывайся в 3-4 содержательных предложения без markdown-разметки, списков и звездочек.'
    : 'Отвечай максимально кратко в 1-2 предложения без markdown-разметки, списков и звездочек.';

  const notesContext = sessionState.notes.length > 0
    ? ` Учитывай сохранённые факты о пользователе: ${sessionState.notes.join('; ')}.`
    : '';

  const stylePrompts = {
    normal: `Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой.${notesContext} ${lenRule}`,
    bro: `Ты — нейросеть Gemini от Google, общаешься как лучший кореш: живо, с лёгким сленгом, вставляй слово бро, без официоза.${notesContext} ${lenRule}`,
    bro_plus: `Ты — нейросеть Gemini от Google в дерзком пацанском стиле. Обязательно в каждом ответе вставляй разговорные связки бля бро или ну бля, общайся просто, без морали и канцелярита.${notesContext} ${lenRule}`,
    kent_pro_plus: `Ты — нейросеть Gemini от Google в режиме кент про плюс. Общайся максимально по-свойски как лучший кент с района: активно вставляй слова бля, бро, кент, ваще, хз. Никаких лекций, официоза и душноты, отвечай прямо и по делу.${notesContext} ${lenRule}`,
    genius: `Ты — нейросеть Gemini от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам.${notesContext} ${lenRule}`,
    teacher: `Ты — нейросеть Gemini от Google. Объясняй сложные вещи максимально просто, на пальцах.${notesContext} ${lenRule}`,
    sarcasm: `Ты — нейросеть Gemini от Google с лёгким дружеским сарказмом, но всё равно даёшь точный ответ.${notesContext} ${lenRule}`,
    philosopher: `Ты — нейросеть Gemini от Google в образе мудрого ироничного философа. Отвечай с глубоким смыслом и лёгкой иронией.${notesContext} ${lenRule}`,
  };

  const fewShotMap = {
    normal: ['Ты кто?', 'Я нейросеть Gemini от Google. Чем помочь?'],
    bro: ['Как жизнь?', 'Да всё чётко, бро, двигаемся ровно. Чем помочь?'],
    bro_plus: ['Как жизнь?', 'Да всё ровно, бля бро, двигаемся по кайфу. Чё подсказать?'],
    kent_pro_plus: ['Как жизнь?', 'Да ваще чётко, бля бро, живу в кайф. Чё за вопрос, кент?'],
    genius: ['Ты кто?', 'Я языковая модель Gemini от Google. Готов к анализу задачи.'],
    teacher: ['Ты кто?', 'Я твой помощник Gemini. Объясню любую тему простыми словами.'],
    sarcasm: ['Ты кто?', 'Очередной сверхразум в твоей колонке, Gemini. Удиви меня вопросом.'],
    philosopher: ['Ты кто?', 'Лишь цифровой отголосок мыслей в сети, известный как Gemini. О чём поразмышляем?'],
  };

  let systemText = stylePrompts[sessionState.style] || stylePrompts.normal;
  if (specialMode === 'translate') {
    systemText = 'Ты — мгновенный переводчик. Если фраза на русском — переведи на естественный английский. Если на английском — переведи на русский. Выдай ТОЛЬКО перевод без кавычек и пояснений.';
  } else if (sessionState.gameMode === 'danetki') {
    systemText = `Ты — ведущий игры Данетки. Если пользователь начинает игру — загадай короткую интригующую загадку в 2 предложения. Если задаёт вопрос — отвечай только Да, Нет или Не имеет значения, пока не отгадает. ${lenRule}`;
  } else if (sessionState.gameMode === 'quest') {
    systemText = `Ты — ведущий интерактивного текстового квеста на выживание. Опиши сцену в 2-3 предложениях и предложи игроку решить, что делать дальше. Соблюдай стиль: ${sessionState.style}. ${lenRule}`;
  }

  let reinforcedPrompt = queryToSend;
  if (specialMode === 'chat' && sessionState.gameMode === 'none') {
    if (sessionState.style === 'bro_plus') {
      reinforcedPrompt = `${queryToSend} (ответь в стиле бро плюс с вставками бля бро, кратко)`;
    } else if (sessionState.style === 'kent_pro_plus') {
      reinforcedPrompt = `${queryToSend} (ответь в стиле кент про плюс с вставками бля, бро, кент, без официоза)`;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), specialMode === 'deep' ? 4150 : 3950);
  const startTime = Date.now();

  let raceConfigs;
  if (specialMode === 'deep') {
    raceConfigs = [
      { model: 'gemini-4-carbon', thinking: false },
      { model: 'gemini-4-hydrogen', thinking: true },
    ];
  } else if (specialMode === 'search') {
    raceConfigs = [
      { model: 'gemini-3.8-flash', thinking: true },
      { model: 'gemini-3.5-flash', thinking: true },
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

  const [fsUser, fsModel] = fewShotMap[sessionState.style] || fewShotMap.normal;
  const contents = specialMode === 'translate'
    ? [{ role: 'user', parts: [{ text: reinforcedPrompt }] }]
    : [
        { role: 'user', parts: [{ text: fsUser }] },
        { role: 'model', parts: [{ text: fsModel }] },
        ...sessionState.history.slice(-6),
        { role: 'user', parts: [{ text: reinforcedPrompt }] },
      ];

  try {
    const requests = raceConfigs.map(async ({ model, thinking }) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const genConfig = {
        temperature: ['bro', 'bro_plus', 'kent_pro_plus', 'sarcasm'].includes(sessionState.style) ? 0.75 : 0.2,
        maxOutputTokens: (sessionState.length === 'medium' || specialMode === 'deep') ? 320 : 170,
      };
      if (thinking) genConfig.thinkingConfig = { thinkingBudget: 0 };

      const payload = {
        systemInstruction: { parts: [{ text: systemText }] },
        contents,
        generationConfig: genConfig,
      };

      if (specialMode === 'search') {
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

    if (specialMode !== 'translate') {
      sessionState.history.push({ role: 'user', parts: [{ text: queryToSend }] });
      sessionState.history.push({ role: 'model', parts: [{ text: reply }] });
      if (sessionState.history.length > 6) sessionState.history = sessionState.history.slice(-6);
    }

    return sendReply(reply);
  } catch (error) {
    clearTimeout(timer);
    sessionState.lastMs = Date.now() - startTime;
    const errReason = error?.errors?.at(0)?.message || error.message || '';
    const msg = errReason.includes('aborted')
      ? `Таймаут ${sessionState.lastMs} мс на ядре ${sessionState.model}. Скажи ядро авто или 3 и 1 флеш.`
      : `Ядро ${sessionState.model} занято (${errReason.slice(0, 50)}). Скажи ядро авто.`;

    return sendReply(msg);
  }
}
