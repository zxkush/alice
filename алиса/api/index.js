export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const { request, session, state, version } = req.body;
  const rawText = (request?.original_utterance || '').trim();

  // Состояние сессии
  const sessionState = {
    model: state?.session?.model || 'auto',
    style: state?.session?.style || 'normal',
    effect: state?.session?.effect || 'none',
    length: state?.session?.length || 'short', // short | medium
    history: Array.isArray(state?.session?.history) ? state.session.history : [],
    lastReply: state?.session?.lastReply || 'Я ещё ничего не отвечал.',
    lastMs: state?.session?.lastMs || 0,
    msgCount: state?.session?.msgCount || 0,
  };

  // Упаковка ответа с эффектами Алисы
  const sendReply = (text) => {
    const cleanText = text.slice(0, 1000);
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
    return sendReply('Джемини на связи. Ядро авто. Скажи команды, чтобы узнать фишки, или сразу задавай вопрос.');
  }

  // Нормализация голосового ввода (убираем слэши, "3 и 1" -> "3.1", фонетику)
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

  // 1. ОТЛАДОЧНЫЕ КОМАНДЫ (ДЕБАГ)
  if (/^(статус|дебаг|инфо|система)$/.test(norm)) {
    const keyStatus = apiKey ? `активен (${apiKey.slice(0, 5)}...)` : 'НЕ НАЙДЕН';
    return sendReply(
      `Ядро: ${sessionState.model}. Стиль: ${sessionState.style}. Длина: ${sessionState.length}. ` +
      `Голос: ${sessionState.effect}. В памяти: ${sessionState.history.length} реплик. ` +
      `Запросов за сессию: ${sessionState.msgCount}. Прошлый ответ: ${sessionState.lastMs} мс. Ключ: ${keyStatus}.`
    );
  }

  if (norm === 'пинг' || norm === 'проверка связи') {
    const t0 = Date.now();
    try {
      await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      const ms = Date.now() - t0;
      return sendReply(`Пинг от Версела до Гугла: ${ms} миллисекунд. Канал чистый.`);
    } catch (e) {
      return sendReply(`Ошибка пинга: ${e.message}`);
    }
  }

  if (norm === 'память' || norm === 'история') {
    if (sessionState.history.length === 0) {
      return sendReply('В памяти сейчас пусто, мы ещё не общались.');
    }
    const lastUser = sessionState.history.filter(m => m.role === 'user').map(m => m.parts[0].text).join('; ');
    return sendReply(`Помню последние темы: ${lastUser}.`);
  }

  if (norm === 'повтори' || norm === 'ещё раз') {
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
    return sendReply('Полный сброс выполнен. Вернул автовыбор ядра, обычный голос и чистую память.');
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Ядра: нейросеть авто, 3.1 flash, 3.5 lite, 3.8 flash, гидроген, карбон, неон. ' +
      'Стили: стиль бро, гений, учитель, сарказм, обычный. Длина: ответ коротко или подробно. ' +
      'Голос: хомяк, мегафон, демон, вокзал, эхо. Отладка: статус, пинг, память, повтори, забудь, полный сброс.'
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

  // 2. НОВАЯ ФИЧА: ДЛИНА ОТВЕТА ("ответ коротко" / "ответ подробно")
  if (/^(?:ответ|режим)\s+(коротко|кратко|подробно|длинно)$/.test(norm)) {
    const mode = norm.includes('подробно') || norm.includes('длинно') ? 'medium' : 'short';
    sessionState.length = mode;
    return sendReply(mode === 'medium'
      ? 'Переключил на подробные ответы до 4 предложений.'
      : 'Переключил на максимально короткие ответы в 1-2 предложения.');
  }

  // 3. СМЕНА ГОЛОСОВОГО ЭФФЕКТА АЛИСЫ
  const effectTrigger = norm.match(/^(?:голос|эффект|тембр)\s+(.+)$/);
  if (effectTrigger) {
    const ef = effectTrigger[1].trim();
    const effectsMap = {
      'обычный': 'none',
      'нормальный': 'none',
      'стандарт': 'none',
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
      return sendReply(`Готово, поставил голос ${ef}. Как слышно?`);
    }
  }

  // 4. СМЕНА ХАРАКТЕРА / СТИЛЯ ИИ (добавлены "учитель" и "сарказм")
  const styleTrigger = norm.match(/^(?:стиль|характер|роль)\s+(.+)$/);
  if (styleTrigger) {
    const st = styleTrigger[1].trim();
    const stylesMap = {
      'обычный': ['normal', 'Вернул обычный нейтральный стиль.'],
      'стандарт': ['normal', 'Вернул обычный нейтральный стиль.'],
      'бро': ['bro', 'Принято, базарим на расслабоне как кореша.'],
      'дерзкий': ['bro', 'Принято, базарим на расслабоне как кореша.'],
      'свой': ['bro', 'Принято, базарим на расслабоне как кореша.'],
      'гений': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'умный': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'профи': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
      'учитель': ['teacher', 'Режим объяснений на пальцах. Разжую любую сложную тему просто.'],
      'просто': ['teacher', 'Режим объяснений на пальцах. Разжую любую сложную тему просто.'],
      'сарказм': ['sarcasm', 'О да, режим токсичного сарказма. Задавай свои гениальные вопросы.'],
      'тролль': ['sarcasm', 'О да, режим токсичного сарказма. Задавай свои гениальные вопросы.'],
    };
    if (stylesMap[st]) {
      sessionState.style = stylesMap[st][0];
      return sendReply(stylesMap[st][1]);
    }
  }

  // 5. ПЕРЕКЛЮЧЕНИЕ МОДЕЛИ ГОЛОСОМ (без слова "включи", чтобы Алиса не перехватывала)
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
    'argon': 'gemini-4-argon',
  };

  const strippedModelCmd = norm.replace(/^(?:нейросеть|ядро|переключи на|смени на|поставь|выбери|модель|режим)\s+/g, '').trim();
  if (modelMap[strippedModelCmd] || strippedModelCmd.startsWith('gemini-')) {
    const chosen = modelMap[strippedModelCmd] || strippedModelCmd;
    sessionState.model = chosen;
    return sendReply(`Переключил ядро на ${chosen === 'auto' ? 'автовыбор быстрых моделей' : chosen}.`);
  }

  // 6. ЗАПРОС К GEMINI
  const lenRule = sessionState.length === 'medium'
    ? 'Укладывайся в 3-4 содержательных предложения без разметки, списков и звездочек.'
    : 'Отвечай максимально кратко в 1-2 предложения без разметки, списков и звездочек.';

  const stylePrompts = {
    normal: `Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. ${lenRule}`,
    bro: `Ты — нейросеть Gemini от Google, но общаешься как лучший кореш: живо, по-свойски, без занудства и официоза. ${lenRule}`,
    genius: `Ты — нейросеть Gemini от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам. ${lenRule}`,
    teacher: `Ты — нейросеть Gemini от Google. Объясняй сложные вещи максимально просто, на пальцах и жизненных примерах. ${lenRule}`,
    sarcasm: `Ты — нейросеть Gemini от Google с лёгким дружеским сарказмом и чувством юмора, но всё равно даёшь правильный ответ. ${lenRule}`,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3950);
  const startTime = Date.now();

  const targetModels = sessionState.model === 'auto'
    ? ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3.8-flash']
    : [sessionState.model];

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
temperature: ['bro', 'sarcasm'].includes(sessionState.style) ? 0.65 : 0.2,
maxOutputTokens: sessionState.length === 'medium' ? 280 : 160,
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
? Таймаут ${sessionState.lastMs} мс на ядре ${sessionState.model}. Скажи ядро авто или 3 и 1 флеш.
: Ядро ${sessionState.model} занято. Скажи ядро авто.;
return sendReply(msg);
}
}
