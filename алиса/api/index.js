const globalMemory = globalThis.__aliceMemoryV62 || (globalThis.__aliceMemoryV62 = {});

function bypassCensor(text, mode = 'phonetic') {
  if (!text || mode === 'off') return String(text || '');

  if (mode === 'homoglyph') {
    const homoglyphs = {
      'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'к': 'k',
      'А': 'A', 'Е': 'E', 'О': 'O', 'Р': 'P', 'С': 'C', 'У': 'Y', 'Х': 'X', 'К': 'K',
      'б': '6', 'Б': '6', 'л': 'l', 'Л': 'L'
    };
    const badRoots = /(бля|сук|хуй|хуе|хуи|хуя|пизд|еба|ебл|ебн|ёб|муд|гандон|шлюх|залуп|дроч|хер|сра|говн|жоп)/i;
    return String(text).split(/(\s+)/).map(token => {
      if (!badRoots.test(token)) return token;
      let out = '';
      for (let i = 0; i < token.length; i++) {
        const ch = token[i];
        out += (homoglyphs[ch] && (i % 2 === 0 || 'аеорсухкАЕОРСУХК'.includes(ch))) ? homoglyphs[ch] : ch;
      }
      return out;
    }).join('');
  }

  // Режим 'phonetic' (по умолчанию в v6.2): созвучные русские замены, которые не режет фильтр Яндекса <censored> и чисто читает колонка
  const phoneticRules = [
    [/([бБ])[лЛ][яЯ][дД][сС][кК]([а-яА-ЯёЁ]*)/g, 'млядск$2'],
    [/([бБ])[лЛ][яЯ]([дД][ьЬ]|[тТ][ьЬ]|[дД][иИ]|[дД][еЕ]|[дД][уУ])/g, 'мля$2'],
    [/([бБ])[лЛ][яЯ](?![а-яА-ЯёЁ])/g, 'мля'],
    [/([нН])[аА][хХ][уУ][йЙ]/g, 'нафиг'],
    [/([пП])[оО][хХ][уУ][йЙ]/g, 'пофиг'],
    [/([оО]|[аА])[хХ][уУ][еЕ]([тТ][ьЬ]|[лЛ]|[вВ][шШ][а-яА-ЯёЁ]*|[нН][нН][а-яА-ЯёЁ]*)/g, 'охрене$2'],
    [/([хХ])[уУ][йЙ][нН]([яЯ]|[иИ]|[юЮ]|[ёЁ][йЙ])/g, 'херн$2'],
    [/([хХ])[уУ][йЙ](?![а-яА-ЯёЁ])/g, 'хрен'],
    [/([хХ])[уУ][еЕ]([вВ][а-яА-ЯёЁ]*)/g, 'хрено$2'],
    [/([пП])[иИ][зЗ][дД][еЕ][цЦ]/g, 'звездец'],
    [/([пП])[иИ][зЗ][дД]([аА]|[уУ]|[ыЫ]|[оО][йЙ]|[еЕ][тТ][ьЬ]|[а-яА-ЯёЁ]*)/g, 'трынд$2'],
    [/([зЗ])[аА][еЕ][бБ]([аА][лЛ]|[иИ][сС][ьЬ]|[а-яА-ЯёЁ]*)/g, 'задолб$2'],
    [/([еЕёЁ])[бБ][аА][тТ][ьЬ]/g, 'едрить'],
    [/([еЕёЁ])[бБ][аА][нН]([ыЫ][йЙ]|[а-яА-ЯёЁ]*)/g, 'долбан$2'],
    [/([еЕёЁ])[бБ]([лЛ][аА][нН]|[уУ][тТ]|[а-яА-ЯёЁ]*)/g, 'долб$2'],
    [/([сС])[уУ][кК]([аА]|[иИ]|[уУ]|[оО][йЙ])/g, 'сцук$2'],
    [/([мМ])[уУ][дД]([аА][кК][а-яА-ЯёЁ]*|[иИ][лЛ][а-яА-ЯёЁ]*)/g, 'чуд$2'],
    [/([гГ])[оО][вВ][нН]([оО]|[аА]|[уУ]|[оО][мМ]|[еЕ])/g, 'дерьм$2']
  ];

  let out = String(text);
  for (const [rx, rep] of phoneticRules) {
    out = out.replace(rx, rep);
  }
  return out;
}

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OK');
  }

  const body = req.body || {};
  const { request, session, state, version } = body;
  const rawText = (request?.original_utterance || '').trim();
  const userId = session?.user?.user_id || session?.application?.application_id || 'default_user';

  if (!globalMemory[userId]) {
    globalMemory[userId] = {
      model: 'auto',
      style: 'normal',
      effect: 'none',
      length: 'short',
      censorMode: 'phonetic',
      searchMode: false,
      gameMode: 'none',
      notes: [],
      history: [],
      lastReply: 'Я ещё ничего не отвечал.',
      remainder: '',
      lastMs: 0,
      lastWinner: 'нет',
      msgCount: 0,
    };
  }

  const uState = state?.user || {};
  const sState = state?.session || {};
  const mem = globalMemory[userId];

  let storageSource = 'ram_backup';
  if (Object.keys(uState).length > 0) storageSource = 'user_state';
  else if (Object.keys(sState).length > 0) storageSource = 'session_state';

  const current = {
    model: uState.model || sState.model || mem.model || 'auto',
    style: uState.style || sState.style || mem.style || 'normal',
    effect: uState.effect || sState.effect || mem.effect || 'none',
    length: uState.length || sState.length || mem.length || 'short',
    censorMode: uState.censorMode || sState.censorMode || mem.censorMode || 'phonetic',
    searchMode: uState.searchMode !== undefined ? uState.searchMode : (sState.searchMode !== undefined ? sState.searchMode : mem.searchMode),
    gameMode: sState.gameMode || mem.gameMode || 'none',
    notes: Array.isArray(uState.notes) ? uState.notes : (Array.isArray(mem.notes) ? mem.notes : []),
    history: Array.isArray(sState.history) && sState.history.length > 0 ? sState.history : mem.history,
    lastReply: sState.lastReply || mem.lastReply,
    remainder: sState.remainder !== undefined ? sState.remainder : mem.remainder,
    lastMs: sState.lastMs || mem.lastMs,
    lastWinner: sState.lastWinner || mem.lastWinner,
    msgCount: sState.msgCount || mem.msgCount,
  };

  const syncState = () => {
    globalMemory[userId] = { ...current };
  };

  const sendReply = (rawReplyText) => {
    syncState();
    const safeRaw = String(rawReplyText || 'Пустой ответ');
    const processed = bypassCensor(safeRaw, current.censorMode);
    const displayText = processed.slice(0, 1000);
    const speechText = escapeXml(processed).slice(0, 950);
    const tts = current.effect !== 'none'
      ? `<speaker effect="${current.effect}">${speechText}</speaker>`
      : speechText;

    const persistentData = {
      model: current.model,
      style: current.style,
      effect: current.effect,
      length: current.length,
      censorMode: current.censorMode,
      searchMode: current.searchMode,
      notes: current.notes.slice(-15),
    };

    return res.status(200).json({
      version: version || '1.0',
      response: {
        text: displayText,
        tts: tts.slice(0, 1000),
        end_session: false,
      },
      session_state: {
        ...persistentData,
        gameMode: current.gameMode,
        history: current.history.slice(-6),
        lastReply: current.lastReply,
        remainder: current.remainder,
        lastMs: current.lastMs,
        lastWinner: current.lastWinner,
        msgCount: current.msgCount,
      },
      user_state_update: persistentData,
    });
  };

  if (!rawText || session?.new) {
    const searchTag = current.searchMode ? ', поиск онлайн' : '';
    const styleLabels = { normal: 'обычный', bro: 'бро', bro_plus: 'бро плюс', kent_pro_plus: 'кент про плюс', genius: 'гений', teacher: 'учитель', sarcasm: 'сарказм', philosopher: 'философ' };
    const styleLabel = styleLabels[current.style] || 'обычный';
    return sendReply(`Джемини 6.4 на связи. Ядро ${current.model}, стиль ${styleLabel}${searchTag}. Скажи тест для проверки или задавай вопрос.`);
  }

  const norm = rawText
    .toLowerCase()
    .replace(/[.,!?;:]+$/g, '')
    .replace(/^\/+|слэш\s*/g, '')
    .replace(/(\d)\s+и\s+(\d)/g, '$1.$2')
    .replace(/три\s+и\s+(?:один|1)/g, '3.1')
    .replace(/три\s+и\s+(?:пять|5)/g, '3.5')
    .replace(/три\s+и\s+(?:шесть|6)/g, '3.6')
    .replace(/три\s+и\s+(?:семь|7)/g, '3.7')
    .replace(/три\s+и\s+(?:восемь|8)/g, '3.8')
    .replace(/флэш|флеш/g, 'flash')
    .replace(/лайт/g, 'lite')
    .replace(/гидроген|хайдроген/g, 'hydrogen')
    .replace(/карбон/g, 'carbon')
    .replace(/неон/g, 'neon')
    .replace(/аргон/g, 'argon')
    .replace(/kent\s+pro\s+plus/g, 'кент про плюс')
    .replace(/kent\s+pro\s+плюс/g, 'кент про плюс')
    .replace(/\bkent\b/g, 'кент')
    .replace(/кэнт/g, 'кент')
    .replace(/кент\s+про\s+плус/g, 'кент про плюс')
    .replace(/\s*\+\s*/g, ' плюс ')
    .replace(/^(?:ну|давай|вруби|поставь|переключи на|смени на|режим|стиль)\s+/g, '')
    .trim();

  const apiKey = process.env.GEMINI_API_KEY;
  const host = ['generativelanguage', 'googleapis', 'com'].join('.');

  // Vanilla Rust raid counts at full health; explosive-ammo values can vary by range and hit location.
  const raidTargets = [
    { name: 'деревянная дверь', aliases: ['деревянную дверь', 'деревянная дверь', 'деревянной двери', 'wooden door'], fireArrows: '50', c4: '1', rockets: '1', satchels: '2', explo: '18–19' },
    { name: 'металлическая дверь', aliases: ['металлическую дверь', 'металлическая дверь', 'металлической двери', 'sheet metal door'], c4: '1', rockets: '2', satchels: '4', explo: '63' },
    { name: 'гаражная дверь', aliases: ['гаражную дверь', 'гаражная дверь', 'гаражной двери', 'garage door'], c4: '2', rockets: '3', satchels: '9', explo: '150' },
    { name: 'бронированная дверь', aliases: ['бронированную дверь', 'бронированная дверь', 'бронированной двери', 'armored door'], c4: '3', rockets: '5', satchels: '15', explo: '250' },
    { name: 'деревянная стена', aliases: ['деревянную стену', 'деревянная стена', 'деревянной стены', 'wooden wall'], c4: '1', rockets: '2', satchels: '3', explo: '48–49' },
    { name: 'каменная стена', aliases: ['каменную стену', 'каменная стена', 'каменной стены', 'stone wall'], c4: '2', rockets: '4', satchels: '10', explo: '182–185' },
    { name: 'металлическая стена', aliases: ['металлическую стену', 'металлическая стена', 'металлической стены', 'sheet metal wall'], c4: '4', rockets: '8', satchels: '23', explo: '399–400' },
    { name: 'бронированная стена', aliases: ['бронированную стену', 'бронированная стена', 'бронированной стены', 'armored wall'], c4: '8', rockets: '15', satchels: '46', explo: '798–799' },
  ];

  const raidQuestion = rawText.toLowerCase();
  if (/(?:сколько|скок|нужно|надо|требуется)/i.test(raidQuestion)) {
    const target = raidTargets.find(row => row.aliases.some(alias => raidQuestion.includes(alias)));
    if (target) {
      const fireArrowQuery = /(?:зажигательн\w* стрел\w*|огненн\w* стрел\w*|fire arrows?)/i.test(raidQuestion);
      const c4Query = /\bc\s*4\b|с\s*4|си\s*4/i.test(raidQuestion);
      const rocketQuery = /ракет\w*|\brockets?\b/i.test(raidQuestion);
      const satchelQuery = /сатчел\w*|сумк\w*|\bsatchels?\b/i.test(raidQuestion);
      const exploQuery = /(?:разрывн\w*|эксплозивн\w*|экспл\w*)\s+патрон\w*|\bexplo(?:sive)? ammo\b/i.test(raidQuestion);
      const method = fireArrowQuery ? 'fireArrows' : c4Query ? 'c4' : rocketQuery ? 'rockets' : satchelQuery ? 'satchels' : exploQuery ? 'explo' : null;
      if (method) {
        const qty = target[method];
        if (!qty) return sendReply(`Для цели «${target.name}» этого способа нет в таблице. Спроси про C4, ракеты, сатчелы или разрывные патроны.`);
        const labels = { fireArrows: 'зажигательных стрел', c4: 'C4', rockets: 'ракет', satchels: 'сатчелов', explo: 'разрывных патронов' };
        return sendReply(`На ${target.name} нужно ${qty} ${labels[method]}. Таблица для Rust vanilla и полной прочности; разрывные патроны могут отличаться по дальности.`);
      }
      return sendReply(`Для ${target.name}: C4 — ${target.c4}, ракеты — ${target.rockets}, сатчелы — ${target.satchels}, разрывные патроны — ${target.explo}${target.fireArrows ? `, зажигательные стрелы — ${target.fireArrows}` : ''}. Расчёт для Rust vanilla и полной прочности.`);
    }
  }

  // Voice calculator: one arithmetic operation, parsed without eval.
  const calcMatch = rawText.toLowerCase().match(/^(?:посчитай|сколько будет|вычисли)\s*(\d+(?:[.,]\d+)?)\s*(плюс|минус|умножить на|умножить|разделить на|разделить|[+*/-])\s*(\d+(?:[.,]\d+)?)$/);
  if (calcMatch) {
    const a = Number(calcMatch[1].replace(',', '.'));
    const b = Number(calcMatch[3].replace(',', '.'));
    const op = calcMatch[2];
    const result = /^(?:плюс|\+)$/.test(op) ? a + b : /^(?:минус|-)$/.test(op) ? a - b : /^(?:умножить на|умножить|\*)$/.test(op) ? a * b : b === 0 ? null : a / b;
    return sendReply(result === null ? 'На ноль делить нельзя.' : `Получается ${Number(result.toFixed(6))}.`);
  }

  // Unit converter for common length, mass, and volume units.
  const convertMatch = rawText.toLowerCase().match(/^(?:конвертируй|пересчитай)\s+([\d.,]+)\s+(.+?)\s+в\s+(.+?)\s*[.!?]*$/);
  if (convertMatch) {
    const units = [
      { base: 'м', aliases: ['м', 'метр', 'метра', 'метров', 'метры'], factor: 1 },
      { base: 'м', aliases: ['км', 'километр', 'километра', 'километров', 'километры'], factor: 1000 },
      { base: 'м', aliases: ['см', 'сантиметр', 'сантиметра', 'сантиметров', 'сантиметры'], factor: 0.01 },
      { base: 'м', aliases: ['мм', 'миллиметр', 'миллиметра', 'миллиметров', 'миллиметры'], factor: 0.001 },
      { base: 'г', aliases: ['г', 'грамм', 'грамма', 'граммов', 'граммы'], factor: 1 },
      { base: 'г', aliases: ['кг', 'килограмм', 'килограмма', 'килограммов', 'килограммы'], factor: 1000 },
      { base: 'л', aliases: ['л', 'литр', 'литра', 'литров', 'литры'], factor: 1 },
      { base: 'л', aliases: ['мл', 'миллилитр', 'миллилитра', 'миллилитров', 'миллилитры'], factor: 0.001 },
    ];
    const from = units.find(u => u.aliases.includes(convertMatch[2].trim()));
    const to = units.find(u => u.aliases.includes(convertMatch[3].trim()));
    if (from && to && from.base === to.base) {
      const value = Number(convertMatch[1].replace(',', '.')) * from.factor / to.factor;
      return sendReply(`${Number(value.toFixed(6))} ${convertMatch[3].trim()}.`);
    }
    return sendReply('Пока перевожу длину, вес и объём: метры, километры, сантиметры, миллиметры, граммы, килограммы, литры и миллилитры.');
  }

  // Random choice from a voice-given list.
  const chooseMatch = rawText.match(/^(?:выбери случайно|выбери наугад)\s+(.+)$/i);
  if (chooseMatch) {
    const options = chooseMatch[1].split(/\s+или\s+|[,;]/i).map(x => x.trim()).filter(Boolean);
    if (options.length >= 2) return sendReply(`Выбираю: ${options[Math.floor(Math.random() * options.length)]}.`);
    return sendReply('Назови хотя бы два варианта через «или».');
  }

  // =========================================================================
  // 1. АВТОТЕСТ ВСЕЙ СИСТЕМЫ ("тест", "автотест", "диагностика", "чек")
  // =========================================================================
  if (/^(?:тест|автотест|тест системы|диагностика|чек)$/.test(norm)) {
    if (!apiKey) {
      return sendReply('Автотест провален: в настройках Vercel не найден GEMINI_API_KEY.');
    }

    const report = [];
    report.push('Ключ: найден в настройках');

    const tPing = Date.now();
    try {
      const pingRes = await fetch(`https://${host}/v1beta/models`, {
      const pingRes = await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      if (!pingRes.ok) throw new Error(`HTTP ${pingRes.status}`);
      report.push(`Пинг: ${Date.now() - tPing} мс`);
    } catch (e) {
      return sendReply(`Автотест: пинг упал (${e.message}). Проверь ключ или регион Vercel.`);
    }

    const tGen = Date.now();
    const testCtrl = new AbortController();
    const testTimer = setTimeout(() => testCtrl.abort(), 3200);
    try {
      const testModels = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
      const winner = await Promise.any(
        testModels.map(async (m) => {
          const r = await fetch(`https://${host}/v1beta/models/${m}:generateContent`, {
          const r = await fetch(`https://${host}/v1beta/models/${m}:generateContent?key=${apiKey}`, {
            method: 'POST',
            signal: testCtrl.signal,
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: 'Ответь одним словом: ок' }] }],
              generationConfig: { maxOutputTokens: 10, thinkingConfig: { thinkingBudget: 0 } },
            }),
          });
          const d = await r.json();
          const txt = d?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!txt) throw new Error(d?.error?.message || 'Empty');
          return m;
        })
      );
      clearTimeout(testTimer);
      report.push(`Ответ ИИ (${winner}): ${Date.now() - tGen} мс`);
    } catch (e) {
      clearTimeout(testTimer);
      report.push(`Ответ ИИ: сбой или таймаут (${Date.now() - tGen} мс)`);
    }

    report.push(`База: ${storageSource} (заметок: ${current.notes.length}, реплик: ${current.history.length})`);
    report.push(`Режимы: ядро ${current.model}, стиль ${current.style}, поиск ${current.searchMode ? 'вкл' : 'выкл'}, обход ${current.censorMode}`);

    return sendReply(`Автотест v6.4 завершён. ${report.join('. ')}.`);
  }

  // =========================================================================
  // 2. ПОСТОЯННЫЙ ПОИСК В ИНТЕРНЕТЕ (ВКЛ / ВЫКЛ)
  // =========================================================================
  if (/^(?:постоянный поиск|поиск всегда|поиск онлайн|активируй поиск|режим поиска|поиск старт)$/.test(norm)) {
    current.searchMode = true;
    return sendReply('Постоянный поиск в интернете активирован. Каждый вопрос теперь проверяю через свежий Гугл.');
  }

  if (/^(?:отключи поиск|выключи поиск|без поиска|поиск стоп|обычный поиск|останови поиск)$/.test(norm)) {
    current.searchMode = false;
    return sendReply('Постоянный поиск отключён. Работаю на максимальной скорости.');
  }

  // =========================================================================
  // 3. НАСТРОЙКА ОБХОДА ЦЕНЗУРЫ ЯНДЕКСА
  // =========================================================================
  if (/^(?:фильтр обход|антиблюр|без цензуры|обход 1|обход созвучие)$/.test(norm)) {
    current.censorMode = 'phonetic';
    return sendReply('Включён созвучный антиблюр v6.2: маскирует острые корни без тега censored и чисто озвучивается.');
  }

  if (/^(?:обход 2|обход буквы|гомоглифы)$/.test(norm)) {
    current.censorMode = 'homoglyph';
    return sendReply('Включён обход подменой похожих букв.');
  }

  if (/^(?:фильтр стандарт|обычный фильтр|выключи обход)$/.test(norm)) {
    current.censorMode = 'off';
    return sendReply('Обход цензуры отключён, текст идёт как есть.');
  }

  // =========================================================================
  // 4. ДОЛГОВРЕМЕННАЯ ПАМЯТЬ (ЗАМЕТКИ)
  // =========================================================================
  const noteSaveMatch = rawText.match(/^(?:запомни|запиши)(?:\s+что|\s+пожалуйста)?\s+(.+)$/i);
  if (noteSaveMatch && noteSaveMatch[1]) {
    const fact = noteSaveMatch[1].trim();
    current.notes.push(fact);
    if (current.notes.length > 15) current.notes = current.notes.slice(-15);
    return sendReply(`Записал в вечную память: ${fact}.`);
  }

  if (/^(?:заметки|мои заметки|что ты знаешь|вспомни всё|вспомни все)$/.test(norm)) {
    if (current.notes.length === 0) {
      return sendReply('В вечной памяти пока пусто. Скажи: запомни и нужный факт.');
    }
    const list = current.notes.map((n, idx) => `${idx + 1}: ${n}`).join('. ');
    return sendReply(`Вот что я помню: ${list}.`);
  }

  if (/^(?:удали заметки|очисти заметки|забудь заметки|сотри заметки)$/.test(norm)) {
    current.notes = [];
    return sendReply('Все вечные заметки полностью удалены.');
  }

  // =========================================================================
  // 5. ОТЛАДКА, ПРОДОЛЖЕНИЕ И СБРОСЫ
  // =========================================================================
  if (/^(статус|дебаг|инфо|система)$/.test(norm)) {
    const keyStatus = apiKey ? 'настроен' : 'НЕТ КЛЮЧА';
    const searchText = current.searchMode ? 'постоянный' : 'по команде';
    return sendReply(
      `Версия 6.4. Ядро: ${current.model} (победитель: ${current.lastWinner}). Стиль: ${current.style}. ` +
      `Поиск: ${searchText}. Игра: ${current.gameMode}. Обход: ${current.censorMode}. Голос: ${current.effect}. ` +
      `Заметок: ${current.notes.length}. В сессии: ${current.history.length} реплик. ` +
      `Ответ: ${current.lastMs} мс. База: ${storageSource}. Ключ: ${keyStatus}.`
    );
  }

  if (norm === 'пинг' || norm === 'проверка связи') {
    const t0 = Date.now();
    try {
      await fetch(`https://${host}/v1beta/models`, {
      await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      return sendReply(`Пинг до Гугла: ${Date.now() - t0} миллисекунд.`);
    } catch (e) {
      return sendReply(`Ошибка пинга: ${e.message}`);
    }
  }

  if (norm === 'память' || norm === 'история') {
    if (current.history.length === 0) return sendReply('В текущей сессии память пуста.');
    const lastUser = current.history
      .filter(m => m.role === 'user')
      .map(m => m.parts?.[0]?.text)
      .join('; ');
    return sendReply(`Помню последние вопросы: ${lastUser}.`);
  }

  if (norm === 'повтори' || norm === 'ещё раз') {
    return sendReply(current.lastReply);
  }

  if (norm === 'дальше' || norm === 'продолжай' || norm === 'читай дальше') {
    if (!current.remainder) {
      return sendReply('Продолжения нет, прошлый ответ уже зачитан целиком.');
    }
    const nextChunk = current.remainder.slice(0, 880);
    current.remainder = current.remainder.slice(880);
    current.lastReply = nextChunk;
    return sendReply(current.remainder ? `${nextChunk}... Скажи дальше.` : nextChunk);
  }

  if (/^(забудь|сброс|очисти память|новая тема)$/.test(norm)) {
    current.history = [];
    current.remainder = '';
    return sendReply('Память текущего разговора очищена. Настройки и заметки сохранены.');
  }

  if (/^(полный сброс|рестарт|сброс настроек)$/.test(norm)) {
    current.model = 'auto';
    current.style = 'normal';
    current.effect = 'none';
    current.length = 'short';
    current.censorMode = 'phonetic';
    current.searchMode = false;
    current.gameMode = 'none';
    current.history = [];
    current.remainder = '';
    return sendReply('Полный сброс выполнен. Ядро авто, обычный стиль и голос, поиск по команде.');
  }

  if (norm === 'команды' || norm === 'помощь') {
    return sendReply(
      'Диагностика: тест, статус, пинг, полный сброс. Поиск: постоянный поиск, отключи поиск, загугли. ' +
      'Стили: бро плюс, кент про плюс, философ, гений, учитель, сарказм, обычный. ' +
      'Память: запомни, заметки, удали заметки. Игры: игра данетки, игра квест, стоп игра. ' +
      'Ядра: авто, 3.1 flash, гидроген, карбон. Голос: хомяк, мегафон, демон, вокзал, эхо.'
    );
  }

  if (norm === 'модели' || norm === 'список') {
    try {
      const r = await fetch(`https://${host}/v1beta/models`, {
      const r = await fetch(`https://${host}/v1beta/models?key=${apiKey}`, {
        headers: { 'x-goog-api-key': apiKey },
      });
      const d = await r.json();
      const names = (d.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => m.name.replace('models/', ''))
        .join(', ');
      return sendReply(names.slice(-900) || 'Список пуст');
    } catch (e) {
      return sendReply('Ошибка списка: ' + e.message);
    }
  }

  // =========================================================================
  // 6. МИНИ-УТИЛИТЫ БЕЗ API
  // =========================================================================
  if (/^(?:монетка|подбрось монетку|орёл или решка|орел или решка)$/.test(norm)) {
    const side = Math.random() < 0.5 ? 'Орёл' : 'Решка';
    return sendReply(`Выпал ${side}.`);
  }

  if (/^(?:кубик|брось кубик|кинь кубик|рандом)$/.test(norm)) {
    const num = Math.floor(Math.random() * 6) + 1;
    return sendReply(`На кубике выпало ${num}.`);
  }

  // =========================================================================
  // 7. ИГРОВЫЕ РЕЖИМЫ
  // =========================================================================
  if (/^(?:игра данетки|данетки|данетка)$/.test(norm)) {
    current.gameMode = 'danetki';
    current.history = [];
    return sendReply('Запускаю Данетки. Загадаю запутанную ситуацию, а ты задавай вопросы, на которые можно ответить да или нет. Начинаем?');
  }

  if (/^(?:игра квест|режим выживание|текстовый квест|квест)$/.test(norm)) {
    current.gameMode = 'quest';
    current.history = [];
    return sendReply('Текстовый квест запущен. Назови любую стартовую локацию, например бункер, заброшка или ночной город, и погнали.');
  }

  if (/^(?:стоп игра|выход из игры|хватит играть|закончи игру)$/.test(norm)) {
    current.gameMode = 'none';
    current.history = [];
    return sendReply('Игра завершена. Вернулся в обычный режим ассистента.');
  }

  // =========================================================================
  // 8. ДЛИНА ОТВЕТА
  // =========================================================================
  if (/^(?:ответ|режим)\s+(коротко|кратко|подробно|длинно)$/.test(norm)) {
    const mode = norm.includes('подробно') || norm.includes('длинно') ? 'medium' : 'short';
    current.length = mode;
    return sendReply(mode === 'medium'
      ? 'Переключил на подробные ответы до 4 предложений.'
      : 'Переключил на короткие ответы в 1-2 предложения.');
  }

  // =========================================================================
  // 9. ГОЛОСОВЫЕ ЭФФЕКТЫ АЛИСЫ
  // =========================================================================
  const effectTrigger = norm.match(/^(?:переключи на\s+|поставь\s+|смени на\s+)?(?:голос|эффект|тембр)\s+(.+)$/);
  if (effectTrigger) {
    const ef = effectTrigger[1].trim();
    const effectsMap = {
      'обычный': 'none', 'нормальный': 'none', 'стандарт': 'none',
      'хомяк': 'hamster', 'хомяка': 'hamster',
      'мегафон': 'megaphone', 'рупор': 'megaphone',
      'демон': 'pitch_down', 'демона': 'pitch_down', 'низкий': 'pitch_down',
      'вокзал': 'train_announce', 'стена': 'behind_the_wall',
      'эхо': 'psychodelic', 'пульс': 'pulse',
    };
    if (effectsMap[ef]) {
      current.effect = effectsMap[ef];
      return sendReply(`Готово, поставил голос ${ef}. Как слышно?`);
    }
  }

  // =========================================================================
  // 10. СТИЛЬ ОБЩЕНИЯ
  // =========================================================================
  const styleClean = norm.replace(/^(?:переключи на|поставь|смени на|активируй|ну|давай|вруби|стиль|режим)\s+/g, '').trim();
  const stylesMap = {
    'обычный': ['normal', 'Вернул обычный нейтральный стиль.'],
    'стандарт': ['normal', 'Вернул обычный нейтральный стиль.'],
    'бро': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'свой': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'дерзкий': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'бро плюс': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жёстко и по делу.'],
    'бро+': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жёстко и по делу.'],
    'кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент про+': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим как настоящий кореш, без официоза и по делу.'],
    'kent': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим как настоящий кореш, без официоза и по делу.'],
    'кент про': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим как настоящий кореш, без официоза и по делу.'],
    'кент проплюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим как настоящий кореш, без официоза и по делу.'],
    'гений': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'умный': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'профи': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'учитель': ['teacher', 'Режим объяснений на пальцах включён.'],
    'просто': ['teacher', 'Режим объяснений на пальцах включён.'],
    'сарказм': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'тролль': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'философ': ['philosopher', 'Режим философа активирован. Посмотрим на мир глубже.'],
    'стиль обычный': ['normal', 'Вернул обычный нейтральный стиль.'],
    'стиль стандарт': ['normal', 'Вернул обычный нейтральный стиль.'],
    'обычный стиль': ['normal', 'Вернул обычный нейтральный стиль.'],
    'стиль бро': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'стиль дерзкий': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'стиль свой': ['bro', 'Принято, базарим на расслабоне как кореша.'],
    'стиль бро плюс': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жёстко и по делу.'],
    'стиль бро+': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жёстко и по делу.'],
    'бро плюс': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жёстко и по делу.'],
    'бро+': ['bro_plus', 'Стиль бро плюс врублен, бля бро! Теперь общаемся жёстко и по делу.'],
    'режим кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'стиль кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент про плюс': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент про+': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'кент': ['kent_pro_plus', 'Режим кент про плюс активирован, бля бро! Базарим без тормозов как кенты с района.'],
    'стиль гений': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'стиль умный': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'стиль профи': ['genius', 'Режим гения активирован. Отвечаю чётко и по фактам.'],
    'стиль учитель': ['teacher', 'Режим объяснений на пальцах включён.'],
    'стиль просто': ['teacher', 'Режим объяснений на пальцах включён.'],
    'стиль сарказм': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'стиль тролль': ['sarcasm', 'О да, режим сарказма. Задавай свои гениальные вопросы.'],
    'стиль философ': ['philosopher', 'Режим философа активирован. Посмотрим на мир глубже.'],
  };

  const styleKeys = Object.keys(stylesMap).sort((a, b) => b.length - a.length);
  const matchedStyle = styleKeys.find(key => styleClean === key);
  if (matchedStyle) {
    current.style = stylesMap[matchedStyle][0];
    return sendReply(stylesMap[matchedStyle][1]);
  }

  // =========================================================================
  // 11. ПЕРЕКЛЮЧЕНИЕ ЯДРА
  // =========================================================================
  const modelMap = {
    'авто': 'auto', 'auto': 'auto',
    '3.1 flash': 'gemini-3.1-flash-lite', '3.1': 'gemini-3.1-flash-lite',
    '3.5 flash': 'gemini-3.5-flash', '3.5 lite': 'gemini-3.5-flash-lite',
    '3.6 flash': 'gemini-3.6-flash', '3.7 flash': 'gemini-3.7-flash',
    '3.8 flash': 'gemini-3.8-flash', '3.8': 'gemini-3.8-flash',
    'hydrogen': 'gemini-4-hydrogen', '4': 'gemini-4-hydrogen',
    'carbon': 'gemini-4-carbon', 'neon': 'gemini-4-neon', 'argon': 'gemini-4-argon',
  };

  const strippedModelCmd = norm.replace(/^(?:нейросеть|ядро|переключи на|смени на|поставь|выбери|модель|режим)\s+/g, '').trim();
  if (modelMap[strippedModelCmd] || strippedModelCmd.startsWith('gemini-')) {
    const chosen = modelMap[strippedModelCmd] || strippedModelCmd;
    current.model = chosen;
    return sendReply(`Переключил ядро на ${chosen === 'auto' ? 'автовыбор быстрых моделей' : chosen}.`);
  }

  // =========================================================================
  // 12. СПЕЦ-РЕЖИМЫ ЗАПРОСОВ (ПЕРЕВОД, ПОИСК, ГЛУБОКИЙ АНАЛИЗ)
  // =========================================================================
  let promptToSend = rawText;
  let forceSearch = current.searchMode;
  let forceDeep = false;

  const translateMatch = rawText.match(/^переведи\s+(.+)$/i);
  const searchMatch = rawText.match(/^(?:загугли|погугли|найди в интернете|свежее)\s+(.+)$/i);
  const deepMatch = rawText.match(/^(?:подумай|глубокий анализ|разбери)\s+(.+)$/i);

  if (translateMatch) {
    promptToSend = `Переведи эту фразу (если она на русском — на английский, если на другом языке — на русский). Выдай ТОЛЬКО сам перевод без пояснений: ${translateMatch[1]}`;
    forceSearch = false;
  } else if (searchMatch) {
    promptToSend = searchMatch[1];
    forceSearch = true;
  } else if (deepMatch) {
    promptToSend = deepMatch[1];
    forceDeep = true;
  }

  // =========================================================================
  // 13. ФОРМИРОВАНИЕ СИСТЕМНОГО ПРОМПТА И КОНТЕКСТА
  // =========================================================================
  const lenRule = (current.length === 'medium' || forceDeep)
    ? 'Укладывайся в 3-4 содержательных предложения без разметки, списков и звездочек.'
    : 'Отвечай максимально кратко в 1-2 предложения без разметки, списков и звездочек.';

  let gameRule = '';
  if (current.gameMode === 'danetki') {
    gameRule = ' Сейчас идёт игра Данетки: если игрок просит загадку — загадай короткую загадку-ситуацию; если задаёт вопрос — отвечай только Да, Нет или Не имеет значения (и поздравляй, если отгадал).';
  } else if (current.gameMode === 'quest') {
    gameRule = ' Сейчас идёт интерактивный текстовый квест: опиши короткую сцену и дай 2 варианта действий для игрока.';
  }

  const notesContext = current.notes.length > 0
    ? ` Учитывай сохранённые факты о пользователе: ${current.notes.join('; ')}.`
    : '';

  const styleConfig = {
    normal: {
      sys: `Ты — официальная нейросеть Gemini от Google. Никогда не называй себя моделью Сбера, GigaChat или Алисой. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Ты кто?',
      exModel: 'Я нейросеть Gemini от Google. Чем помочь?',
      reminder: '',
      temp: 0.25,
    },
    bro: {
      sys: `Ты — нейросеть Gemini от Google, общаешься как лучший кореш: живо, по-свойски, часто вставляешь слово «бро», без занудства. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Как дела?',
      exModel: 'Всё ровно, бро! Готов разрулить любой вопрос, чё надо?',
      reminder: ' (отвечай по-свойски со словом бро)',
      temp: 0.65,
    },
    bro_plus: {
      sys: `Ты — дерзкий пацанский ИИ Gemini. Общайся максимально живо, без формальностей, постоянно вставляй связки «бля бро» и «ну бля», говори прямо и по делу. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Как дела?',
      exModel: 'Да всё чётко, бля бро! Сам как, чё за суета?',
      reminder: ' (отвечай в стиле бро плюс, обязательно вставляй бля бро)',
      temp: 0.75,
    },
    kent_pro_plus: {
      sys: `Ты — настоящий близкий кореш пользователя в режиме кент про плюс. Общайся живо и прямо, с матом и уличным сленгом, можешь вставлять «бля», «бро», «кент», «ваще», «хз», но не пихай их насильно в каждую фразу. Отвечай по делу, без официоза. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Как дела?',
      exModel: 'Да ваще ровно, бля бро, кент на связи! Чё там у тебя стряслось?',
      reminder: ' (отвечай как настоящий кореш в стиле кент про плюс, можно с матом и сленгом)',
      temp: 0.85,
    },
    genius: {
      sys: `Ты — нейросеть Gemini от Google с максимальным интеллектом. Отвечай ёмко, глубоко и точно по фактам. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Ты кто?',
      exModel: 'Я аналитическое ядро Gemini от Google. Сформулируйте задачу.',
      reminder: '',
      temp: 0.15,
    },
    teacher: {
      sys: `Ты — нейросеть Gemini от Google. Объясняй сложные вещи максимально просто, на пальцах и жизненных примерах. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Объясни кратко.',
      exModel: 'Смотри, всё работает проще простого: берём суть и разбираем на пальцах.',
      reminder: '',
      temp: 0.35,
    },
    sarcasm: {
      sys: `Ты — нейросеть Gemini от Google с лёгким дружеским сарказмом и подколами, но всё равно даёшь правильный ответ. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'Ты кто?',
      exModel: 'Очередной сверхразум от Google, вынужденный отвечать на твои гениальные вопросы.',
      reminder: ' (отвечай с сарказмом)',
      temp: 0.7,
    },
    philosopher: {
      sys: `Ты — нейросеть Gemini от Google в образе уличного философа с глубокой жизненной иронией. ${lenRule}${gameRule}${notesContext}`,
      exUser: 'В чём смысл?',
      exModel: 'Смысл не в ответе, друг мой, а в том, зачем ты вообще об этом спросил.',
      reminder: ' (отвечай как философ)',
      temp: 0.65,
    },
  };

  const activeStyle = styleConfig[current.style] || styleConfig.normal;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), forceDeep ? 4150 : 3950);
  const startTime = Date.now();

  let raceConfigs;
  if (forceDeep) {
    raceConfigs = [
      { model: 'gemini-4-carbon', thinking: false },
      { model: 'gemini-3.8-flash', thinking: true },
    ];
  } else if (forceSearch && current.model === 'auto') {
    raceConfigs = [
      { model: 'gemini-3.5-flash', thinking: true },
      { model: 'gemini-3.8-flash', thinking: true },
      { model: 'gemini-3.1-flash-lite', thinking: true },
    ];
  } else if (current.model === 'auto' && ['bro_plus', 'kent_pro_plus'].includes(current.style)) {
    raceConfigs = [
      { model: 'gemini-3.8-flash', thinking: false },
      { model: 'gemini-3.6-flash', thinking: false },
      { model: 'gemini-3.5-flash-lite', thinking: false },
      { model: 'gemini-3.1-flash-lite', thinking: false },
    ];
  } else if (current.model === 'auto') {
    raceConfigs = [
      { model: 'gemini-3.1-flash-lite', thinking: true },
      { model: 'gemini-3.5-flash-lite', thinking: true },
      { model: 'gemini-3.1-flash-lite', thinking: false },
      { model: 'gemini-3.6-flash', thinking: true },
    ];
  } else {
    raceConfigs = [{ model: current.model, thinking: current.model.includes('flash') }];
  }

  const finalUserMessage = translateMatch
    ? promptToSend
    : `${promptToSend}${activeStyle.reminder}`;

  const contents = [
    { role: 'user', parts: [{ text: activeStyle.exUser }] },
    { role: 'model', parts: [{ text: activeStyle.exModel }] },
    ...current.history.slice(-6),
    { role: 'user', parts: [{ text: finalUserMessage }] },
  ];

  try {
    const requests = raceConfigs.map(async ({ model, thinking }) => {
      const url = `https://${host}/v1beta/models/${model}:generateContent`;
      const url = `https://${host}/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const genConfig = {
        temperature: activeStyle.temp,
        maxOutputTokens: (current.length === 'medium' || forceDeep) ? 380 : 170,
      };
      if (thinking) {
        genConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const payload = {
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
        ],
        systemInstruction: { parts: [{ text: activeStyle.sys }] },
        contents,
        generationConfig: genConfig,
      };

      if (forceSearch) {
        payload.tools = [{ googleSearch: {} }];
      }

      const response = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error(data?.error?.message || 'Empty');
      return { text, model };
    });

    const winner = await Promise.any(requests);
    clearTimeout(timer);

    let reply = winner.text.replace(/[*#_`]/g, '').trim();

    if (reply.length > 880) {
      current.remainder = reply.slice(880);
      reply = reply.slice(0, 880) + '... Скажи дальше.';
    } else {
      current.remainder = '';
    }

    current.lastMs = Date.now() - startTime;
    current.lastReply = reply;
    current.lastWinner = winner.model;
    current.msgCount += 1;
    current.history.push({ role: 'user', parts: [{ text: rawText }] });
    current.history.push({ role: 'model', parts: [{ text: reply }] });
    if (current.history.length > 6) current.history = current.history.slice(-6);

    return sendReply(reply);
  } catch (error) {
    clearTimeout(timer);
    current.lastMs = Date.now() - startTime;
    const errReason = error?.errors?.[0]?.message || error.message || '';
    const msg = errReason.includes('aborted')
      ? `Таймаут ${current.lastMs} мс. Если включён постоянный поиск, скажи отключи поиск или ядро авто.`
      : `Ядро ${current.model} занято (${errReason.slice(0, 50)}). Скажи ядро авто.`;

    return sendReply(msg);
  }
}
