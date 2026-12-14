export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const { request, session, version } = req.body;
  const userText = request?.original_utterance || '';

  if (!userText || session?.new) {
    return res.status(200).json({
      version,
      response: {
        text: 'Джемини на связи. Спрашивай.',
        end_session: false,
      },
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const host = ['generativelanguage', 'googleapis', 'com'].join('.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3950);

  // По команде "модели" выводим последние 900 символов списка
  if (userText.toLowerCase().trim() === 'модели') {
    const r = await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
      headers: { 'x-goog-api-key': apiKey },
    });
    const d = await r.json();
    const names = (d.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => m.name.replace('models/', ''))
      .join(', ');
    return res.status(200).json({
      version,
      response: {
        text: names.slice(-900),
        end_session: false,
      },
    });
  }

  try {
    // 1. Быстро берём актуальные лёгкие модели с ключа
    const listRes = await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
      signal: controller.signal,
      headers: { 'x-goog-api-key': apiKey },
    });
    const listData = await listRes.json();

    const candidates = (listData.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => m.name.replace('models/', ''))
      .filter(n => /flash|hydrogen|gemma-3|gemma-4/i.test(n) && !/image|audio|tts|thinking/i.test(n))
      .slice(-4);

    // 2. Стреляем во все 4 параллельно — берём первый успешный ответ
    const requests = candidates.map(async (model) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const isGemma = model.includes('gemma');
      const body = isGemma
        ? {
            contents: [{ role: 'user', parts: [{ text: `Ты нейросеть Gemini от Google. Ответь кратко в 1-2 предложения без разметки на вопрос: ${userText}` }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 150 }
          }
        : {
            systemInstruction: {
              parts: [{ text: 'Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. Отвечай максимально кратко в 1-2 предложения без разметки и звездочек.' }]
            },
            contents: [{ role: 'user', parts: [{ text: userText }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 150 }
          };

      const response = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
      });

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error(data?.error?.message || 'Empty');
      return text;
    });

    let reply = await Promise.any(requests);
    clearTimeout(timer);

    if (reply.length > 900) reply = reply.slice(0, 900) + '...';

    return res.status(200).json({
      version,
      response: { text: reply, end_session: false },
    });
  } catch (error) {
    clearTimeout(timer);
    return res.status(200).json({
      version,
      response: {
        text: 'Все серверы Гугла сейчас заняты, повтори через пару секунд.',
        end_session: false,
      },
    });
  }
}
