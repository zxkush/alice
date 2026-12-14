export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const { request, session, state, version } = req.body;
  const rawText = (request?.original_utterance || '').trim();

  // Состояние сессии Алисы
  const sessionState = {
    model: state?.session?.model || 'auto',
    style: state?.session?.style || 'normal',
    effect: state?.session?.effect || 'none',
    length: state?.session?.length || 'short',
    history: Array.isArray(state?.session?.history) ? state.session.history : [],
    lastReply: state?.session?.lastReply || 'Я ещё ничего не отвечал.',
    lastModelUsed: state?.session?.lastModelUsed || 'нет',
    lastMs: state?.session?.lastMs || 0,
    msgCount: state?.session?.msgCount || 0,
  };

  // Упаковка ответа с голосовыми эффектами Алисы
  const sendReply = (text) => {
    const cleanText = String(text || 'Пустой ответ').slice(0, 1000);
    const tts = sessionState.effect !== 'none'
      ? `<speaker effect="${sessionState.effect}">${cleanText}</speaker>`
      : cleanText;

    return res.status(200).json({
      version,
      response: {
        text: cleanText,
        tts: tts.slice(0, 1000),
        end_session: false,
      },
      session_state: sessionState,
    });
  };

  if (!rawText || session?.new) {
    return sendReply('Джемини на связи. Ядро авто. Скажи команды, чтобы узнать все фишки, или сразу задавай вопрос.');
  }

  // Нормализация голосового ввода (убираем слэши, "3 и 1" -> "3.1", фонетику)
  const norm = rawText
    .toLowerCase()
    .replace(/^\/+|слэш\s*/g, '')
    .replace(/(\d)\s+и\s+(\d)/g, '$1.$2')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/флэш|флеш/g, 'flash')
    .replace(/лайт/g, 'lite')
    .replace(/про/g, 'pro')
    .replace(/превью/g, 'preview')
    .replace(/омни/g, 'omni')
    .replace(/нано банана|нанобанана/g, 'nano-banana')
    .replace(/гидроген|хайдроген/g, 'hydrogen')
    .replace(/карбон/g, 'carbon')
    .replace(/неон/g, 'neon')
    .replace(/аргон/g, 'argon')
    .replace(/антигравити/g, 'antigravity')
    .replace(/дип ресерч|дипресерч/g, 'deep-research')
    .trim();

  const apiKey = process.env.GEMINI_API_KEY;
  const host = ['generativelanguage', 'googleapis', 'com'].join('.');

  // =========================================================================
  // 1. ОТЛАДОЧНЫЕ КОМАНДЫ (ДЕБАГ)
  // =========================================================================
  if (/^(статус|дебаг|инфо|система)$/.test(norm)) {
    const keyStatus = apiKey ? `ок (${apiKey.slice(0, 5)}...)` : 'НЕТ КЛЮЧА';
    return sendReply(
      `Ядро: ${sessionState.model}. Сработала: ${sessionState.lastModelUsed}. Стиль: ${sessionState.style}. ` +
      `Длина: ${sessionState.length}. Голос: ${sessionState.effect}. Память: ${sessionState.history.length} реплик. ` +
      `Запросов: ${sessionState.msgCount}. Ответ за: ${sessionState.lastMs} мс. Ключ: ${keyStatus}.`
    );
  }

  if (norm === 'пинг' || norm === 'проверка связи') {
    const t0 = Date.now();
    try {
      await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      return sendReply(`Пинг от Версела до Гугла: ${Date.now() - t0} миллисекунд. Канал чистый.`);
    } catch (e) {
      return sendReply(`Ошибка пинга: ${e.message}`);
    }
  }

  if (norm === 'память' || norm === 'история') {
    if (sessionState.history.length === 0) return sendReply('В памяти сейчас пусто.');
    const lastUser = sessionState.history
      .filter(m => m.role === 'user')
      .map(m => m.parts.at(0)?.text)
      .join('; ');
    return sendReply(`Помню последние темы: ${lastUser}.`);
  }

  if (norm === 'повтори' || norm === 'ещё раз' || norm === 'еще раз') {
    return sendReply(sessionState.lastReply);
  }

  if (/^(забудь|сброс|очисти память|новая тема)$/.test(norm)) {
    sessionState.history = [];
    return sendReply('Память диалога стёрта. Начинаем с чистого листа.');
  }

  if (/^(полный сброс|рестарт|сброс настроек)$/.test(norm)) {
    sessionState.model = 'auto';
    sessionState.style = 'normal';
    sessionState.effect = 'none';
    sessionState.length = 'short';
    sessionState.history = [];
    return sendReply('Полный сброс выполнен. Ядро авто, обычный голос, память чистая.');
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Ядра: нейросеть авто, 3.1 flash, 3.5 flash, 3.5 lite, 3.6, 3.7, 3.8 flash, 3.1 pro, omni, гидроген, карбон, неон, аргон. ' +
      'Стили: стиль бро, гений, учитель, сарказм, обычный. Длина: ответ коротко или подробно. ' +
      'Голос: хомяк, мегафон, демон, вокзал, эхо, стена, пульс. Отладка: статус, пинг, память, повтори, забудь, полный сброс, модели.'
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
  // 2. ДЛИНА ОТВЕТА ("ответ коротко" / "ответ подробно")
  // =========================================================================
  if (/^(?:ответ|режим)\s+(коротко|кратко|подробно|длинно)$/.test(norm)) {
    const mode = norm.includes('подробно') || norm.includes('длинно') ? 'medium' : 'short';
    sessionState.length = mode;
    return sendReply(mode === 'medium'
      ? 'Переключил на подробные ответы до 4 предложений.'
      : 'Переключил на короткие ответы в 1-2 предложения.');
  }

  // =========================================================================
  // 3. ГОЛОСОВЫЕ ЭФФЕКТЫ АЛИСЫ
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
      sessionState.effect = effectsMap[ef];
      return sendReply(`Поставил голос ${ef}. Как слышно?`);
    }
  }

  // =========================================================================
  // 4. СТИЛЬ ОБЩЕНИЯ / ИНТЕЛЛЕКТ
  // =========================================================================
  const styleTrigger = norm.match(/^(?:стиль|характер|роль)\s+(.+)$/);
  if (styleTrigger) {
    const st = styleTrigger.at(1).trim();
    const stylesMap = {
      'обычный': ['normal', 'Вернул обычный нейтральный стиль.'],
      'стандарт': ['normal', 'Вернул обычный нейтральный стиль.'],
      'бро': ['bro', 'Принято, базарим на расслабоне как кореша.'],
      'дерзкий': ['bro', 'Принято, базарим на расслабоне как кореша.'],
      'свой': ['bro', 'Принято, базарим на расслабоне как кореша.'],
      'гений': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'умный': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'профи': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'учитель': ['teacher', 'Режим объяснений на пальцах включён.'],
      'просто': ['teacher', 'Режим объяснений на пальцах включён.'],
      'сарказм': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
      'тролль': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    };
    if (stylesMap[st]) {
      sessionState.style = stylesMap[st].at(0);
      return sendReply(stylesMap[st].at(1));
    }
  }

  // =========================================================================
  // 5. ПЕРЕКЛЮЧЕНИЕ ЯДРА (БЕЗ СЛОВА "ВКЛЮЧИ", ВСЕ МОДЕЛИ ИЗ СПИСКА)
  // =========================================================================
  const modelMap = {
    'авто': 'auto',
    'auto': 'auto',
    // Линейка 3.1
    '3.1 flash': 'gemini-3.1-flash-lite',
    '3.1 flash lite': 'gemini-3.1-flash-lite',
    '3.1 lite': 'gemini-3.1-flash-lite',
    '3.1': 'gemini-3.1-flash-lite',
    '3.1 flash lite preview': 'gemini-3.1-flash-lite-preview',
    '3.1 pro': 'gemini-3.1-pro-preview-customtools',
    // Линейка 3.5 - 3.8
    '3.5 flash': 'gemini-3.5-flash',
    '3.5': 'gemini-3.5-flash',
    '3.5 lite': 'gemini-3.5-flash-lite',
    '3.5 flash lite': 'gemini-3.5-flash-lite',
    '3.6 flash': 'gemini-3.6-flash',
    '3.6': 'gemini-3.6-flash',
    '3.7 flash': 'gemini-3.7-flash',
    '3.7': 'gemini-3.7-flash',
    '3.8 flash': 'gemini-3.8-flash',
    '3.8': 'gemini-3.8-flash',
    // Линейка Omni
    'omni': 'gemini-omni-1.2-flash',
    'omni 1.2': 'gemini-omni-1.2-flash',
    'omni 1.1': 'gemini-omni-1.1-flash',
    'omni preview': 'gemini-omni-flash-preview',
    // Линейка Gemini 4 (Hydrogen, Carbon, Neon, Argon)
    'hydrogen': 'gemini-4-hydrogen',
    '4': 'gemini-4-hydrogen',
    'carbon': 'gemini-4-carbon',
    'neon': 'gemini-4-neon',
    'argon': 'gemini-4-argon',
    // Спецмодели из ключа
    'antigravity': 'antigravity-preview-latest',
    'deep-research': 'deep-research-max-preview-04-2026',
    'robotics': 'gemini-robotics-er-2-preview',
  };

  const strippedModelCmd = norm
    .replace(/^(?:нейросеть|ядро|переключи на|смени на|поставь|выбери|модель|режим)\s+/g, '')
    .trim();

  if (modelMap[strippedModelCmd] || /^(gemini-|antigravity-|deep-research|nano-banana|lyria-)/.test(strippedModelCmd)) {
    const chosen = modelMap[strippedModelCmd] || strippedModelCmd;
    sessionState.model = chosen;
    return sendReply(`Переключил ядро на ${chosen === 'auto' ? 'автовыбор быстрых моделей' : chosen}.`);
  }

  // =========================================================================
  // 6. ЗАПРОС К GEMINI (С ПАРАЛЛЕЛЬНОЙ ГОНКОЙ В РЕЖИМЕ AUTO)
  // =========================================================================
  const lenRule = sessionState.length === 'medium'
    ? 'Укладывайся в 3-4 содержательных предложения без разметки, списков и звездочек.'
    : 'Отвечай максимально кратко в 1-2 предложения без разметки, списков и звездочек.';

  const stylePrompts = {
    normal: `Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. ${lenRule}`,
    bro: `Ты — нейросеть Gemini от Google, общаешься как лучший кореш: живо, с лёгким сленгом, без официоза. ${lenRule}`,
    genius: `Ты — нейросеть Gemini от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам. ${lenRule}`,
    teacher: `Ты — нейросеть Gemini от Google. Объясняй сложные вещи максимально просто, на пальцах. ${lenRule}`,
    sarcasm: `Ты — нейросеть Gemini от Google с лёгким дружеским сарказмом, но всё равно даёшь точный ответ. ${lenRule}`,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3950);
  const startTime = Date.now();

  // В режиме auto запускаем гонку сразу по 4 быстрым моделям с thinkingBudget: 0 + страховочным без thinkingConfig
  const raceConfigs = sessionState.model === 'auto'
    ? [
        { model: 'gemini-3.1-flash-lite', thinking: true },
        { model: 'gemini-3.5-flash-lite', thinking: true },
        { model: 'gemini-3.1-flash-lite', thinking: false },
        { model: 'gemini-3.6-flash', thinking: true },
        { model: 'gemini-omni-1.2-flash', thinking: false },
      ]
    : [
        { model: sessionState.model, thinking: true },
        { model: sessionState.model, thinking: false },
      ];

  const contents = [
    { role: 'user', parts: [{ text: 'Ты кто?' }] },
    { role: 'model', parts: [{ text: 'Я нейросеть Gemini от Google. Чем помочь?' }] },
    ...sessionState.history.slice(-6),
    { role: 'user', parts: [{ text: rawText }] },
  ];

  try {
    const requests = raceConfigs.map(async ({ model, thinking }) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const genConfig = {
        temperature: ['bro', 'sarcasm'].includes(sessionState.style) ? 0.65 : 0.2,
        maxOutputTokens: sessionState.length === 'medium' ? 280 : 160,
      };
      if (thinking) {
        genConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const reqOptions = {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: stylePrompts[sessionState.style] || stylePrompts.normal }] },
          contents,
          generationConfig: genConfig,
        }),
      };

      const response = await fetch(url, reqOptions);
      const data = await response.json();
      const text = data?.candidates?.at(0)?.content?.parts?.at(0)?.text;
      if (!text) throw new Error(data?.error?.message || 'Empty');
      return { text, model };
    });

    const winner = await Promise.any(requests);
    clearTimeout(timer);

    let reply = winner.text;
    if (reply.length > 900) reply = reply.slice(0, 900) + '...';

    sessionState.lastMs = Date.now() - startTime;
    sessionState.lastReply = reply;
    sessionState.lastModelUsed = winner.model;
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
      ? `Таймаут ${sessionState.lastMs} мс на ядре ${sessionState.model}. Скажи ядро авто или 3 и 1 флеш.`
      : `Ядро ${sessionState.model} занято (${errReason.slice(0, 50)}). Скажи ядро авто.`;

    return sendReply(msg);
  }
}
