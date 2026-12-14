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

  async function askGemini(model, extraConfig, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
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
            parts: [{ text: 'Отвечай максимально кратко, по делу, без markdown-разметки, списков и звездочек. Твой ответ озвучит голосовая колонка, уложись в 2-3 предложения.' }]
          },
          contents: [{ parts: [{ text: userText }] }],
          generationConfig: extraConfig,
        }),
      });
      clearTimeout(timer);
      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error(data?.error?.message || 'Empty');
      return text;
    } catch (e) {
      clearTimeout(timer);
      throw e;
    }
  }

  try {
    let reply;
    try {
      reply = await askGemini('gemini-4-hydrogen', { thinkingConfig: { thinkingLevel: 'low' } }, 2600);
    } catch {
      reply = await askGemini('gemini-3.5-flash-lite', {}, 1500);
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
        text: 'Ошибка: ' + (error.message || 'Серверы Гугла заняты'),
        end_session: false,
      },
    });
  }
}
