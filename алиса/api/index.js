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

  // По команде "модели" выводим список доступных моделей на ключе
  if (userText.toLowerCase().trim() === 'модели') {
    try {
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
          text: names || d?.error?.message || 'Список пуст',
          end_session: false,
        },
      });
    } catch (e) {
      return res.status(200).json({
        version,
        response: { text: 'Ошибка списка: ' + e.message, end_session: false },
      });
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3950);

  try {
    const url = `https://${host}/v1beta/models/gemini-4-hydrogen:generateContent?key=${apiKey}`;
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
            text: 'Ты — официальная нейросеть Gemini от Google. Отвечай максимально кратко в 1-2 предложения без разметки и звездочек.'
          }]
        },
        contents: [{ role: 'user', parts: [{ text: userText }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 120,
          thinkingConfig: { thinkingBudget: 0 }
        },
      }),
    });

    clearTimeout(timer);
    const data = await response.json();
    let reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || data?.error?.message || 'Пустой ответ';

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
        text: 'Гугл думает дольше 4 секунд. Напиши слово модели чтобы увидеть быстрые версии.',
        end_session: false,
      },
    });
  }
}
