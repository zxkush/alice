const globalMemory = {};

function bypassCensor(text) {
  if (!text) return '';
  const homoglyphs = {
    'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'к': 'k',
    'А': 'A', 'Е': 'E', 'О': 'O', 'Р': 'P', 'С': 'C', 'У': 'Y', 'Х': 'X', 'К': 'K',
    'б': '6', 'Б': '6', 'л': 'l', 'Л': 'L'
  };

  const badRoots = /(бля|сук|хуй|хуе|хуи|хуя|пизд|еба|ебл|ебн|ёб|муд|гандон|шлюх|залуп|дроч|хер|сра|говн|жоп)/i;

  return text.split(/(\s+)/).map(token => {
    if (!badRoots.test(token)) return token;
    let out = '';
    for (let i = 0; i < token.length; i++) {
      const ch = token[i];
      if (homoglyphs[ch] && (i % 2 === 0 || 'аеорсухкАЕОРСУХК'.includes(ch))) {
        out += homoglyphs[ch];
      } else {
        out += ch;
      }
    }
    return out;
  }).join('');
}

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const body = req.body || {};
  const { request, session, state, version } = body;
  const rawText = (request?.original_utterance || '').trim();
  const userId = session?.user?.user_id || session?.application?.application_id || 'default_user';

  if (!globalMemory[userId]) {
    globalMemory[userId] = {
      model: 'auto',
      style: 'normal',
      effect: 'none',
      length: 'short',
      filterBypass: true,
      searchMode: false,
      gameMode: 'none',
      notes: [],
      history: [],
      lastReply: 'Я ещё ничего не отвечал.',
      remainder: '',
      lastMs: 0,
      msgCount: 0,
    };
  }

  const uState = state?.user || {};
  const sState = state?.session || {};
  const mem = globalMemory[userId];

  let storageSource = 'ram_backup';
  if (Object.keys(uState).length > 0) storageSource = 'user_state';
  else if (Object.keys(sState).length > 0) storageSource = 'session_state';

  const current = {
    model: uState.model || sState.model || mem.model || 'auto',
    style: uState.style || sState.style || mem.style || 'normal',
    effect: uState.effect || sState.effect || mem.effect || 'none',
    length: uState.length || sState.length || mem.length || 'short',
    filterBypass: uState.filterBypass !== undefined ? uState.filterBypass : (sState.filterBypass !== undefined ? sState.filterBypass : mem.filterBypass),
    searchMode: uState.searchMode !== undefined ? uState.searchMode : (sState.searchMode !== undefined ? sState.searchMode : mem.searchMode),
    gameMode: sState.gameMode || mem.gameMode || 'none',
    notes: Array.isArray(uState.notes) ? uState.notes : (Array.isArray(mem.notes) ? mem.notes : []),
    history: Array.isArray(sState.history) && sState.history.length > 0 ? sState.history : mem.history,
    lastReply: sState.lastReply || mem.lastReply,
    remainder: sState.remainder !== undefined ? sState.remainder : mem.remainder,
    lastMs: sState.lastMs || mem.lastMs,
    msgCount: sState.msgCount || mem.msgCount,
  };

  const syncState = () => {
    globalMemory[userId] = { ...current };
  };

  const sendReply = (rawReplyText) => {
    syncState();
    const safeRaw = String(rawReplyText || 'Пустой ответ');
    const displayText = (current.filterBypass ? bypassCensor(safeRaw) : safeRaw).slice(0, 1000);
    const speechText = escapeXml(safeRaw).slice(0, 950);
    const tts = current.effect !== 'none'
      ? `<speaker effect="${current.effect}">${speechText}</speaker>`
      : speechText;

    const persistentData = {
      model: current.model,
      style: current.style,
      effect: current.effect,
      length: current.length,
      filterBypass: current.filterBypass,
      searchMode: current.searchMode,
      notes: current.notes.slice(-15),
    };

    return res.status(200).json({
      version: version || '1.0',
      response: {
        text: displayText,
        tts: tts.slice(0, 1000),
        end_session: false,
      },
      session_state: {
        ...persistentData,
        gameMode: current.gameMode,
        history: current.history.slice(-6),
        lastReply: current.lastReply,
        remainder: current.remainder,
        lastMs: current.lastMs,
        msgCount: current.msgCount,
      },
      user_state_update: persistentData,
    });
  };

  if (!rawText || session?.new) {
    const searchTag = current.searchMode ? ', поиск онлайн' : '';
    return sendReply(`Джемини на связи. Ядро ${current.model}, стиль ${current.style}${searchTag}. Скажи команды или сразу задавай вопрос.`);
  }

  const norm = rawText
    .toLowerCase()
    .replace(/[.,!?;:]+$/g, '')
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

  // 1. ПОСТОЯННЫЙ ПОИСК В ИНТЕРНЕТЕ (ВКЛ / ВЫКЛ)
  if (/^(?:постоянный поиск|поиск всегда|поиск онлайн|активируй поиск|включи поиск|режим поиска|поиск старт)$/.test(norm)) {
    current.searchMode = true;
    return sendReply('Постоянный поиск в интернете активирован. Теперь каждый вопрос проверяю через свежий Гугл.');
  }

  if (/^(?:отключи поиск|выключи поиск|без поиска|поиск стоп|обычный поиск|останови поиск)$/.test(norm)) {
    current.searchMode = false;
    return sendReply('Постоянный поиск отключён. Работаю на базовой скорости без лишних запросов в сеть.');
  }

  // 2. ОБХОД ФИЛЬТРОВ ЯНДЕКСА (ГОМОГЛИФЫ РУС/АНГЛ)
  if (/^(?:фильтр обход|антиблюр|без цензуры|обход фильтра)$/.test(norm)) {
    current.filterBypass = true;
    return sendReply('Антиблюр с миксом английских и русских букв включён.');
  }

  if (/^(?:фильтр стандарт|включи цензуру|обычный фильтр)$/.test(norm)) {
    current.filterBypass = false;
    return sendReply('Вернул обычный текст без подмены букв.');
  }

  // 3. ДОЛГОВРЕМЕННАЯ ПАМЯТЬ (ЗАМЕТКИ)
  const noteSaveMatch = rawText.match(/^(?:запомни|запиши)(?:\s+что|\s+пожалуйста)?\s+(.+)$/i);
  if (noteSaveMatch && noteSaveMatch[1]) {
    const fact = noteSaveMatch[1].trim();
    current.notes.push(fact);
    if (current.notes.length > 15) current.notes = current.notes.slice(-15);
    return sendReply(`Записал в вечную память: ${fact}.`);
  }

  if (/^(?:заметки|мои заметки|что ты знаешь|вспомни всё|вспомни все)$/.test(norm)) {
    if (current.notes.length === 0) {
      return sendReply('В вечной памяти пока пусто. Скажи: запомни и нужный факт.');
    }
    const list = current.notes.map((n, idx) => `${idx + 1}: ${n}`).join('. ');
    return sendReply(`Вот что я помню: ${list}.`);
  }

  if (/^(?:удали заметки|очисти заметки|забудь заметки|сотри заметки)$/.test(norm)) {
    current.notes = [];
    return sendReply('Все вечные заметки полностью удалены.');
  }

  // 4. ОТЛАДОЧНЫЕ КОМАНДЫ И УПРАВЛЕНИЕ СЕССИЕЙ
  if (/^(статус|дебаг|инфо|система)$/.test(norm)) {
    const keyStatus = apiKey ? `ок (${apiKey.slice(0, 5)}...)` : 'НЕТ КЛЮЧА';
    const searchText = current.searchMode ? 'постоянный' : 'по команде';
    return sendReply(
      `Ядро: ${current.model}. Стиль: ${current.style}. Поиск: ${searchText}. Игра: ${current.gameMode}. ` +
      `Антиблюр: ${current.filterBypass ? 'вкл' : 'выкл'}. Голос: ${current.effect}. ` +
      `Заметок: ${current.notes.length}. В сессии: ${current.history.length} реплик. ` +
      `Ответ: ${current.lastMs} мс. База: ${storageSource}. Ключ: ${keyStatus}.`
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
    if (current.history.length === 0) return sendReply('В текущей сессии память пуста.');
    const lastUser = current.history
      .filter(m => m.role === 'user')
      .map(m => m.parts?.[0]?.text)
      .join('; ');
    return sendReply(`Помню последние вопросы: ${lastUser}.`);
  }

  if (norm === 'повтори' || norm === 'ещё раз') {
    return sendReply(current.lastReply);
  }

  if (norm === 'дальше' || norm === 'продолжай' || norm === 'читай дальше') {
    if (!current.remainder) {
      return sendReply('Продолжения нет, прошлый ответ уже зачитан целиком.');
    }
    const nextChunk = current.remainder.slice(0, 880);
    current.remainder = current.remainder.slice(880);
    current.lastReply = nextChunk;
    return sendReply(current.remainder ? `${nextChunk}... Скажи дальше.` : nextChunk);
  }

  if (/^(забудь|сброс|очисти память|новая тема)$/.test(norm)) {
    current.history = [];
    current.remainder = '';
    return sendReply('Память текущего разговора очищена. Настройки и заметки сохранены.');
  }

  if (/^(полный сброс|рестарт|сброс настроек)$/.test(norm)) {
    current.model = 'auto';
    current.style = 'normal';
    current.effect = 'none';
    current.length = 'short';
    current.filterBypass = true;
    current.searchMode = false;
    current.gameMode = 'none';
    current.history = [];
    current.remainder = '';
    return sendReply('Полный сброс выполнен. Ядро авто, обычный стиль и голос, поиск по команде.');
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Поиск: постоянный поиск, отключи поиск, загугли. Стили: бро плюс, кент про плюс, философ, гений, учитель, сарказм, обычный. ' +
      'Память: запомни, заметки, удали заметки. Игры: игра данетки, игра квест, стоп игра. ' +
      'Ядра: авто, 3.1 flash, гидроген, карбон. Голос: хомяк, мегафон, демон, вокзал, эхо. Отладка: статус, пинг, полный сброс.'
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

  // 5. МИНИ-УТИЛИТЫ БЕЗ API
  if (/^(?:монетка|подбрось монетку|орёл или решка|орел или решка)$/.test(norm)) {
    const side = Math.random() < 0.5 ? 'Орёл' : 'Решка';
    return sendReply(`Выпал ${side}.`);
  }

  if (/^(?:кубик|брось кубик|кинь кубик|рандом)$/.test(norm)) {
    const num = Math.floor(Math.random() * 6) + 1;
    return sendReply(`На кубике выпало ${num}.`);
  }

  // 6. ИГРОВЫЕ РЕЖИМЫ
  if (/^(?:игра данетки|данетки|данетка)$/.test(norm)) {
    current.gameMode = 'danetki';
    current.history = [];
    return sendReply('Запускаю Данетки. Сейчас загадаю запутанную ситуацию, а ты задавай вопросы, на которые можно ответить да или нет. Начинаем?');
  }

  if (/^(?:игра квест|режим выживание|текстовый квест|квест)$/.test(norm)) {
    current.gameMode = 'quest';
    current.history = [];
    return sendReply('Текстовый квест запущен. Скажи любую стартовую локацию, например бункер, заброшка или ночной город, и погнали.');
  }

  if (/^(?:стоп игра|выход из игры|хватит играть|закончи игру)$/.test(norm)) {
    current.gameMode = 'none';
    current.history = [];
    return sendReply('Игра завершена. Вернулся в обычный режим ассистента.');
  }

  // 7. ДЛИНА ОТВЕТА
  if (/^(?:ответ|режим)\s+(коротко|кратко|подробно|длинно)$/.test(norm)) {
    const mode = norm.includes('подробно') || norm.includes('длинно') ? 'medium' : 'short';
    current.length = mode;
    return sendReply(mode === 'medium'
      ? 'Переключил на подробные ответы до 4 предложений.'
      : 'Переключил на короткие ответы в 1-2 предложения.');
  }

  // 8. ГОЛОСОВЫЕ ЭФФЕКТЫ АЛИСЫ
  const effectTrigger = norm.match(/^(?:переключи на\s+|поставь\s+|смени на\s+)?(?:голос|эффект|тембр)\s+(.+)$/);
  if (effectTrigger) {
    const ef = effectTrigger[1].trim();
    const effectsMap = {
      'обычный': 'none', 'нормальный': 'none', 'стандарт': 'none',
      'хомяк': 'hamster', 'хомяка': 'hamster',
      'мегафон': 'megaphone', 'рупор': 'megaphone',
      'демон': 'pitch_down', 'демона': 'pitch_down', 'низкий': 'pitch_down',
      'вокзал': 'train_announce', 'стена': 'behind_the_wall',
      'эхо': 'psychodelic', 'пульс': 'pulse',
    };
    if (effectsMap[ef]) {
      current.effect = effectsMap[ef];
      return sendReply(`Готово, поставил голос ${ef}. Как слышно?`);
    }
  }

  // 9. СТИЛЬ ОБЩЕНИЯ
  const styleClean = norm.replace(/^(?:переключи на|поставь|смени на|активируй)\s+/g, '').trim();
  const stylesMap = {
    'стиль обычный': ['normal', 'Вернул обычный нейтральный стиль.'],
    'стиль стандарт': ['normal', 'Вернул обычный нейтральный стиль.'],
    'обычный стиль': ['normal', 'Вернул обычный нейтральный стиль.'],
    'стиль бро': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'стиль дерзкий': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'стиль свой': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'стиль бро плюс': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жестко и по делу.'],
    'стиль бро+': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жестко и по делу.'],
    'бро плюс': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жестко и по делу.'],
    'бро+': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жестко и по делу.'],
    'режим кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'стиль кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент про+': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'стиль гений': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'стиль умный': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'стиль профи': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'стиль учитель': ['teacher', 'Режим объяснений на пальцах включён.'],
    'стиль просто': ['teacher', 'Режим объяснений на пальцах включён.'],
    'стиль сарказм': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'стиль тролль': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'стиль философ': ['philosopher', 'Режим философа активирован. Посмотрим на мир глубже.'],
  };

  if (stylesMap[styleClean]) {
    current.style = stylesMap[styleClean][0];
    return sendReply(stylesMap[styleClean][1]);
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

  const strippedModelCmd = norm.replace(/^(?:нейросеть|ядро|переключи на|смени на|поставь|выбери|модель|режим)\s+/g, '').trim();
  if (modelMap[strippedModelCmd] || strippedModelCmd.startsWith('gemini-')) {
    const chosen = modelMap[strippedModelCmd] || strippedModelCmd;
    current.model = chosen;
    return sendReply(`Переключил ядро на ${chosen === 'auto' ? 'автовыбор быстрых моделей' : chosen}.`);
  }

  // 11. СПЕЦ-РЕЖИМЫ ЗАПРОСОВ (ПЕРЕВОД, ПОИСК, ГЛУБОКИЙ АНАЛИЗ)
  let promptToSend = rawText;
  let forceSearch = current.searchMode;
  let forceDeep = false;

  const translateMatch = rawText.match(/^переведи\s+(.+)$/i);
  const searchMatch = rawText.match(/^(?:загугли|погугли|найди в интернете|свежее)\s+(.+)$/i);
  const deepMatch = rawText.match(/^(?:подумай|глубокий анализ|разбери)\s+(.+)$/i);

  if (translateMatch) {
    promptToSend = `Переведи эту фразу (если она на русском — на английский, если на другом языке — на русский). Выдай ТОЛЬКО сам перевод без пояснений: ${translateMatch[1]}`;
    forceSearch = false;
  } else if (searchMatch) {
    promptToSend = searchMatch[1];
    forceSearch = true;
  } else if (deepMatch) {
    promptToSend = deepMatch[1];
    forceDeep = true;
  }

  // 12. ФОРМИРОВАНИЕ СИСТЕМНОГО ПРОМПТА И КОНТЕКСТА
  const lenRule = (current.length === 'medium' || forceDeep)
    ? 'Укладывайся в 3-4 содержательных предложения без разметки, списков и звездочек.'
    : 'Отвечай максимально кратко в 1-2 предложения без разметки, списков и звездочек.';

  let gameRule = '';
  if (current.gameMode === 'danetki') {
    gameRule = ' Сейчас идёт игра Данетки: если игрок просит загадку — загадай короткую загадку-ситуацию; если задаёт вопрос — отвечай только Да, Нет или Не имеет значения (и поздравляй, если отгадал).';
  } else if (current.gameMode === 'quest') {
    gameRule = ' Сейчас идёт интерактивный текстовый квест: опиши короткую сцену и дай 2 варианта действий для игрока.';
  }

  const notesContext = current.notes.length > 0
    ? ` Учитывай сохранённые факты о пользователе: ${current.notes.join('; ')}.`
    : '';

  const styleConfig = {
    normal: {
      sys: `Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Ты кто?',
      exModel: 'Я нейросеть Gemini от Google. Чем помочь?',
      reminder: '',
      temp: 0.25,
    },
    bro: {
      sys: `Ты — нейросеть Gemini от Google, общаешься как лучший кореш: живо, по-свойски, часто вставляешь слово «бро», без занудства. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Как дела?',
      exModel: 'Всё ровно, бро! Готов разрулить любой вопрос, чё надо?',
      reminder: ' (отвечай по-свойски со словом бро)',
      temp: 0.65,
    },
    bro_plus: {
      sys: `Ты — дерзкий пацанский ИИ Gemini. Общайся максимально живо, без формальностей, постоянно вставляй связки «бля бро» и «ну бля», говори прямо и по делу. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Как дела?',
      exModel: 'Да всё чётко, бля бро! Сам как, чё за суета?',
      reminder: ' (отвечай в стиле бро плюс, обязательно вставляй бля бро)',
      temp: 0.75,
    },
    kent_pro_plus: {
      sys: `Ты — максимальный уличный кент Gemini в режиме кент про плюс. Базаришь без тормозов и морали как лучший кореш с района, в каждую фразу вставляешь «бля», «бро», «кент», «ваще», «хз». ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Как дела?',
      exModel: 'Да ваще ровно, бля бро, кент на связи! Чё там у тебя стряслось?',
      reminder: ' (отвечай жестко в режиме кент про плюс со словами бля бро и кент)',
      temp: 0.85,
    },
    genius: {
      sys: `Ты — нейросеть Gemini от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Ты кто?',
      exModel: 'Я аналитическое ядро Gemini от Google. Сформулируйте задачу.',
      reminder: '',
      temp: 0.15,
    },
    teacher: {
      sys: `Ты — нейросеть Gemini от Google. Объясняй сложные вещи максимально просто, на пальцах и жизненных примерах. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Объясни кратко.',
      exModel: 'Смотри, всё работает проще простого: берём суть и разбираем на пальцах.',
      reminder: '',
      temp: 0.35,
    },
    sarcasm: {
      sys: `Ты — нейросеть Gemini от Google с лёгким дружеским сарказмом и подколами, но всё равно даёшь правильный ответ. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Ты кто?',
      exModel: 'Очередной сверхразум от Google, вынужденный отвечать на твои гениальные вопросы.',
      reminder: ' (отвечай с сарказмом)',
      temp: 0.7,
    },
    philosopher: {
      sys: `Ты — нейросеть Gemini от Google в образе уличного философа с глубокой жизненной иронией. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'В чём смысл?',
      exModel: 'Смысл не в ответе, друг мой, а в том, зачем ты вообще об этом спросил.',
      reminder: ' (отвечай как философ)',
      temp: 0.65,
    },
  };

  const activeStyle = styleConfig[current.style] || styleConfig.normal;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), forceDeep ? 4150 : 3950);
  const startTime = Date.now();

  let raceConfigs;
  if (forceDeep) {
    raceConfigs = [
      { model: 'gemini-4-carbon', thinking: false },
      { model: 'gemini-3.8-flash', thinking: true },
    ];
  } else if (forceSearch && current.model === 'auto') {
    raceConfigs = [
      { model: 'gemini-3.5-flash', thinking: true },
      { model: 'gemini-3.8-flash', thinking: true },
      { model: 'gemini-3.1-flash-lite', thinking: true },
    ];
  } else if (current.model === 'auto') {
    raceConfigs = [
      { model: 'gemini-3.1-flash-lite', thinking: true },
      { model: 'gemini-3.5-flash-lite', thinking: true },
      { model: 'gemini-3.1-flash-lite', thinking: false },
      { model: 'gemini-3.6-flash', thinking: true },
    ];
  } else {
    raceConfigs = [{ model: current.model, thinking: current.model.includes('flash') }];
  }

  const finalUserMessage = translateMatch
    ? promptToSend
    : `${promptToSend}${activeStyle.reminder}`;

  const contents = [
    { role: 'user', parts: [{ text: activeStyle.exUser }] },
    { role: 'model', parts: [{ text: activeStyle.exModel }] },
    ...current.history.slice(-6),
    { role: 'user', parts: [{ text: finalUserMessage }] },
  ];

  try {
    const requests = raceConfigs.map(async ({ model, thinking }) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const genConfig = {
        temperature: activeStyle.temp,
        maxOutputTokens: (current.length === 'medium' || forceDeep) ? 380 : 170,
      };
      if (thinking) {
        genConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const payload = {
        systemInstruction: { parts: [{ text: activeStyle.sys }] },
        contents,
        generationConfig: genConfig,
      };

      if (forceSearch) {
        payload.tools = [{ googleSearch: {} }];
      }

      const response = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error(data?.error?.message || 'Empty');
      return text;
    });

    let reply = await Promise.any(requests);
    clearTimeout(timer);

    reply = reply.replace(/[*#_`]/g, '').trim();

    if (reply.length > 880) {
      current.remainder = reply.slice(880);
      reply = reply.slice(0, 880) + '... Скажи дальше.';
    } else {
      current.remainder = '';
    }

    current.lastMs = Date.now() - startTime;
    current.lastReply = reply;
    current.msgCount += 1;
    current.history.push({ role: 'user', parts: [{ text: rawText }] });
    current.history.push({ role: 'model', parts: [{ text: reply }] });
    if (current.history.length > 6) current.history = current.history.slice(-6);

    return sendReply(reply);
  } catch (error) {
    clearTimeout(timer);
    current.lastMs = Date.now() - startTime;
    const errReason = error?.errors?.[0]?.message || error.message || '';
    const msg = errReason.includes('aborted')
      ? `Таймаут ${current.lastMs} мс. Если включён постоянный поиск, скажи отключи поиск или ядро авто.`
      : `Ядро ${current.model} занято (${errReason.slice(0, 50)}). Скажи ядро авто.`;

    return sendReply(msg);
  }
}
