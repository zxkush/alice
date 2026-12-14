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
    if (!apiKey) {
      return res.status(200).json({
        version,
        response: {
          text: 'Ключ GEMINI_API_KEY не найден в настройках Vercel.',
          end_session: false,
        },
      });
    }

    const host = ['generativelanguage', 'googleapis', 'com'].join('.');
    const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    let reply = '';

    for (const model of models) {
      const path = `/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const url = 'https://' + host + path;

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
      if (data?.candidates?.[0]?.content?.parts?.[0]?.text) {
        reply = data.candidates[0].content.parts[0].text;
        break;
      }
      reply = data?.error?.message || 'Пустой ответ от Гугла';
    }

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
    return res.status(200).json({
      version,
      response: {
        text: 'Ошибка связи с сервером: ' + error.message,
        end_session: false,
      },
    });
  }
}
