/*!
 * NewBest — «ИИ без обучения».
 * Принцип: слово + окончание. Слова приводятся к основе (окончание отрезается),
 * затем вопрос пользователя сравнивается с вопросами из датасетов по основам.
 * Ничего не обучается: только датасеты, веса редкости слов и порог уверенности.
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /*  Морфология: отрезаем окончания, оставляя основу слова              */
  /* ------------------------------------------------------------------ */

  // Чем длиннее окончание, тем раньше проверяем.
  var ENDINGS = [
    'иями', 'ями', 'ами', 'ость', 'ости',
    'ов', 'ев', 'ий', 'ый', 'ой', 'ей', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие',
    'ых', 'их', 'ым', 'им', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ую', 'юю',
    'ью', 'ья', 'ье', 'ьи', 'ия', 'ии', 'ешь', 'ишь', 'ете', 'ите',
    'ться', 'тся', 'ся', 'сь', 'ить', 'ать', 'ять', 'еть', 'уть', 'ыть',
    'а', 'я', 'о', 'е', 'ы', 'и', 'у', 'ю', 'й', 'ь'
  ].sort(function (a, b) { return b.length - a.length; });

  // Служебные слова: они не считаются «темой» вопроса.
  var STOP_WORDS = [
    'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то',
    'все', 'всё', 'она', 'так', 'его', 'но', 'да', 'ты', 'к', 'у', 'же', 'вы',
    'за', 'бы', 'по', 'только', 'ее', 'её', 'мне', 'было', 'вот', 'от', 'меня',
    'еще', 'ещё', 'нет', 'о', 'из', 'ему', 'теперь', 'когда', 'даже', 'ну',
    'вдруг', 'ли', 'если', 'уже', 'или', 'либо', 'ни', 'быть', 'был', 'была',
    'были', 'него', 'до', 'вас', 'вам', 'ваш', 'ваши', 'ваша', 'опять', 'уж',
    'ведь', 'там', 'потом', 'себя', 'себе', 'собой', 'ничего', 'нибудь', 'ей', 'может',
    'они', 'тут', 'где', 'куда', 'откуда', 'зачем', 'почему', 'есть', 'надо',
    'ней', 'нем', 'нём', 'для', 'мы', 'тебя', 'тебе', 'их', 'чем', 'сам',
    'чтоб', 'без', 'будто', 'чего', 'раз', 'тоже', 'под', 'будет', 'тогда',
    'кто', 'это', 'этот', 'эта', 'эти', 'этом', 'этого', 'того', 'потому',
    'какой', 'какая', 'какие', 'каких', 'совсем', 'ним', 'ними', 'здесь',
    'один', 'почти', 'мой', 'моя', 'мои', 'тем', 'чтобы', 'нее', 'неё',
    'сейчас', 'всех', 'никогда', 'можно', 'при', 'наконец', 'два', 'об',
    'другой', 'хоть', 'после', 'над', 'больше', 'тот', 'через', 'нас', 'про',
    'всего', 'них', 'много', 'разве', 'три', 'эту', 'впрочем', 'свою', 'свой',
    'своя', 'свои', 'этой', 'перед', 'иногда', 'лучше', 'чуть', 'том',
    'нельзя', 'такой', 'такая', 'такие', 'такое', 'им', 'более', 'всегда', 'конечно',
    'всю', 'между', 'очень', 'просто', 'вообще', 'также',
    'the', 'a', 'an', 'is', 'are', 'am', 'was', 'were', 'be', 'been', 'what',
    'how', 'why', 'who', 'when', 'where', 'do', 'does', 'did', 'i', 'you',
    'he', 'she', 'it', 'we', 'they', 'to', 'of', 'and', 'or', 'in', 'on',
    'at', 'for', 'with', 'my', 'me', 'your', 'please', 'can', 'could', 'this',
    'that', 'these', 'those', 'about'
  ].filter(Boolean);

  var STOP = new Set(STOP_WORDS);

  // Небольшие синонимы для частых технических слов (это не обучение, а словарь).
  var ALIASES = {
    'ссд': 'ssd', 'ssd': 'ssd',
    'хдд': 'hdd', 'hdd': 'hdd',
    'озу': 'оперативн', 'оперативка': 'оперативн', 'оперативку': 'оперативн',
    'видюха': 'видеокарт', 'видяху': 'видеокарт', 'видяха': 'видеокарт',
    'вайфай': 'wifi', 'вайфайка': 'wifi'
  };

  function norm(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[’`]/g, "'")
      .replace(/\bwi[\s\-]*fi\b/g, 'wifi');
  }

  function stemRu(w) {
    for (var i = 0; i < ENDINGS.length; i++) {
      var e = ENDINGS[i];
      if (w.length - e.length >= 3 && w.slice(-e.length) === e) {
        return w.slice(0, w.length - e.length);
      }
    }
    return w;
  }

  function stemEn(w) {
    if (w.length <= 4) return w;
    if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
    if (/ing$/.test(w) && w.length > 6) return w.slice(0, -3);
    if (/ed$/.test(w) && w.length > 5) return w.slice(0, -2);
    if (/es$/.test(w) && w.length > 5) return w.slice(0, -2);
    if (/s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
    return w;
  }

  function stem(word) {
    var w = norm(word);
    if (!w) return '';
    if (ALIASES[w]) return ALIASES[w];
    if (/^[а-я]+$/.test(w)) return stemRu(w);
    if (/^[a-z]+$/.test(w)) return stemEn(w);
    return w;
  }

  var STOP_STEMS = new Set(STOP_WORDS.map(stem));
  // Служебное слово не должно случайно стать «темой» из-за отрезанного окончания.
  STOP_WORDS.forEach(function (w) { STOP_STEMS.add(stem(w)); });

  // Просьбы и оценки — это не тема вопроса, а обёртка вокруг неё.
  // Благодаря этому «расскажи про борщ» ищет борщ, а не слово «расскажи».
  var REQUEST_WORDS = (
    'расскажи расскажите рассказывай скажи скажите покажи покажите объясни объясните ' +
    'подскажи подскажите помоги помогите научи научите дай дайте найди найдите поищи ' +
    'хочу хотел хотела ответь ответьте опиши перечисли приведи уточни сформулируй ' +
    'напиши давай подробнее подробней дальше продолжай продолжи'
  ).split(' ');

  var GENERIC_WORDS = (
    'хороший хорошая хорошее хорошие хорошего хорош плохой плохая плохо ' +
    'быстрый быстрая быстро медленный медленно вкусный вкусная вкусно ' +
    'простой простая просто сложный сложно лучший лучшая лучше худший ' +
    'удобный удобно полезный полезно красивый красиво важный важно ' +
    'интересный интересно странный странно нормально норм супер класс ' +
    'круто ужасный ужасно отличный отлично любимый нравится'
  ).split(' ');

  REQUEST_WORDS.concat(GENERIC_WORDS).forEach(function (w) {
    if (w) STOP_STEMS.add(stem(w));
  });

  // Короткие реплики-продолжения: их смысл берётся из контекста диалога.
  var CONTINUE_RE = /^(?:(?:а|и|ну|да|так|хорошо|ок|окей|ладно|ясно|понятно|серьёзно|правда|точно|верно)\s+)?(?:подробнее|подробней|дальше|ещё|еще|продолжай|продолжи|и что|и что дальше|что дальше|как так|и как это|и всё|и все)\s*[?.!…]*$/;

  function tokenize(text) {
    var parts = norm(text).split(/[^\p{L}\p{N}]+/u);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i];
      if (!w || w.length < 2) continue;
      out.push({ w: w, stem: stem(w) });
    }
    return out;
  }

  function uniq(arr) {
    var seen = new Set(), out = [];
    for (var i = 0; i < arr.length; i++) {
      if (!seen.has(arr[i])) { seen.add(arr[i]); out.push(arr[i]); }
    }
    return out;
  }

  function isContent(s) { return !STOP_STEMS.has(s); }

  // Основа A связана с основой B, если они равны или одна — начало другой.
  // Это ловит «привет» / «приветик», «готов» / «готовлю», но не «кот» / «кошка».
  function related(a, b) {
    if (a === b) return true;
    var s = a.length <= b.length ? a : b;
    var l = a.length <= b.length ? b : a;
    if (s.length < 4) return false;
    if (l.slice(0, s.length) !== s) return false;
    return (l.length - s.length) <= Math.max(3, Math.ceil(s.length * 0.6));
  }

  function longestRun(a, b) {
    var best = 0;
    for (var i = 0; i < a.length; i++) {
      for (var j = 0; j < b.length; j++) {
        var k = 0;
        while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k++;
        if (k > best) best = k;
      }
    }
    return best;
  }

  /* ------------------------------------------------------------------ */
  /*  Разбор датасета: q1 / a1, q2 / a2 ...                              */
  /* ------------------------------------------------------------------ */

  function parseDataset(text, fallbackTitle) {
    var lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    var pairs = [];
    var title = '';
    var cur = null;
    var mode = null;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/\s+$/, '');
      var t = line.trim();
      if (!t) continue;

      if (/^#!/.test(t)) {
        var tm = t.match(/^#!\s*(?:title|заголовок|имя)\s*[:=]\s*(.+)$/i);
        if (tm) title = tm[1].trim();
        continue;
      }
      if (/^(#|\/\/|%|;)/.test(t)) continue;
      if (/^[-=*_~]{3,}$/.test(t)) continue;

      // q1 / Q1: / q 1. / a1 / а1 (кириллица) — всё понимаем
      var m = t.match(/^([qQaAаА])\s*(\d{1,3})\s*(?:[.):\-–—]\s*)?(.*)$/);
      if (m) {
        var isQuestion = 'qQ'.indexOf(m[1]) !== -1;
        var num = parseInt(m[2], 10);
        var rest = (m[3] || '').trim();
        if (isQuestion) {
          cur = { num: num, q: rest, answers: [] };
          pairs.push(cur);
          mode = 'q';
        } else {
          if (!cur) { cur = { num: 0, q: '', answers: [] }; pairs.push(cur); }
          if (rest) cur.answers.push(rest);
          mode = 'a';
        }
        continue;
      }

      // Продолжение многострочного вопроса / ответа
      if (cur) {
        if (mode === 'a' && cur.answers.length) {
          cur.answers[cur.answers.length - 1] += ' ' + t;
        } else if (mode === 'q') {
          cur.q = cur.q ? cur.q + ' ' + t : t;
        }
      }
    }

    var clean = [];
    for (var j = 0; j < pairs.length; j++) {
      var p = pairs[j];
      p.q = (p.q || '').trim();
      if (!p.q || !p.answers.length) continue;
      clean.push(p);
    }
    return { title: title || fallbackTitle || 'Без названия', pairs: clean };
  }

  /* ------------------------------------------------------------------ */
  /*  Движок                                                             */
  /* ------------------------------------------------------------------ */

  function Engine() {
    this.datasets = [];
    this.entries = [];
    this.df = new Map();
    this.N = 0;
    this.maxIdf = 4;
    this.history = [];
    this.name = '';
    this.threshold = 0.5; // 0.3 .. 0.8 — минимальное покрытие темы
    this._variant = {};
  }

  Engine.prototype.load = function (list) {
    this.datasets = [];
    this.entries = [];
    this._variant = {};

    for (var i = 0; i < (list || []).length; i++) {
      var ds = list[i] || {};
      var parsed;
      try {
        parsed = parseDataset(ds.text, ds.name);
      } catch (e) {
        this.datasets.push({ name: ds.name || '?', title: ds.name || '?', count: 0, error: String(e) });
        continue;
      }

      var entryList = [];
      for (var k = 0; k < parsed.pairs.length; k++) {
        var p = parsed.pairs[k];
        var toks = tokenize(p.q);
        if (!toks.length) continue;
        var qStems = toks.map(function (t) { return t.stem; });
        var answerStems = [];
        for (var a = 0; a < p.answers.length; a++) {
          var at = tokenize(p.answers[a]);
          for (var b = 0; b < at.length; b++) {
            if (isContent(at[b].stem)) answerStems.push(at[b].stem);
          }
        }
        var contentStems = uniq(qStems.filter(isContent));
        var entry = {
          key: (ds.name || '?') + '#' + p.num,
          dataset: ds.name || '?',
          title: parsed.title,
          num: p.num,
          question: p.q,
          answers: p.answers,
          stems: qStems,
          stemSet: new Set(qStems),
          phrase: qStems.join(' '),
          contentStems: contentStems,
          answerStems: uniq(answerStems).slice(0, 24)
        };
        entryList.push(entry);
        this.entries.push(entry);
      }

      this.datasets.push({
        name: ds.name || '?',
        title: parsed.title,
        count: entryList.length,
        error: ds.error || null
      });
    }

    this._reindex();
    return this.stats();
  };

  Engine.prototype._reindex = function () {
    this.df = new Map();
    for (var i = 0; i < this.entries.length; i++) {
      var seen = new Set(this.entries[i].contentStems);
      seen.forEach(function (s) {
        this.df.set(s, (this.df.get(s) || 0) + 1);
      }, this);
    }
    this.N = this.entries.length;
    this.maxIdf = Math.log((this.N + 1) / 0.5) + 1;
  };

  Engine.prototype.weight = function (s) {
    var df = this.df.get(s) || 0;
    if (!this.N) return 1;
    return Math.log((this.N + 1) / (df + 0.5)) + 1;
  };

  Engine.prototype.stats = function () {
    var active = 0;
    for (var i = 0; i < this.datasets.length; i++) if (this.datasets[i].count) active++;
    return { entries: this.entries.length, datasets: active, files: this.datasets.length };
  };

  Engine.prototype.matchStem = function (entry, s) {
    if (entry.stemSet.has(s)) return s;
    for (var i = 0; i < entry.contentStems.length; i++) {
      if (related(s, entry.contentStems[i])) return entry.contentStems[i];
    }
    return null;
  };

  Engine.prototype.scoreEntry = function (entry, stems) {
    var qs = uniq(stems);
    var sumW = 0, matchedW = 0, contentTotal = 0, contentMatched = 0;
    var matched = [];
    var strong = 0;
    var matchedContentCount = 0;

    for (var i = 0; i < qs.length; i++) {
      var s = qs[i];
      var w = this.weight(s);
      var content = isContent(s);
      sumW += w;
      if (content) contentTotal += w;

      var hit = this.matchStem(entry, s);
      if (!hit) continue;

      matchedW += w;
      if (content) {
        contentMatched += w;
        matchedContentCount++;
        var df = this.df.get(hit) || 0;
        if (this.N && df / this.N <= 0.25) strong = Math.max(strong, w);
      }
      matched.push({ q: s, hit: hit, w: w, content: content });
    }

    var coverage = sumW ? matchedW / sumW : 0;
    var contentCoverage = contentTotal ? contentMatched / contentTotal : 0;

    // Обратное покрытие: насколько вопрос из базы покрыт вопросом пользователя.
    // Нужно, чтобы «что такое» не цеплялось за «Что такое процессор?».
    var entryMatched = 0;
    for (var c = 0; c < entry.contentStems.length; c++) {
      for (var q = 0; q < qs.length; q++) {
        if (qs[q] === entry.contentStems[c] || related(qs[q], entry.contentStems[c])) {
          entryMatched++;
          break;
        }
      }
    }
    var entryCoverage = entry.contentStems.length ? entryMatched / entry.contentStems.length : 1;

    var phrase = 0;
    if (stems.length) {
      var qp = stems.join(' ');
      if ((' ' + entry.phrase + ' ').indexOf(' ' + qp + ' ') !== -1) {
        phrase = 1;
      } else if (stems.length >= 2) {
        var run = longestRun(stems, entry.stems);
        if (run >= 2) phrase = (run / stems.length) * 0.7;
      }
    }

    var score = 0.55 * coverage + 0.30 * contentCoverage + 0.15 * phrase;

    return {
      entry: entry,
      coverage: coverage,
      contentCoverage: contentCoverage,
      entryCoverage: entryCoverage,
      phrase: phrase,
      score: score,
      strong: strong > 0,
      matchedContentCount: matchedContentCount,
      matched: matched
    };
  };

  Engine.prototype.contextStems = function () {
    var ai = null, user = null;
    for (var i = this.history.length - 1; i >= 0; i--) {
      var h = this.history[i];
      if (!ai && h.role === 'ai' && h.stems && h.stems.length) ai = h;
      if (!user && h.role === 'user' && h.stems && h.stems.length) user = h;
      if (ai && user) break;
    }
    var stems = [];
    if (ai) stems = stems.concat(ai.stems);
    if (user) {
      for (var j = 0; j < user.stems.length; j++) {
        if (isContent(user.stems[j])) stems.push(user.stems[j]);
      }
    }
    return uniq(stems).slice(0, 14);
  };

  Engine.prototype.lastEntryKey = function () {
    for (var i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i].role === 'ai') return this.history[i].key || null;
    }
    return null;
  };

  Engine.prototype.fill = function (text) {
    var self = this;
    var stats = this.stats();
    var now = new Date();
    var name = this.name || 'друг';
    return String(text)
      .replace(/\{name\}/gi, name)
      .replace(/\{stats\}/gi, stats.entries + ' пар «вопрос-ответ» в ' + stats.datasets + ' датасетах')
      .replace(/\{time\}/gi, now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }))
      .replace(/\{date\}/gi, now.toLocaleDateString('ru-RU'));
  };

  Engine.prototype.pickAnswer = function (entry) {
    var list = entry.answers;
    if (list.length === 1) return list[0];
    var i = Math.floor(Math.random() * list.length);
    if (this._variant[entry.key] === i) i = (i + 1) % list.length;
    this._variant[entry.key] = i;
    return list[i];
  };

  Engine.prototype.memoryReply = function (raw) {
    var low = norm(raw);

    if (/забудь.*(меня|имя)/.test(low)) {
      this.name = '';
      return { ok: true, kind: 'memory', text: 'Хорошо, забыл твоё имя. Если захочешь — скажи «меня зовут ...».' };
    }

    var m = raw.match(/(?:меня\s+зовут|мо[её]\s+имя|зови\s+меня)\s+([A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё\-]{1,24})/i);
    if (m) {
      var name = m[1].charAt(0).toUpperCase() + m[1].slice(1);
      this.name = name;
      return {
        ok: true,
        kind: 'memory',
        text: 'Приятно познакомиться, ' + name + '! Запомнил имя — теперь оно будет в контексте диалога.'
      };
    }

    if (/^(?:меня\s+зовут|мо[её]\s+имя)\s*[?.!]*$/.test(low)) {
      return {
        ok: true,
        kind: 'memory',
        text: 'Напиши так: «меня зовут Иван» — и я запомню имя.'
      };
    }

    if (/(как\s+меня\s+зовут|кто\s+я\s*[?.!]*$|помнишь.*(меня|имя))/.test(low)) {
      return {
        ok: true,
        kind: 'memory',
        text: this.name
          ? 'Тебя зовут ' + this.name + '. Я помню это с начала диалога.'
          : 'Ты ещё не называл имя. Напиши «меня зовут ...», и я запомню.'
      };
    }

    return null;
  };

  Engine.prototype._pushAi = function (result) {
    if (!result || !result.ok) {
      this.history.push({ role: 'ai', text: result ? result.text : '', stems: [], key: null });
    } else if (result.entry) {
      this.history.push({
        role: 'ai',
        text: result.text,
        // Для контекста храним именно тему вопроса из базы, без слов ответа:
        // иначе «а подробнее?» размывается длинным текстом.
        stems: uniq(result.entry.contentStems).slice(0, 12),
        key: result.entry.key
      });
    } else {
      this.history.push({ role: 'ai', text: result.text, stems: [], key: null });
    }
    this.history = this.history.slice(-30);
  };

  Engine.prototype._refuse = function (raw, scored, usedContext) {
    var text = 'Не нашёл в датасетах ответ на «' + raw + '». Чтобы не сказать что-то не по теме, я лучше промолчу.';
    var alts = [];

    if (scored) {
      for (var i = 0; i < scored.length && alts.length < 3; i++) {
        var s = scored[i];
        if (s.score >= 0.3 && s.matchedContentCount >= 1) {
          alts.push({ question: s.entry.question, dataset: s.entry.dataset, num: s.entry.num, score: s.score });
        }
      }
    }

    if (alts.length) {
      text += '\n\nБлиже всего по словам:\n' + alts.map(function (a, i) {
        return (i + 1) + ') ' + a.question;
      }).join('\n');
    } else {
      text += '\n\nВ моих датасетах пока нет этой темы. Положи свой .txt в папку datasets — я подхвачу его автоматически (формат: q1 / a1, q2 / a2).';
    }

    return {
      ok: false,
      kind: 'refuse',
      text: text,
      confidence: 0,
      alternatives: alts,
      usedContext: !!usedContext
    };
  };

  Engine.prototype.ask = function (rawInput) {
    var raw = String(rawInput == null ? '' : rawInput).trim();
    if (!raw) return { ok: false, kind: 'empty', text: '' };

    var toks = tokenize(raw);
    var stems = toks.map(function (t) { return t.stem; });
    var wordByStem = {};
    toks.forEach(function (t) { if (!wordByStem[t.stem]) wordByStem[t.stem] = t.w; });

    this.history.push({ role: 'user', text: raw, stems: stems });

    var mem = this.memoryReply(raw);
    if (mem) {
      mem.words = [];
      this._pushAi(mem);
      return mem;
    }

    if (!this.entries.length) {
      var empty = this._refuse(raw, null, false);
      empty.text = 'Датасеты не загружены. Положи .txt в папку datasets и обнови страницу — или открой проект через start.bat.';
      this._pushAi(empty);
      return empty;
    }

    var contentStems = uniq(stems.filter(isContent));
    var isContinuation = CONTINUE_RE.test(norm(raw));
    var contextStems = isContinuation ? this.contextStems() : [];
    var followUp = isContinuation && contextStems.length > 0;
    var usedContext = followUp;
    var queryStems = followUp ? contextStems : stems;

    if (isContinuation && !contextStems.length) {
      var noCtx = {
        ok: false,
        kind: 'refuse',
        text: 'Продолжать пока нечего: память диалога пуста. Спроси тему целиком — например «расскажи про борщ».',
        confidence: 0,
        alternatives: [],
        usedContext: false
      };
      this._pushAi(noCtx);
      return noCtx;
    }

    var scored = this.entries.map(function (e) { return this.scoreEntry(e, queryStems); }, this)
      .sort(function (a, b) { return b.score - a.score; });

    var best = scored[0];
    var minCoverage = followUp ? Math.max(0.3, this.threshold - 0.15) : this.threshold;
    var ok = false;

    if (best) {
      if (followUp) {
        // Продолжаем тему прошлого ответа: просто ищем лучшую пару по этим основам.
        ok = best.matchedContentCount >= 1 && best.score >= 0.34;
      } else {
        var contentCount = contentStems.length;

        // Пользователь произнёс вопрос из базы целиком (или почти целиком).
        var phraseOK = best.phrase >= 1 && best.entryCoverage >= 0.75;

        // Тема покрыта достаточно…
        var coverOK = contentCount >= 1 && best.matchedContentCount >= 1 &&
          best.contentCoverage >= minCoverage;

        // …или попалось редкое слово (например, «борщ»), которого нет в других темах.
        var strongOK = contentCount >= 1 && best.matchedContentCount >= 1 && best.strong &&
          best.contentCoverage >= Math.max(0.3, minCoverage - 0.15);

        // Вопрос из одних местоимений («кто ты», «ты кто такой»): совпадение
        // должно покрывать сам вопрос из базы, а не просто одно слово.
        var stopOnlyOK = contentCount === 0 && best.entryCoverage >= 0.75 &&
          best.matched.length >= 2 && best.coverage >= 0.6;

        ok = best.score >= 0.28 && (phraseOK || coverOK || strongOK || stopOnlyOK);
      }
    }

    if (!best || !ok) {
      var refusal = this._refuse(raw, scored, usedContext);
      this._pushAi(refusal);
      return refusal;
    }

    var text = this.fill(this.pickAnswer(best.entry));
    var confidence = Math.max(0.35, Math.min(0.99, 0.45 + best.score * 0.55));

    var result = {
      ok: true,
      kind: 'answer',
      text: text,
      confidence: confidence,
      entry: best.entry,
      source: { dataset: best.entry.dataset, num: best.entry.num, question: best.entry.question },
      matched: best.matched.map(function (m) {
        return { query: wordByStem[m.q] || m.q, stem: m.hit, weight: m.w, content: m.content };
      }),
      usedContext: usedContext,
      debug: {
        coverage: best.coverage,
        contentCoverage: best.contentCoverage,
        entryCoverage: best.entryCoverage,
        phrase: best.phrase,
        score: best.score,
        threshold: minCoverage
      },
      alternatives: scored.slice(1, 3).filter(function (s) { return s.matchedContentCount >= 1; })
        .map(function (s) { return { question: s.entry.question, dataset: s.entry.dataset, num: s.entry.num, score: s.score }; })
    };

    this._pushAi(result);
    return result;
  };

  Engine.prototype.clearHistory = function () {
    this.history = [];
  };

  Engine.prototype.reset = function () {
    this.load([]);
    this.history = [];
    this.name = '';
    this._variant = {};
  };

  var NewBest = {
    Engine: Engine,
    parseDataset: parseDataset,
    tokenize: tokenize,
    stem: stem,
    normalize: norm,
    STOP: STOP,
    STOP_STEMS: STOP_STEMS,
    related: related,
    version: '1.0.0'
  };

  global.NewBest = NewBest;
  if (typeof module !== 'undefined' && module.exports) module.exports = NewBest;
})(typeof window !== 'undefined' ? window : globalThis);
