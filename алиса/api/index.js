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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3600);

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    const host = ['generativelanguage', 'googleapis', 'com'].join('.');
    const url = `https://${host}/v1beta/models/gemini-4-hydrogen:generateContent?key=${apiKey}`;

    const response = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: 'Отвечай максимально кратко, по делу, без markdown-разметки, списков и звездочек. Твой ответ озвучит голосовая колонка, уложись в 2-3 предложения.' }]
        },
        contents: [{ parts: [{ text: userText }] }],
        generationConfig: {
          thinkingConfig: { thinkingBudget: 0 }
        }
      }),
    });

    clearTimeout(timeout);
    const data = await response.json();
    let reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || data?.error?.message || 'Пустой ответ от Гугла';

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
    clearTimeout(timeout);
    return res.status(200).json({
      version,
      response: {
        text: 'Гугл думает слишком долго, повтори вопрос.',
        end_session: false,
      },
    });
  }
}
