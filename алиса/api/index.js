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
    const path = '/v1beta/models/gemini-2.5-flash:generateContent?key=';
    const url = 'https://' + host + path + apiKey;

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
    let reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || 'Не смог придумать ответ.';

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
        text: 'Ошибка связи с сервером. Попробуй еще раз.',
        end_session: false,
      },
    });
  }
}
