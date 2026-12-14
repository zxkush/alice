import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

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
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: userText,
      config: {
        systemInstruction: 'Отвечай максимально кратко, по делу, без markdown-разметки, списков и звездочек. Твой ответ озвучит голосовая колонка, уложись в 2-3 предложения.',
      },
    });

    let reply = response.text || 'Не смог придумать ответ.';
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
