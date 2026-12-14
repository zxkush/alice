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

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    const host = ['generativelanguage', 'googleapis', 'com'].join('.');
    const models = ['gemini-3.8-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash-lite'];

    const requests = models.map(async (model) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: 'Отвечай максимально кратко, по делу, без markdown-разметки, списков и звездочек. Твой ответ озвучит голосовая колонка, уложись в 2-3 предложения.' }]
          },
          contents: [{ parts: [{ text: userText }] }]
        }),
      });

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error(data?.error?.message || 'Empty');
      return text;
    });

    let reply = await Promise.any(requests);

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
    const firstErr = error?.errors?.[0]?.message || error.message || 'Серверы Гугла перегружены';
    return res.status(200).json({
      version,
      response: {
        text: firstErr,
        end_session: false,
      },
    });
  }
}
