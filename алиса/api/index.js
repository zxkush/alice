export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const { request, session, state, version } = req.body;
  const rawText = (request?.original_utterance || '').trim();

  // Восстанавливаем состояние сессии
  const sessionState = {
    model: state?.session?.model || 'auto',
    style: state?.session?.style || 'normal',
    effect: state?.session?.effect || 'none',
    history: Array.isArray(state?.session?.history) ? state.session.history : [],
    lastReply: state?.session?.lastReply || 'Я ещё ничего не отвечал.',
    lastMs: state?.session?.lastMs || 0,
  };

  // Функция упаковки ответа с учетом голосового эффекта Алисы
  const sendReply = (text) => {
    const tts = sessionState.effect !== 'none'
      ? `<speaker effect="${sessionState.effect}">${text}</speaker>`
      : text;

    return res.status(200).json({
      version,
      response: {
        text: text.slice(0, 1000),
        tts: tts.slice(0, 1000),
        end_session: false,
      },
      session_state: sessionState,
    });
  };

  if (!rawText || session?.new) {
    return sendReply('Джемини на связи. Режим авто. Скажи команды, чтобы узнать фишки, или сразу спрашивай.');
  }

  // Нормализуем голосовую транскрибацию Алисы (убираем слэши, "3 и 1" -> "3.1", "флэш" -> "flash")
  const norm = rawText
    .toLowerCase()
    .replace(/^\/+|слэш\s*/g, '')
    .replace(/(\d)\s+и\s+(\d)/g, '$1.$2')
    .replace(/флэш|флеш/g, 'flash')
    .replace(/лайт/g, 'lite')
    .replace(/гидроген|хайдроген/g, 'hydrogen')
    .replace(/карбон/g, 'carbon')
    .replace(/неон/g, 'neon')
    .trim();

  const apiKey = process.env.GEMINI_API_KEY;
  const host = ['generativelanguage', 'googleapis', 'com'].join('.');

  // 1. ОТЛАДОЧНЫЕ КОМАНДЫ
  if (/^(статус|дебаг|инфо)$/.test(norm)) {
    const keyStatus = apiKey ? `ок (${apiKey.slice(0, 5)}...)` : 'НЕТ КЛЮЧА';
    return sendReply(
      `Модель: ${sessionState.model}. Стиль: ${sessionState.style}. Голос: ${sessionState.effect}. ` +
      `В памяти: ${sessionState.history.length} реплик. Прошлый ответ: ${sessionState.lastMs} мс. Ключ: ${keyStatus}.`
    );
  }

  if (norm === 'пинг') {
    const t0 = Date.now();
    try {
      await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      const ms = Date.now() - t0;
      return sendReply(`Пинг до серверов Гугла: ${ms} миллисекунд. Всё летает.`);
    } catch (e) {
      return sendReply(`Ошибка пинга: ${e.message}`);
    }
  }

  if (norm === 'повтори') {
    return sendReply(sessionState.lastReply);
  }

  if (/^(забудь|сброс|очисти память)$/.test(norm)) {
    sessionState.history = [];
    return sendReply('Память диалога очищена. Начинаем с чистого листа.');
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Модели: включи авто, 3.1 flash, 3.5 lite, 3.8 flash, hydrogen или carbon. ' +
      'Стили: стиль бро, гений, обычный. Голос: хомяк, мегафон, демон, вокзал. ' +
      'Отладка: статус, пинг, повтори, забудь, модели.'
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
      return sendReply('Ошибка получения списка: ' + e.message);
    }
  }

  // 2. СМЕНА ГОЛОСОВОГО ЭФФЕКТА АЛИСЫ (без слэша)
  const effectTrigger = norm.match(/^(?:голос|эффект)\s+(.+)$/);
  if (effectTrigger) {
    const ef = effectTrigger[1].trim();
    const effectsMap = {
      'обычный': 'none',
      'нормальный': 'none',
      'хомяк': 'hamster',
      'хомяка': 'hamster',
      'мегафон': 'megaphone',
      'рупор': 'megaphone',
      'демон': 'pitch_down',
      'демона': 'pitch_down',
      'низкий': 'pitch_down',
      'вокзал': 'train_announce',
      'стена': 'behind_the_wall',
      'эхо': 'psychodelic',
      'пульс': 'pulse',
    };
    if (effectsMap[ef]) {
      sessionState.effect = effectsMap[ef];
      return sendReply(`Готово, переключил голос на режим ${ef}. Как звучит?`);
    }
  }

  // 3. СМЕНА ХАРАКТЕРА / СТИЛЯ ИИ (без слэша)
  const styleTrigger = norm.match(/^(?:стиль|характер)\s+(.+)$/);
  if (styleTrigger) {
    const st = styleTrigger[1].trim();
    if (st === 'бро' || st === 'дерзкий' || st === 'свой') {
      sessionState.style = 'bro';
      return sendReply('Принято, базарим на расслабоне как кореша.');
    }
    if (st === 'гений' || st === 'умный' || st === 'профи') {
      sessionState.style = 'genius';
      return sendReply('Режим гения активирован. Отвечаю чётко и по делу.');
    }
    if (st === 'обычный' || st === 'стандарт') {
      sessionState.style = 'normal';
      return sendReply('Вернул обычный нейтральный стиль.');
    }
  }

  // 4. ПЕРЕКЛЮЧЕНИЕ МОДЕЛИ ГОЛОСОМ (без слэша)
  const modelMap = {
    'авто': 'auto',
    'auto': 'auto',
    '3.1 flash': 'gemini-3.1-flash-lite',
    '3.1': 'gemini-3.1-flash-lite',
    '3.5 flash': 'gemini-3.5-flash',
    '3.5 lite': 'gemini-3.5-flash-lite',
    '3.8 flash': 'gemini-3.8-flash',
    '3.8': 'gemini-3.8-flash',
    'hydrogen': 'gemini-4-hydrogen',
    '4': 'gemini-4-hydrogen',
    'carbon': 'gemini-4-carbon',
    'neon': 'gemini-4-neon',
  };

  // Срабатывает на "включи гидроген", "поставь 3.1 flash", "модель карбон" или просто "гидроген"
  const strippedModelCmd = norm.replace(/^(?:включи|поставь|выбери|переключи на|модель|режим)\s+/g, '').trim();
  if (modelMap[strippedModelCmd] || strippedModelCmd.startsWith('gemini-')) {
    const chosen = modelMap[strippedModelCmd] || strippedModelCmd;
    sessionState.model = chosen;
    return sendReply(`Переключил на ${chosen === 'auto' ? 'автовыбор быстрых моделей' : chosen}.`);
  }

  // 5. ЗАПРОС К GEMINI С УЧЁТОМ ПАМЯТИ И СТИЛЯ
  const stylePrompts = {
    normal: 'Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. Отвечай максимально кратко в 1-2 предложения без разметки, списков и звездочек.',
    bro: 'Ты — нейросеть Gemini от Google, но общаешься как лучший кореш: живо, с лёгким сленгом, без занудства и официоза. Отвечай кратко в 1-2 предложения без разметки и звездочек.',
    genius: 'Ты — нейросеть Gemini от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам в 2-3 предложения без разметки и звездочек.',
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3950);
  const startTime = Date.now();

  const targetModels = sessionState.model === 'auto'
    ? ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3.8-flash']
    : [sessionState.model];

  // Формируем историю: якорь роли + последние 6 сообщений + текущий вопрос
  const contents = [
    { role: 'user', parts: [{ text: 'Ты кто?' }] },
    { role: 'model', parts: [{ text: 'Я нейросеть Gemini от Google. Чем помочь?' }] },
    ...sessionState.history.slice(-6),
    { role: 'user', parts: [{ text: rawText }] },
  ];

  try {
    const requests = targetModels.map(async (model) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: stylePrompts[sessionState.style] || stylePrompts.normal }],
          },
          contents,
          generationConfig: {
            temperature: sessionState.style === 'bro' ? 0.6 : 0.2,
            maxOutputTokens: 180,
          },
        }),
      });

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error(data?.error?.message || 'Empty');
      return text;
    });

    let reply = await Promise.any(requests);
    clearTimeout(timer);

    if (reply.length > 900) reply = reply.slice(0, 900) + '...';

    // Сохраняем в память сессии и замеряем время
    sessionState.lastMs = Date.now() - startTime;
    sessionState.lastReply = reply;
    sessionState.history.push({ role: 'user', parts: [{ text: rawText }] });
    sessionState.history.push({ role: 'model', parts: [{ text: reply }] });
    if (sessionState.history.length > 6) {
      sessionState.history = sessionState.history.slice(-6);
    }

    return sendReply(reply);
  } catch (error) {
    clearTimeout(timer);
    sessionState.lastMs = Date.now() - startTime;
    const errReason = error?.errors?.[0]?.message || error.message || '';
    const msg = errReason.includes('aborted')
      ? `Таймаут ${sessionState.lastMs} мс на модели ${sessionState.model}. Скажи включи авто или 3 и 1 флеш.`
      : `Модель ${sessionState.model} занята (${errReason.slice(0, 60)}). Скажи включи авто.`;

    return sendReply(msg);
  }
}
