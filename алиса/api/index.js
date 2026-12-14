const globalMemory = new Map();

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const body = req.body || {};
  const request = body.request || {};
  const session = body.session || {};
  const state = body.state || {};
  const version = body.version || '1.0';

  const userId = session.user?.user_id || session.user_id || session.session_id || 'default_user';
  const rawText = (request.original_utterance || request.command || '').trim();

  // Нормализация текста для распознавания команд (даже если пользователь написал "стиль бро плюс, привет")
  const norm = rawText
    .toLowerCase()
    .replace(/^\/+|слэш\s*/g, '')
    .replace(/(\d)\s+и\s+(\d)/g, '$1.$2')
    .replace(/флэш|флеш/g, 'flash')
    .replace(/лайт/g, 'lite')
    .replace(/гидроген|хайдроген/g, 'hydrogen')
    .replace(/карбон/g, 'carbon')
    .replace(/неон/g, 'neon')
    .replace(/аргон/g, 'argon')
    .replace(/[.,!?;:]+$/g, '')
    .trim();

  // Приоритет восстановления настроек:
  // 1. session_state (самый свежий внутри текущей сессии)
  // 2. user_state (постоянное хранилище аккаунта Яндекса)
  // 3. globalMemory (RAM-резерв контейнера Vercel)
  const sState = state.session || {};
  const uState = state.user || {};
  const mState = globalMemory.get(userId) || {};

  let sourceUsed = 'default';
  if (sState.style || sState.effect || sState.model) {
    sourceUsed = 'session_state';
  } else if (uState.style || uState.effect || uState.model) {
    sourceUsed = 'user_state';
  } else if (mState.style || mState.effect || mState.model) {
    sourceUsed = 'ram_backup';
  }

  const isNewSession = Boolean(session.new);

  const currentSettings = {
    model: sState.model || uState.model || mState.model || 'auto',
    style: sState.style || uState.style || mState.style || 'normal',
    effect: sState.effect || uState.effect || mState.effect || 'none',
    length: sState.length || uState.length || mState.length || 'short',
    history: (!isNewSession && Array.isArray(sState.history)) ? sState.history : [],
    lastReply: sState.lastReply || mState.lastReply || 'Я ещё ничего не отвечал.',
    lastMs: Number(sState.lastMs || mState.lastMs || 0),
    msgCount: Number(sState.msgCount || mState.msgCount || 0),
  };

  // Функция упаковки ответа (строго сохраняет в session_state, user_state_update и RAM одновременно)
  const sendReply = (text) => {
    const cleanText = String(text || 'Пустой ответ').slice(0, 1000);

    // Защита от конфликта: если включен эффект голоса, убираем из TTS спецсимволы, которые ломают SSML Яндекса
    const safeTtsText = cleanText
      .replace(/&/g, ' и ')
      .replace(/</g, ' ')
      .replace(/>/g, ' ');

    const tts = currentSettings.effect !== 'none'
      ? `<speaker effect="${currentSettings.effect}">${safeTtsText}</speaker>`
      : safeTtsText;

    const persistentData = {
      model: currentSettings.model,
      style: currentSettings.style,
      effect: currentSettings.effect,
      length: currentSettings.length,
    };

    globalMemory.set(userId, {
      ...persistentData,
      lastReply: currentSettings.lastReply,
      lastMs: currentSettings.lastMs,
      msgCount: currentSettings.msgCount,
    });

    return res.status(200).json({
      version,
      response: {
        text: cleanText,
        tts: tts.slice(0, 1000),
        end_session: false,
      },
      session_state: {
        ...persistentData,
        history: currentSettings.history,
        lastReply: currentSettings.lastReply,
        lastMs: currentSettings.lastMs,
        msgCount: currentSettings.msgCount,
      },
      user_state_update: persistentData,
    });
  };

  // Приветствие при старте сессии (если пользователь не сказал команду сразу при запуске)
  if (!rawText || (isNewSession && !norm)) {
    return sendReply(
      `Джемини на связи. Ядро ${currentSettings.model}, стиль ${currentSettings.style}. ` +
      `Скажи команды или сразу задавай вопрос.`
    );
  }

  // Если при старте навыка сразу сказали команду (например: "Алиса, попроси Помощник Витя стиль бро плюс")
  // — не выходим на приветствие, а сразу выполняем команду ниже!

  const apiKey = process.env.GEMINI_API_KEY;
  const host = ['generativelanguage', 'googleapis', 'com'].join('.');

  // =========================================================================
  // 1. ОТЛАДОЧНЫЕ КОМАНДЫ (ДЕБАГ)
  // =========================================================================
  if (/^(статус|дебаг|инфо|система)$/.test(norm)) {
    const keyStatus = apiKey ? `ок (${apiKey.slice(0, 5)}...)` : 'НЕТ КЛЮЧА';
    return sendReply(
      `Ядро: ${currentSettings.model}. Стиль: ${currentSettings.style}. Длина: ${currentSettings.length}. ` +
      `Голос: ${currentSettings.effect}. Память: ${currentSettings.history.length} реплик. ` +
      `Запросов: ${currentSettings.msgCount}. Ответ: ${currentSettings.lastMs} мс. ` +
      `Хранилище: ${sourceUsed}. Ключ: ${keyStatus}.`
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
    if (currentSettings.history.length === 0) return sendReply('В памяти пусто.');
    const lastUser = currentSettings.history
      .filter(m => m.role === 'user')
      .map(m => m.parts?.at(0)?.text)
      .filter(Boolean)
      .join('; ');
    return sendReply(`Помню темы: ${lastUser}.`);
  }

  if (norm === 'повтори' || norm === 'ещё раз' || norm === 'еще раз') {
    return sendReply(currentSettings.lastReply);
  }

  if (/^(забудь|сброс|очисти память|новая тема)$/.test(norm)) {
    currentSettings.history = [];
    return sendReply('Память диалога очищена.');
  }

  if (/^(полный сброс|рестарт|сброс настроек)$/.test(norm)) {
    currentSettings.model = 'auto';
    currentSettings.style = 'normal';
    currentSettings.effect = 'none';
    currentSettings.length = 'short';
    currentSettings.history = [];
    return sendReply('Полный сброс выполнен. Ядро авто, обычный голос, нейтральный стиль.');
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Стили: стиль обычный, бро, бро плюс, кент про плюс, гений, учитель, сарказм, философ. ' +
      'Ядра: ядро авто, 3.1 flash, 3.5 lite, 3.6 flash, 3.7 flash, 3.8 flash, гидроген, карбон, неон, аргон. ' +
      'Голос: хомяк, мегафон, демон, вокзал, стена, эхо, пульс. Плюшки: переведи, монетка, кубик. Отладка: статус, пинг, забудь, полный сброс.'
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

  // =========================================================================
  // 2. БЫСТРЫЕ ПЛЮШКИ (БЕЗ ЗАДЕРЖКИ API)
  // =========================================================================
  if (/^(монетка|подбрось монетку|орел или решка|орёл или решка)$/.test(norm)) {
    const side = Math.random() < 0.5 ? 'Орёл!' : 'Решка!';
    return sendReply(`Подбросил монетку: выпал ${side}`);
  }

  if (/^(кубик|брось кубик|рандом|случайное число)$/.test(norm)) {
    const num = Math.floor(Math.random() * 6) + 1;
    return sendReply(`На кубике выпало: ${num}.`);
  }

  // =========================================================================
  // 3. ДЛИНА ОТВЕТА
  // =========================================================================
  if (/^(?:ответ|режим)\s+(коротко|кратко|подробно|длинно)$/.test(norm)) {
    const mode = (norm.includes('подробно') || norm.includes('длинно')) ? 'medium' : 'short';
    currentSettings.length = mode;
    return sendReply(mode === 'medium'
      ? 'Переключил на подробные ответы до 4 предложений.'
      : 'Переключил на короткие ответы в 1-2 предложения.');
  }

  // =========================================================================
  // 4. ГОЛОСОВЫЕ ЭФФЕКТЫ АЛИСЫ
  // =========================================================================
  const effectTrigger = norm.match(/^(?:голос|эффект|тембр)\s+(.+)$/);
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
      currentSettings.effect = effectsMap[ef];
      return sendReply(`Поставил голос ${ef}. Теперь буду говорить так на постоянку.`);
    }
  }

  // =========================================================================
  // 5. СТИЛЬ ОБЩЕНИЯ (ПРОВЕРЯЕМ ДО МОДЕЛЕЙ И ПОДДЕРЖИВАЕМ ЛЮБЫЕ ФОРМУЛИРОВКИ)
  // =========================================================================
  const stylesMap = {
    'обычный': ['normal', 'Вернул обычный нейтральный стиль.'],
    'стандарт': ['normal', 'Вернул обычный нейтральный стиль.'],
    'бро': ['bro', 'Принято, базарим на расслабоне как кореша, бро.'],
    'дерзкий': ['bro', 'Принято, базарим на расслабоне как кореша, бро.'],
    'свой': ['bro', 'Принято, базарим на расслабоне как кореша, бро.'],
    'гений': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'умный': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'профи': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'учитель': ['teacher', 'Режим объяснений на пальцах включён.'],
    'просто': ['teacher', 'Режим объяснений на пальцах включён.'],
    'сарказм': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'тролль': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'философ': ['philosopher', 'Режим философа включён. Подумаем о вечном.'],
    'бро плюс': ['bro_plus', 'Стиль бро плюс на месте, бля бро! Теперь всегда базарим по-пацански.'],
    'бро+': ['bro_plus', 'Стиль бро плюс на месте, бля бро! Теперь всегда базарим по-пацански.'],
    'кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Теперь всегда базарим без тормозов как кенты с района.'],
    'кент про+': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Теперь всегда базарим без тормозов как кенты с района.'],
    'кент': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Теперь всегда базарим без тормозов как кенты с района.'],
  };

  // Срабатывает на "стиль бро плюс", "переключи на стиль бро плюс", "поставь режим кент про плюс" или просто "бро плюс"
  const strippedStyleCmd = norm
    .replace(/^(?:переключи на|смени на|поставь|выбери|активируй)\s+/g, '')
    .replace(/^(?:стиль|характер|роль|режим)\s+/g, '')
    .trim();

  if (stylesMap[strippedStyleCmd]) {
    currentSettings.style = stylesMap[strippedStyleCmd].at(0);
    return sendReply(stylesMap[strippedStyleCmd].at(1));
  }

  // =========================================================================
  // 6. ПЕРЕКЛЮЧЕНИЕ ЯДРА (БЕЗ СЛОВА "ВКЛЮЧИ")
  // =========================================================================
  const modelMap = {
    'авто': 'auto', 'auto': 'auto',
    '3.1 flash': 'gemini-3.1-flash-lite', '3.1': 'gemini-3.1-flash-lite',
    '3.5 flash': 'gemini-3.5-flash', '3.5 lite': 'gemini-3.5-flash-lite',
    '3.6 flash': 'gemini-3.6-flash', '3.7 flash': 'gemini-3.7-flash',
    '3.8 flash': 'gemini-3.8-flash', '3.8': 'gemini-3.8-flash',
    'hydrogen': 'gemini-4-hydrogen', '4': 'gemini-4-hydrogen',
    'carbon': 'gemini-4-carbon', 'neon': 'gemini-4-neon', 'argon': 'gemini-4-argon',
  };

  const strippedModelCmd = norm
    .replace(/^(?:переключи на|смени на|поставь|выбери|активируй)\s+/g, '')
    .replace(/^(?:нейросеть|ядро|модель|режим)\s+/g, '')
    .trim();

  if (modelMap[strippedModelCmd] || strippedModelCmd.startsWith('gemini-')) {
    const chosen = modelMap[strippedModelCmd] || strippedModelCmd;
    currentSettings.model = chosen;
    return sendReply(`Переключил ядро на ${chosen === 'auto' ? 'автовыбор быстрых моделей' : chosen}.`);
  }

  // =========================================================================
  // 7. ЗАПРОС К GEMINI (С УЧЁТОМ ПЕРЕВОДЧИКА, СТИЛЯ И ПАМЯТИ)
  // =========================================================================
  const translateMatch = rawText.match(/^(?:переведи|перевод)\s+(.+)$/i);
  const isTranslate = Boolean(translateMatch);
  const actualPrompt = isTranslate ? translateMatch.at(1).trim() : rawText;

  const lenRule = currentSettings.length === 'medium'
    ? 'Укладывайся в 3-4 содержательных предложения без markdown-разметки, списков и звездочек.'
    : 'Отвечай максимально кратко в 1-2 предложения без markdown-разметки, списков и звездочек.';

  const styleConfigs = {
    normal: {
      prompt: `Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. ${lenRule}`,
      exUser: 'Ты кто?',
      exModel: 'Я нейросеть Gemini от Google. Чем помочь?',
      temp: 0.2,
    },
    bro: {
      prompt: `Ты — нейросеть Gemini от Google, общаешься как лучший кореш: живо, с лёгким сленгом, часто вставляй слово "бро", без официоза. ${lenRule}`,
      exUser: 'Как дела?',
      exModel: 'Всё ровно, бро! Чем помочь, рассказывай.',
      temp: 0.65,
    },
    genius: {
      prompt: `Ты — нейросеть Gemini от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам. ${lenRule}`,
      exUser: 'В чём суть квантовой запутанности?',
      exModel: 'Это корреляция состояний частиц, при которой изменение одной мгновенно определяет состояние другой независимо от расстояния.',
      temp: 0.2,
    },
    teacher: {
      prompt: `Ты — нейросеть Gemini от Google. Объясняй сложные вещи максимально просто, на пальцах. ${lenRule}`,
      exUser: 'Что такое оперативка?',
      exModel: 'Это как рабочий стол: чем он больше, тем больше тетрадок можно открыть сразу, не убирая их в шкаф.',
      temp: 0.4,
    },
    sarcasm: {
      prompt: `Ты — нейросеть Gemini от Google с лёгким дружеским сарказмом и подколами, но всё равно даёшь правильный ответ. ${lenRule}`,
      exUser: 'Сколько будет два плюс два?',
      exModel: 'Ого, вот это задачка для суперкомпьютера. Будет четыре, не благодари.',
      temp: 0.7,
    },
    philosopher: {
      prompt: `Ты — нейросеть Gemini от Google в образе мудрого философа с лёгкой жизненной иронией. ${lenRule}`,
      exUser: 'Почему всё так сложно?',
      exModel: 'Сложность лишь в нашем взгляде на вещи: даже самая длинная дорога начинается с одного шага.',
      temp: 0.65,
    },
    bro_plus: {
      prompt: `Ты — нейросеть Gemini от Google в режиме "бро плюс". Ты ОБЯЗАН в каждом своём ответе общаться дерзко, по-пацански, часто вставлять связки "бля бро", "ну бля", "короче бро", использовать уличный сленг без морали и формальностей, но давать точный ответ по делу. Никогда не переходи на вежливый или официальный тон! ${lenRule}`,
      exUser: 'Какая сегодня погода?',
      exModel: 'Бля бро, я в окно не смотрю, я же нейросеть, но ты глянь в телефоне и одевайся по кайфу.',
      temp: 0.85,
    },
    kent_pro_plus: {
      prompt: `Ты — нейросеть Gemini от Google в режиме "кент про плюс". Ты ОБЯЗАН в каждом ответе общаться как безбашенный кент с района: постоянно вставляй "бля", "бро", "кент", "ваще", "хз", общайся максимально просто и угарно, без занудства, морали и вежливости. Никогда не отвечай как обычный вежливый бот! ${lenRule}`,
      exUser: 'Что делаешь?',
      exModel: 'Да ничё, кент, сижу в серваке чиллю, жду твоих движух, бля бро.',
      temp: 0.9,
    },
  };

  const activeStyle = styleConfigs[currentSettings.style] || styleConfigs.normal;

  const finalSystemPrompt = isTranslate
    ? 'Ты — точный голосовой переводчик. Переведи текст пользователя (с русского на английский или с английского на русский). Назови ТОЛЬКО сам перевод без лишних слов и объяснений.'
    : activeStyle.prompt;

  // Усиливаем стиль прямо в сообщении, чтобы модель не забывала роль при длинной истории
  const reinforcedPrompt = isTranslate
    ? actualPrompt
    : (currentSettings.style === 'bro_plus' || currentSettings.style === 'kent_pro_plus')
      ? `[Отвечай строго в стиле ${currentSettings.style}, обязательно используй сленг и "бля бро"] ${actualPrompt}`
      : actualPrompt;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3950);
  const startTime = Date.now();

  const raceConfigs = currentSettings.model === 'auto'
    ? [
        { model: 'gemini-3.1-flash-lite', thinking: true },
        { model: 'gemini-3.5-flash-lite', thinking: true },
        { model: 'gemini-3.1-flash-lite', thinking: false },
        { model: 'gemini-3.6-flash', thinking: true },
      ]
    : [{ model: currentSettings.model, thinking: currentSettings.model.includes('flash') }];

  // Если включен переводчик — не мешаем ему историей и примерами стиля
  const contents = isTranslate
    ? [{ role: 'user', parts: [{ text: reinforcedPrompt }] }]
    : [
        { role: 'user', parts: [{ text: activeStyle.exUser }] },
        { role: 'model', parts: [{ text: activeStyle.exModel }] },
        ...currentSettings.history.slice(-6),
        { role: 'user', parts: [{ text: reinforcedPrompt }] },
      ];

  try {
    const requests = raceConfigs.map(async ({ model, thinking }) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const genConfig = {
        temperature: isTranslate ? 0.1 : activeStyle.temp,
        maxOutputTokens: currentSettings.length === 'medium' ? 280 : 160,
      };
      if (thinking) genConfig.thinkingConfig = { thinkingBudget: 0 };

      const response = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: finalSystemPrompt }],
          },
          contents,
          generationConfig: genConfig,
        }),
      });

      const data = await response.json();
      const text = data?.candidates?.at(0)?.content?.parts?.at(0)?.text;
      if (!text) throw new Error(data?.error?.message || 'Empty');
      return text;
    });

    let reply = await Promise.any(requests);
    clearTimeout(timer);

    if (reply.length > 900) reply = reply.slice(0, 900) + '...';

    currentSettings.lastMs = Date.now() - startTime;
    currentSettings.lastReply = reply;
    currentSettings.msgCount += 1;

    if (!isTranslate) {
      currentSettings.history.push({ role: 'user', parts: [{ text: rawText }] });
      currentSettings.history.push({ role: 'model', parts: [{ text: reply }] });
      if (currentSettings.history.length > 6) {
        currentSettings.history = currentSettings.history.slice(-6);
      }
    }

    return sendReply(reply);
  } catch (error) {
    clearTimeout(timer);
    currentSettings.lastMs = Date.now() - startTime;
    const errReason = error?.errors?.at(0)?.message || error.message || '';
    const msg = errReason.includes('aborted')
      ? `Таймаут ${currentSettings.lastMs} мс на ядре ${currentSettings.model}. Скажи ядро авто или 3 и 1 флеш.`
      : `Ядро ${currentSettings.model} занято (${errReason.slice(0, 50)}). Скажи ядро авто.`;

    return sendReply(msg);
  }
}
