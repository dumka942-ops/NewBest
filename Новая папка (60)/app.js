/* NewBest — интерфейс. Движок лежит в newbest.js */
(function () {
  'use strict';

  if (typeof NewBest === 'undefined') {
    document.body.innerHTML = '<p style="color:#fff;padding:24px">Не загрузился newbest.js — проверь, что файл лежит рядом с index.html.</p>';
    return;
  }

  var engine = new NewBest.Engine();

  var $ = function (id) { return document.getElementById(id); };
  var messagesEl = $('messages');
  var formEl = $('form');
  var inputEl = $('input');
  var sendBtn = $('sendBtn');
  var dsListEl = $('dsList');
  var dsCountEl = $('dsCount');
  var suggestionsEl = $('suggestions');
  var bannerEl = $('banner');
  var thresholdEl = $('threshold');
  var thresholdValEl = $('thresholdVal');
  var thresholdHintEl = $('thresholdHint');
  var statusDotEl = $('statusDot');
  var statusTextEl = $('statusText');
  var chatSubEl = $('chatSub');
  var memNameEl = $('memName');
  var memTopicEl = $('memTopic');
  var memTurnsEl = $('memTurns');
  var dropEl = $('drop');
  var filePicker = $('filePicker');

  var STORE = {
    chat: 'newbest.chat.v1',
    name: 'newbest.name.v1',
    threshold: 'newbest.threshold.v1',
    local: 'newbest.local.v1',
    ctx: 'newbest.ctx.v1'
  };

  var serverMode = false;
  var serverList = [];
  var localFiles = [];
  var lastSignature = '';
  var chatLog = [];
  var busy = false;
  var pollTimer = null;

  /* ------------------------------------------------------------------ */
  /*  Встроенное демо (когда страница открыта без сервера)               */
  /* ------------------------------------------------------------------ */

  var DEMO = [
    '#! title: Демо (встроенное)',
    'q1: Привет!',
    'a1: Привет! Я NewBest — локальный ИИ без обучения. Работаю на датасетах: сравниваю основы слов и отвечаю только по теме.',
    'q2: Как дела?',
    'a2: Всё ровно: демо-датасет загружен, память работает. А у тебя как дела?',
    'q3: Кто ты?',
    'a3: Я NewBest. Не нейросеть, а движок «слово + окончание»: отрезаю окончания и ищу совпадения в датасетах.',
    'q4: Что ты умеешь?',
    'a4: Отвечаю по {stats}, помню контекст диалога и честно говорю «не знаю», если темы нет. Ещё запоминаю имя.',
    'q5: Как ты работаешь?',
    'a5: Беру вопрос, привожу слова к основе, сравниваю с вопросами из датасетов. Если совпадение ниже порога — не отвечаю, чтобы не сказать не по теме.',
    'q6: Спасибо!',
    'a6: Пожалуйста! Спрашивай ещё.',
    'q7: Пока!',
    'a7: До связи! Контекст диалога останется в памяти браузера.',
    'q8: Что такое контекст?',
    'a8: Это память последних реплик. Поэтому короткое «а подробнее?» я понимаю без повторения темы.',
    'q9: Как добавить свой датасет?',
    'a9: Положи .txt в папку datasets (или перетащи файл в окно). Формат: q1 — вопрос, a1 — ответ, потом q2 и a2.',
    'q10: Почему ты не отвечаешь на всё?',
    'a10: Потому что я не должен выдумывать. Если совпадение слабое, лучше промолчать, чем ответить не по теме.'
  ].join('\n');

  /* ------------------------------------------------------------------ */
  /*  Мелкие помощники                                                   */
  /* ------------------------------------------------------------------ */

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function hash(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return h;
  }

  function pct(x) { return Math.round((x || 0) * 100) + '%'; }

  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function store(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* приватный режим */ }
  }

  function readStore(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }

  function scrollBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  /* ------------------------------------------------------------------ */
  /*  Загрузка датасетов                                                 */
  /* ------------------------------------------------------------------ */

  function rebuild(force) {
    var merged = serverList.filter(function (d) {
      return !localFiles.some(function (l) { return l.name === d.name; });
    }).concat(localFiles);

    var demo = false;
    if (!merged.length && !serverMode) {
      merged = [{ name: 'demo.txt', text: DEMO, size: DEMO.length, mtime: 0 }];
      demo = !serverMode;
    }

    var sig = merged.map(function (d) {
      return d.name + ':' + (d.text ? d.text.length : 0) + ':' + (d.text ? hash(d.text) : 0);
    }).join('|') + '|' + serverMode;

    if (!force && sig === lastSignature) return;
    lastSignature = sig;

    engine.load(merged);
    renderDatasets();
    refreshSuggestions();
    refreshMemory();
    updateStatus();
    if (!messagesEl.children.length) welcome(demo);
  }

  function loadServer(initial) {
    return fetch('api/datasets', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        serverMode = true;
        serverList = (data && Array.isArray(data.datasets)) ? data.datasets : [];
        setBanner(false);
        rebuild(false);
        return true;
      })
      .catch(function () {
        var wasOnline = serverMode;
        serverMode = false;
        serverList = [];
        if (initial || wasOnline) {
          setBanner(true);
          rebuild(true);
        }
        return false;
      });
  }

  function startPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(function () {
      if (serverMode) loadServer(false);
    }, 6000);
  }

  function setBanner(show) {
    bannerEl.hidden = !show;
    if (!show) { bannerEl.textContent = ''; return; }
    bannerEl.innerHTML = 'Страница открыта напрямую (file://), поэтому браузер не видит папку <code>datasets/</code>. ' +
      'Запусти <b>start.bat</b> или <code>python server.py</code> — и все файлы подхватятся автоматически. ' +
      'Пока работает встроенное демо и перетаскивание <b>.txt</b> в окно.';
  }

  /* ------------------------------------------------------------------ */
  /*  Отрисовка сайдбара                                                 */
  /* ------------------------------------------------------------------ */

  function renderDatasets() {
    dsListEl.innerHTML = '';
    var files = 0;
    var pairs = 0;

    engine.datasets.forEach(function (d) {
      if (d.count) files++;
      pairs += d.count;

      var isLocal = localFiles.some(function (l) { return l.name === d.name; });
      var isDemo = !serverMode && d.name === 'demo.txt';

      var li = document.createElement('li');

      li.appendChild(el('span', 'bullet' + (d.count ? (isDemo ? ' demo' : '') : ' empty')));

      var name = el('div', 'name', d.title || d.name);
      name.title = d.title || d.name;
      var file = el('span', 'file', d.name + (isLocal ? ' · локально' : isDemo ? ' · демо' : ''));
      name.appendChild(file);
      li.appendChild(name);

      li.appendChild(el('span', 'count', d.count ? d.count + ' п.' : '—'));
      dsListEl.appendChild(li);
    });

    if (!engine.datasets.length) {
      var li = document.createElement('li');
      li.appendChild(el('span', 'bullet empty'));
      var name = el('div', 'name', 'Пока пусто');
      name.appendChild(el('span', 'file', 'datasets/'));
      li.appendChild(name);
      li.appendChild(el('span', 'count', '0'));
      dsListEl.appendChild(li);
    }

    dsCountEl.textContent = String(files);
  }

  function updateStatus() {
    var s = engine.stats();
    var countText = s.entries + ' пар · ' + s.datasets + ' датасет' + plural(s.datasets);

    if (serverMode) {
      statusDotEl.className = 'dot';
      statusTextEl.textContent = countText + ' · сервер';
      chatSubEl.textContent = countText;
    } else {
      statusDotEl.className = 'dot loading';
      statusTextEl.textContent = s.entries ? countText + ' · демо' : 'нет датасетов';
      chatSubEl.textContent = s.entries ? countText + ' · демо-режим' : 'датасеты не загружены';
    }
  }

  function plural(n) {
    var a = Math.abs(n) % 100;
    var b = a % 10;
    if (a > 10 && a < 20) return 'ов';
    if (b === 1) return '';
    if (b >= 2 && b <= 4) return 'а';
    return 'ов';
  }

  function refreshMemory() {
    memNameEl.textContent = engine.name || '—';
    memNameEl.title = engine.name || '';

    var topic = '—';
    for (var i = chatLog.length - 1; i >= 0; i--) {
      var m = chatLog[i];
      if (m.role === 'ai' && m.meta && m.meta.source && m.meta.source.question) {
        topic = m.meta.source.question;
        break;
      }
    }
    memTopicEl.textContent = topic;
    memTopicEl.title = topic;

    var turns = 0;
    for (var j = 0; j < engine.history.length; j++) if (engine.history[j].role === 'user') turns++;
    memTurnsEl.textContent = String(turns);
  }

  function refreshSuggestions() {
    suggestionsEl.innerHTML = '';
    if (!engine.entries.length) return;

    var seen = {};
    var pool = [];
    for (var i = 0; i < engine.entries.length; i++) {
      var q = engine.entries[i].question.replace(/\s+/g, ' ').trim();
      if (q.length < 3 || q.length > 48) continue;
      if (/[{}]/.test(q)) continue;
      var k = q.toLowerCase();
      if (seen[k]) continue;
      seen[k] = 1;
      pool.push(q);
    }

    shuffle(pool);
    var n = Math.min(4, pool.length);
    for (var j = 0; j < n; j++) {
      (function (text) {
        var btn = el('button', 'sugg', text);
        btn.type = 'button';
        btn.addEventListener('click', function () { send(text); });
        suggestionsEl.appendChild(btn);
      })(pool[j]);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Сообщения                                                          */
  /* ------------------------------------------------------------------ */

  function slimMeta(m) {
    if (!m) return null;
    return {
      kind: m.kind,
      confidence: m.confidence || 0,
      source: m.source || null,
      matched: m.matched || null,
      usedContext: !!m.usedContext,
      debug: m.debug || null,
      alternatives: m.alternatives || null
    };
  }

  function renderMeta(meta) {
    if (!meta || meta.kind === 'hello' || meta.kind === 'empty') return null;

    var bar = el('div', 'meta');

    if (meta.kind === 'answer' && meta.source) {
      bar.appendChild(el('span', 'badge', meta.source.dataset.replace(/\.(txt|md|text|qna)$/i, '') + ' · q' + meta.source.num));
      var c = Math.round((meta.confidence || 0) * 100);
      var conf = el('span', 'conf' + (c < 55 ? ' low' : ''), c + '%');
      bar.appendChild(conf);
      if (meta.usedContext) bar.appendChild(el('span', 'badge ctx', 'контекст'));
    } else if (meta.kind === 'refuse') {
      bar.appendChild(el('span', 'badge warn', 'нет надёжного совпадения'));
    } else if (meta.kind === 'memory') {
      bar.appendChild(el('span', 'badge mem', 'память'));
    } else {
      return null;
    }

    bar.appendChild(el('span', 'time', new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })));
    return bar;
  }

  function renderDebug(meta) {
    if (!meta) return null;
    var hasMatched = meta.matched && meta.matched.length;
    if (!hasMatched && !meta.debug && !(meta.alternatives && meta.alternatives.length) && !meta.source) return null;

    var details = document.createElement('details');
    details.className = 'debug';
    details.appendChild(el('summary', null, 'как я думал'));

    var body = el('div', 'debug-body');

    if (meta.source) {
      body.appendChild(el('div', 'debug-label', 'вопрос в базе:'));
      body.appendChild(el('div', 'debug-nums', meta.source.question));
    }

    if (hasMatched) {
      body.appendChild(el('div', 'debug-label', 'совпавшие основы (слово → основа):'));
      var chips = el('div', 'chips');
      meta.matched.forEach(function (m) {
        chips.appendChild(el('span', 'chip' + (m.content ? '' : ' stop'), (m.query || m.stem) + ' → ' + m.stem));
      });
      body.appendChild(chips);
    } else if (meta.kind === 'refuse') {
      body.appendChild(el('div', 'debug-label', 'ни одна основа не дала достаточного совпадения — поэтому отказ.'));
    }

    if (meta.debug) {
      var d = meta.debug;
      body.appendChild(el('div', 'debug-nums',
        'покрытие ' + pct(d.coverage) +
        ' · тема ' + pct(d.contentCoverage) +
        ' · база ' + pct(d.entryCoverage) +
        ' · фраза ' + pct(d.phrase) +
        ' · порог ' + pct(d.threshold) +
        ' · итог ' + pct(d.score)));
    }

    if (meta.alternatives && meta.alternatives.length) {
      body.appendChild(el('div', 'debug-label', 'другие близкие вопросы:'));
      meta.alternatives.forEach(function (a) {
        body.appendChild(el('div', 'debug-nums', '• ' + a.question + '  (' + pct(a.score) + ')'));
      });
    }

    details.appendChild(body);
    return details;
  }

  function appendMessage(role, text, meta, skipLog) {
    var wrap = el('div', 'msg ' + (role === 'user' ? 'user' : 'ai'));
    if (role === 'ai' && meta && meta.kind) wrap.classList.add(meta.kind);

    if (role === 'ai') wrap.appendChild(el('div', 'avatar', 'NB'));

    var bubble = el('div', 'bubble');
    bubble.appendChild(el('div', 'text', text));

    if (meta) {
      var bar = renderMeta(meta);
      if (bar) bubble.appendChild(bar);
      var dbg = renderDebug(meta);
      if (dbg) bubble.appendChild(dbg);
    }

    wrap.appendChild(bubble);
    messagesEl.appendChild(wrap);

    if (!skipLog) {
      chatLog.push({ role: role, text: text, meta: slimMeta(meta) });
      persistChat();
    }

    scrollBottom();
  }

  function welcome(isDemo) {
    var s = engine.stats();
    var text;
    if (!s.entries) {
      text = 'Привет! Я NewBest. Пока не загружено ни одной пары «вопрос-ответ».\n\n' +
        'Положи .txt в папку datasets и обнови страницу — или перетащи файл прямо в окно.';
    } else if (isDemo) {
      text = 'Привет! Я NewBest — локальный ИИ без обучения. Сейчас работает встроенное демо на ' +
        s.entries + ' пар.\n\nЧтобы подключить папку datasets целиком, запусти start.bat. А пока — спроси что-нибудь или нажми подсказку ниже.';
    } else {
      text = 'Привет! Я NewBest — локальный ИИ без обучения. У меня ' + s.entries + ' пар «вопрос-ответ» в ' +
        s.datasets + ' датасет' + plural(s.datasets) + '.\n\n' +
        'Спроси что-нибудь. Если темы нет в датасетах, я честно скажу «не знаю», чтобы не ответить не по теме.';
    }
    appendMessage('ai', text, { kind: 'hello' }, true);
  }

  function showTyping() {
    var wrap = el('div', 'msg ai typing');
    wrap.id = 'typing';
    wrap.appendChild(el('div', 'avatar', 'NB'));
    var bubble = el('div', 'bubble');
    bubble.appendChild(el('i'));
    bubble.appendChild(el('i'));
    bubble.appendChild(el('i'));
    wrap.appendChild(bubble);
    messagesEl.appendChild(wrap);
    scrollBottom();
  }

  function hideTyping() {
    var t = document.getElementById('typing');
    if (t) t.remove();
  }

  function setBusy(value) {
    busy = value;
    sendBtn.disabled = value;
  }

  function send(text) {
    text = String(text == null ? '' : text).trim();
    if (!text || busy) return;

    inputEl.value = '';
    autosize();
    appendMessage('user', text, null);

    setBusy(true);
    var result = engine.ask(text);

    showTyping();
    var delay = Math.min(760, 170 + Math.min(320, result.text.length) * 1.5);

    setTimeout(function () {
      hideTyping();
      appendMessage('ai', result.text, result);
      setBusy(false);
      store(STORE.name, engine.name);
      store(STORE.ctx, { name: engine.name, stems: engine.contextStems(), key: engine.lastEntryKey() });
      refreshMemory();
      refreshSuggestions();
      updateStatus();
      inputEl.focus();
    }, delay);
  }

  function autosize() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(168, Math.max(26, inputEl.scrollHeight)) + 'px';
  }

  /* ------------------------------------------------------------------ */
  /*  Сохранение / восстановление                                        */
  /* ------------------------------------------------------------------ */

  function persistChat() {
    store(STORE.chat, chatLog.slice(-80));
  }

  function persistLocal() {
    var payload = localFiles.map(function (f) {
      return { name: f.name, text: f.text, size: f.size, mtime: f.mtime };
    });
    var json = JSON.stringify(payload);
    if (json.length > 1600000) return; // слишком много для localStorage
    try { localStorage.setItem(STORE.local, json); } catch (e) { /* ignore */ }
  }

  function restore() {
    engine.name = String(readStore(STORE.name, '') || '');

    var savedLocal = readStore(STORE.local, []);
    if (Array.isArray(savedLocal)) {
      localFiles = savedLocal.filter(function (f) {
        return f && f.name && typeof f.text === 'string';
      });
    }

    var savedChat = readStore(STORE.chat, []);
    if (!Array.isArray(savedChat)) savedChat = [];

    var rest = [];
    savedChat.forEach(function (m) {
      if (!m || typeof m.text !== 'string') return;
      if (m.role !== 'user' && m.role !== 'ai') return;
      appendMessage(m.role, m.text, m.meta || null, true);
      chatLog.push({ role: m.role, text: m.text, meta: m.meta || null });
      rest.push(m);
    });

    // Восстанавливаем контекст диалога для движка (служебные заметки пропускаем).
    rest.slice(-20).forEach(function (m) {
      if (m.role === 'ai' && m.meta && m.meta.kind === 'note') return;
      engine.history.push({
        role: m.role,
        text: m.text,
        stems: NewBest.tokenize(m.text).map(function (t) { return t.stem; }),
        key: null
      });
    });
    engine.history = engine.history.slice(-30);

    // Контекст прошлого ответа (основы темы) — чтобы «а подробнее?»
    // работало и после перезагрузки страницы.
    var savedCtx = readStore(STORE.ctx, null);
    if (savedCtx) {
      if (savedCtx.name) engine.name = String(savedCtx.name);
      if (Array.isArray(savedCtx.stems) && savedCtx.stems.length) {
        engine.history.push({ role: 'ai', text: '', stems: savedCtx.stems, key: savedCtx.key || null });
        engine.history = engine.history.slice(-30);
      }
    }

    setThreshold(readStore(STORE.threshold, 50), false);
  }

  function setThreshold(value, persist) {
    var n = Math.round(Number(value));
    if (!isFinite(n)) n = 50;
    n = Math.max(30, Math.min(80, n));

    engine.threshold = n / 100;
    thresholdEl.value = String(n);
    thresholdValEl.textContent = String(n);
    thresholdEl.style.setProperty('--fill', ((n - 30) / 50 * 100) + '%');

    if (n <= 40) {
      thresholdHintEl.textContent = 'Мягко: отвечаю чаще, но иногда могу промахнуться темой.';
    } else if (n >= 70) {
      thresholdHintEl.textContent = 'Жёстко: почти всегда «не знаю», зато без ответов не по теме.';
    } else {
      thresholdHintEl.textContent = 'Баланс: отвечаю, когда тема совпала достаточно уверенно.';
    }

    if (persist) store(STORE.threshold, n);
  }

  /* ------------------------------------------------------------------ */
  /*  Файлы: выбор и перетаскивание                                      */
  /* ------------------------------------------------------------------ */

  function readFile(file) {
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve({
          name: file.name,
          text: String(reader.result || ''),
          size: file.size,
          mtime: Date.now(),
          local: true
        });
      };
      reader.onerror = function () { resolve(null); };
      reader.readAsText(file, 'utf-8');
    });
  }

  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return /\.(txt|md|text|qna)$/i.test(f.name);
    });

    if (!files.length) {
      appendMessage('ai', 'Нужен текстовый файл .txt (подойдут .md и .qna). Формат: q1 — вопрос, a1 — ответ.', { kind: 'refuse' });
      return;
    }

    Promise.all(files.map(readFile)).then(function (loaded) {
      loaded.forEach(function (f) {
        if (!f) return;
        localFiles = localFiles.filter(function (l) { return l.name !== f.name; });
        localFiles.push(f);
      });
      persistLocal();
      rebuild(true);
      updateStatus();
      appendMessage('ai', 'Добавил ' + loaded.length + ' файл(ов) в память страницы. Формат распознан: ' +
        engine.stats().entries + ' пар «вопрос-ответ» в ' + engine.stats().datasets + ' датасетах.', { kind: 'note' });
    });
  }

  /* ------------------------------------------------------------------ */
  /*  События                                                            */
  /* ------------------------------------------------------------------ */

  formEl.addEventListener('submit', function (e) {
    e.preventDefault();
    send(inputEl.value);
  });

  inputEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(inputEl.value);
    }
  });

  inputEl.addEventListener('input', autosize);

  thresholdEl.addEventListener('input', function () {
    setThreshold(thresholdEl.value, true);
  });

  $('reloadBtn').addEventListener('click', function () {
    lastSignature = '';
    loadServer(false);
  });

  $('pickBtn').addEventListener('click', function () { filePicker.click(); });

  filePicker.addEventListener('change', function () {
    handleFiles(filePicker.files);
    filePicker.value = '';
  });

  $('clearBtn').addEventListener('click', function () {
    engine.clearHistory();
    engine.name = '';
    chatLog = [];
    messagesEl.innerHTML = '';
    persistChat();
    store(STORE.name, '');
    try { localStorage.removeItem(STORE.ctx); } catch (e) { /* ignore */ }
    refreshMemory();
    welcome(!serverMode);
    inputEl.focus();
  });

  var dragDepth = 0;

  window.addEventListener('dragenter', function (e) {
    if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') !== -1) {
      dragDepth++;
      dropEl.classList.add('on');
    }
  });

  window.addEventListener('dragleave', function () {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dropEl.classList.remove('on');
  });

  window.addEventListener('dragover', function (e) {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });

  window.addEventListener('drop', function (e) {
    e.preventDefault();
    dragDepth = 0;
    dropEl.classList.remove('on');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      handleFiles(e.dataTransfer.files);
    }
  });

  window.addEventListener('focus', function () {
    if (serverMode) loadServer(false);
  });

  /* ------------------------------------------------------------------ */
  /*  Старт                                                              */
  /* ------------------------------------------------------------------ */

  restore();
  // Сначала пробуем сервер: если он есть, демо не мелькнёт зря.
  // Если сервера нет, loadServer сам переключится на встроенное демо.
  loadServer(true);
  startPolling();
  autosize();
  inputEl.focus();
})();
