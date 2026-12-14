export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const { request, session, state, version } = req.body;
  const userText = (request?.original_utterance || '').trim();
  
  // Достаем выбранную модель из памяти сессии (по умолчанию 'auto')
  let activeModel = state?.session?.model || 'auto';

  if (!userText || session?.new) {
    return res.status(200).json({
      version,
      response: {
        text: 'Джемини на связи. Режим: авто. Для смены напиши слэш и модель, например /3.1 flash или /hydrogen.',
        end_session: false,
      },
      session_state: { model: 'auto' },
    });
  }

  // Словарь быстрых команд (поддерживает и слеш, и голосовой ввод)
  const cleanCmd = userText.toLowerCase().replace(/^\/+|слэш\s*/g, '').trim();
  const modelAliases = {
    'авто': 'auto',
    'auto': 'auto',
    '3.1 flash': 'gemini-3.1-flash-lite',
    '3.1': 'gemini-3.1-flash-lite',
    '3.5 flash': 'gemini-3.5-flash',
    '3.5 lite': 'gemini-3.5-flash-lite',
    '3.8 flash': 'gemini-3.8-flash',
    '3.8': 'gemini-3.8-flash',
    'hydrogen': 'gemini-4-hydrogen',
    'гидроген': 'gemini-4-hydrogen',
    '4': 'gemini-4-hydrogen',
    'carbon': 'gemini-4-carbon',
    'карбон': 'gemini-4-carbon',
    'neon': 'gemini-4-neon',
    'неон': 'gemini-4-neon',
  };

  // Если пользователь ввёл команду смены модели
  if (userText.startsWith('/') || userText.toLowerCase().startsWith('слэш') || modelAliases[cleanCmd]) {
    if (cleanCmd === 'список' || cleanCmd === 'модели') {
      return res.status(200).json({
        version,
        response: {
          text: 'Доступны: /авто, /3.1 flash, /3.5 flash, /3.8 flash, /hydrogen, /carbon, /neon.',
          end_session: false,
        },
        session_state: { model: activeModel },
      });
    }

    const matched = modelAliases[cleanCmd] || (cleanCmd.startsWith('gemini-') ? cleanCmd : null);
    if (matched) {
      activeModel = matched;
      return res.status(200).json({
        version,
        response: {
          text: `Переключил на ${matched === 'auto' ? 'автовыбор быстрых моделей' : matched}. Задавай вопрос.`,
          end_session: false,
        },
        session_state: { model: activeModel },
      });
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const host = ['generativelanguage', 'googleapis', 'com'].join('.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3950);

  // Если выбран 'auto' — стреляем параллельно по 4 быстрым; если конкретная — бьём только в неё
  const targetModels = activeModel === 'auto'
    ? ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3.8-flash']
    : [activeModel];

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
            parts: [{
              text: 'Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. Отвечай максимально кратко в 1-2 предложения без разметки, списков и звездочек.'
            }]
          },
          contents: [
            { role: 'user', parts: [{ text: 'Ты кто?' }] },
            { role: 'model', parts: [{ text: 'Я нейросеть Gemini от Google. Чем помочь?' }] },
            { role: 'user', parts: [{ text: userText }] }
          ],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 160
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

    if (reply.length > 900) {
      reply = reply.slice(0, 900) + '...';
    }

    return res.status(200).json({
      version,
      response: {
        text: reply,
        end_session: false,
      },
      session_state: { model: activeModel },
    });
  } catch (error) {
    clearTimeout(timer);
    const errReason = error?.errors?.[0]?.message || error.message || '';
    const msg = errReason.includes('aborted')
      ? `Модель ${activeModel} думает дольше 4 секунд. Переключись на /3.1 flash или /авто.`
      : `Модель ${activeModel} сейчас занята или недоступна на бесплатном ключе. Попробуй /3.1 flash или /авто.`;

    return res.status(200).json({
      version,
      response: {
        text: msg,
        end_session: false,
      },
      session_state: { model: activeModel },
    });
  }
}
