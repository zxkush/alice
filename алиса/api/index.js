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
        text: 'Джемини 4 на связи. Спрашивай.',
        end_session: false,
      },
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const host = ['generativelanguage', 'googleapis', 'com'].join('.');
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
            text: 'Ты — официальная нейросеть Gemini 4 от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. Отвечай максимально кратко в 1-2 предложения без разметки, списков и звездочек.'
          }]
        },
        contents: [
          { role: 'user', parts: [{ text: 'Ты кто?' }] },
          { role: 'model', parts: [{ text: 'Я нейросеть Gemini 4 от Google. Чем помочь?' }] },
          { role: 'user', parts: [{ text: userText }] }
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 160,
          thinkingConfig: { thinkingLevel: 'minimal' }
        },
      }),
    });

    clearTimeout(timer);
    const data = await response.json();
    let reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || data?.error?.message || 'Серверы Гугла заняты, повтори.';

    if (reply.length > 900) {
      reply = reply.slice(0, 900) + '...';
    }

    return res.status(200).json({
      version,
      response: {
        text: reply,
        end_session: false,
      },
    });
  } catch (error) {
    clearTimeout(timer);
    return res.status(200).json({
      version,
      response: {
        text: 'Гугл думает дольше 4 секунд, повтори вопрос.',
        end_session: false,
      },
    });
  }
}
