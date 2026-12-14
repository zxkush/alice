export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const { request, session, state, version } = req.body || {};
  const rawText = String(request?.original_utterance || '').trim();

  const sessionState = {
    model: state?.session?.model || 'auto',
    style: state?.session?.style || 'normal',
    effect: state?.session?.effect || 'none',
    length: state?.session?.length || 'short',
    history: Array.isArray(state?.session?.history) ? state.session.history : [],
    lastReply: state?.session?.lastReply || 'Я ещё ничего не отвечал.',
    lastMs: state?.session?.lastMs || 0,
    msgCount: state?.session?.msgCount || 0,
  };

  const sendReply = (text, endSession = false) => {
    const cleanText = String(text || 'Пустой ответ').slice(0, 1000);
    const tts = sessionState.effect !== 'none'
      ? `<speaker effect="${sessionState.effect}">${cleanText}</speaker>`
      : cleanText;

    return res.status(200).json({
      version: version || '1.0',
      response: {
        text: cleanText,
        tts: tts.slice(0, 1000),
        end_session: endSession,
      },
      session_state: sessionState,
    });
  };

  if (!rawText || session?.new) {
    return sendReply('Джемини на связи. Ядро авто. Скажи команды или сразу задавай вопрос.');
  }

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
    .trim();

  const apiKey = process.env.GEMINI_API_KEY;
  const host = ['generativelanguage', 'googleapis', 'com'].join('.');

  // 1. ОТЛАДКА И ПЛЮШКИ
  if (/^(статус|дебаг|инфо|система)$/.test(norm)) {
    const keyStatus = apiKey ? `ок (${apiKey.slice(0, 5)}...)` : 'НЕТ КЛЮЧА';
    return sendReply(
      `Ядро: ${sessionState.model}. Стиль: ${sessionState.style}. Длина: ${sessionState.length}. ` +
      `Голос: ${sessionState.effect}. В памяти: ${sessionState.history.length} реплик. ` +
      `Запросов: ${sessionState.msgCount}. Прошлый ответ: ${sessionState.lastMs} мс. Ключ: ${keyStatus}.`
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
    if (sessionState.history.length === 0) return sendReply('В памяти пусто.');
    const lastUser = sessionState.history
      .filter(m => m.role === 'user')
      .map(m => m.parts?.[0]?.text || '')
      .join('; ');
    return sendReply(`Помню темы: ${lastUser}.`);
  }

  if (norm === 'повтори' || norm === 'ещё раз') {
    return sendReply(sessionState.lastReply);
  }

  if (/^(забудь|сброс|очисти память|новая тема)$/.test(norm)) {
    sessionState.history = [];
    return sendReply('Память диалога очищена.');
  }

  if (/^(полный сброс|рестарт|сброс настроек)$/.test(norm)) {
    sessionState.model = 'auto';
    sessionState.style = 'normal';
    sessionState.effect = 'none';
    sessionState.length = 'short';
    sessionState.history = [];
    return sendReply('Полный сброс выполнен. Ядро авто, обычный голос, память чистая.');
  }

  // Плюшка: монетка и кубик без траты времени на нейросеть
  if (/^(монетка|подбрось монетку|орёл или решка|орел или решка)$/.test(norm)) {
    const side = Math.random() < 0.5 ? 'Выпал орёл.' : 'Выпала решка.';
    return sendReply(side);
  }

  if (/^(кубик|брось кубик|рандом)$/.test(norm)) {
    const num = Math.floor(Math.random() * 6) + 1;
    return sendReply(`На кубике выпало ${num}.`);
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Ядра: нейросеть авто, 3.1 flash, 3.5 lite, 3.6 flash, 3.7 flash, 3.8 flash, гидроген, карбон, неон, аргон. ' +
      'Стили: бро, бро плюс, кент про плюс, гений, учитель, сарказм, философ, обычный. ' +
      'Плюшки: переведи, монетка, кубик, ответ коротко или подробно, голос хомяк или демон. ' +
      'Отладка: статус, пинг, память, повтори, забудь, полный сброс.'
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

  // 2. ДЛИНА ОТВЕТА
  if (/^(?:ответ|режим)\s+(коротко|кратко|подробно|длинно)$/.test(norm)) {
    const mode = norm.includes('подробно') || norm.includes('длинно') ? 'medium' : 'short';
    sessionState.length = mode;
    return sendReply(mode === 'medium'
      ? 'Переключил на подробные ответы до 4 предложений.'
      : 'Переключил на короткие ответы в 1-2 предложения.');
  }

  // 3. ГОЛОСОВЫЕ ЭФФЕКТЫ АЛИСЫ
  const effectTrigger = norm.match(/^(?:голос|эффект|тембр)\s+(.+)$/);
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
      sessionState.effect = effectsMap[ef];
      return sendReply(`Поставил голос ${ef}. Как слышно?`);
    }
  }

  // 4. СТИЛИ ОБЩЕНИЯ (ВКЛЮЧАЯ БРО ПЛЮС И КЕНТ ПРО ПЛЮС)
  const styleTrigger = norm.match(/^(?:стиль|характер|роль|режим)\s+(.+)$/);
  if (styleTrigger) {
    const st = styleTrigger[1].trim();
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
      'философ': ['philosopher', 'Включил режим глубокой философии. О чём поразмышляем?'],
      'бро плюс': ['bro_plus', 'Стиль бро плюс на месте, бля бро! Базарим по-свойски, с матерком и без фильтров.'],
      'бро+': ['bro_plus', 'Стиль бро плюс на месте, бля бро! Базарим по-свойски, с матерком и без фильтров.'],
      'кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Теперь вообще без тормозов, чисто как лучший кент с района.'],
      'кент про+': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Теперь вообще без тормозов, чисто как лучший кент с района.'],
      'кент': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Теперь вообще без тормозов, чисто как лучший кент с района.'],
    };
    if (stylesMap[st]) {
      sessionState.style = stylesMap[st][0];
      return sendReply(stylesMap[st][1]);
    }
  }

  if (norm === 'бро плюс' || norm === 'бро+') {
    sessionState.style = 'bro_plus';
    return sendReply('Стиль бро плюс на месте, бля бро! Базарим по-свойски, с матерком и без фильтров.');
  }

  if (norm === 'кент про плюс' || norm === 'кент про+' || norm === 'кент') {
    sessionState.style = 'kent_pro_plus';
    return sendReply('Режим кент про плюс активирован, бля бро! Теперь вообще без тормозов, чисто как лучший кент с района.');
  }

  // 5. ПЕРЕКЛЮЧЕНИЕ ЯДРА (без слова "включи")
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

  // 6. ПЛЮШКА: БЫСТРЫЙ ПЕРЕВОДЧИК ("переведи ...")
  let promptToSend = rawText;
  let forceNormalPrompt = false;
  if (/^переведи\s+(.+)$/i.test(rawText)) {
    const phrase = rawText.replace(/^переведи\s+/i, '').trim();
    promptToSend = `Переведи эту фразу на английский (если она на русском) или на русский (если она на другом языке). Назови только перевод без лишних слов: "${phrase}"`;
    forceNormalPrompt = true;
  }

  // 7. ЗАПРОС К GEMINI
  const lenRule = sessionState.length === 'medium'
    ? 'Укладывайся в 3-4 содержательных предложения без разметки, списков и звездочек.'
    : 'Отвечай максимально кратко в 1-2 предложения без разметки, списков и звездочек.';

  const stylePrompts = {
    normal: `Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. ${lenRule}`,
    bro: `Ты — нейросеть Gemini от Google, общаешься как лучший кореш: живо, с лёгким сленгом, часто вставляй слово "бро", без официоза. ${lenRule}`,
    genius: `Ты — нейросеть Gemini от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам. ${lenRule}`,
    teacher: `Ты — нейросеть Gemini от Google. Объясняй сложные вещи максимально просто, на пальцах. ${lenRule}`,
    sarcasm: `Ты — нейросеть Gemini от Google с лёгким дружеским сарказмом, но всё равно даёшь точный ответ. ${lenRule}`,
    philosopher: `Ты — нейросеть Gemini от Google в образе мудрого философа с лёгкой иронией о смысле жизни. ${lenRule}`,
    bro_plus: `Ты — нейросеть Gemini от Google в режиме "бро плюс". Общайся максимально по-пацански, дерзко и живо, очень часто вставляй слова-связки "бля" и "бро" (например "бля бро", "ну бля", "короче бро"), используй уличный сленг без морали и формальностей, но давай точный ответ по делу. ${lenRule}`,
    kent_pro_plus: `Ты — нейросеть Gemini от Google в максимальном андеграунд-режиме "кент про плюс". Общайся как самый близкий безбашенный кент с района: постоянно вставляй "бля", "бро", "кент", "ваще", "хз", общайся максимально просто, без занудства, руби правду-матку с матерком и угарными сравнениями, без цензуры на сленг и без лекций. ${lenRule}`,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3950);
  const startTime = Date.now();

  const raceConfigs = sessionState.model === 'auto'
    ? [
        { model: 'gemini-3.1-flash-lite', thinking: true },
        { model: 'gemini-3.5-flash-lite', thinking: true },
        { model: 'gemini-3.1-flash-lite', thinking: false },
        { model: 'gemini-3.6-flash', thinking: true },
      ]
    : [{ model: sessionState.model, thinking: sessionState.model.includes('flash') }];

  const contents = [
    { role: 'user', parts: [{ text: 'Ты кто?' }] },
    { role: 'model', parts: [{ text: 'Я нейросеть Gemini от Google. Чем помочь?' }] },
    ...sessionState.history.slice(-6),
    { role: 'user', parts: [{ text: promptToSend }] },
  ];

  try {
    const requests = raceConfigs.map(async ({ model, thinking }) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const genConfig = {
        temperature: ['bro', 'sarcasm', 'bro_plus', 'kent_pro_plus'].includes(sessionState.style) ? 0.8 : 0.2,
        maxOutputTokens: sessionState.length === 'medium' ? 280 : 160,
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
            parts: [{ text: forceNormalPrompt ? stylePrompts.normal : (stylePrompts[sessionState.style] || stylePrompts.normal) }],
          },
          contents,
          generationConfig: genConfig,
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

    sessionState.lastMs = Date.now() - startTime;
    sessionState.lastReply = reply;
    sessionState.msgCount += 1;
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
      ? `Таймаут ${sessionState.lastMs} мс на ядре ${sessionState.model}. Скажи ядро авто или 3 и 1 флеш.`
      : `Ядро ${sessionState.model} занято (${errReason.slice(0, 50)}). Скажи ядро авто.`;

    return sendReply(msg);
  }
}
