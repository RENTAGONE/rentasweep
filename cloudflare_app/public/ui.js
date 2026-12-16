/*!
 * RentaSweep shared runtime (ui.js), Hot Bubblegum Ink edition
 *
 * Exposes window.RS and a read-only global BRAND_NAME.
 *
 *   apiFetch(path, { method, query, body, signal }) resolves to { data, ms, status }
 *   and throws ApiError (code = data.code || data.error, status, retryAfter, data).
 *   Every response updates the edge heartbeat latency. The x-app-brand response
 *   header, when present, replaces BRAND_NAME and every [data-brand] node.
 *
 * Pages call RS.ready(fn) to run code after the runtime has bound the DOM.
 * All dynamic text goes through textContent. escapeHtml() exists for the rare
 * string-built case and every URL passes safeUrl() first.
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ config */
  var DEFAULT_BRAND = 'RentaSweep';
  var brandName = DEFAULT_BRAND;
  Object.defineProperty(window, 'BRAND_NAME', {
    get: function () { return brandName; },
    configurable: true
  });

  var KEY_EMAIL = 'rs_email';
  var KEY_AUDIO = 'rs_audio';
  var KEY_THEME_BASE = 'rs_theme_base';
  var KEY_THEME_ACCENT = 'rs_theme_accent';
  var KEY_THEME = 'rs_theme';
  var ALLOWED_PROTOCOLS = ['http:', 'https:', 'tel:', 'mailto:', 'viber:'];
  var EMAIL_QUERY_PATHS = ['/api/auth/me', '/api/leads'];
  var EMAIL_BODY_PATHS = ['/api/leads/status', '/api/leads/bulk', '/api/auth/device/approve'];
  var reduceMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  /* ----------------------------------------------------------------- helpers */
  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del: function (k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } },
    getJSON: function (k, fallback) {
      try {
        var v = JSON.parse(window.localStorage.getItem(k));
        return v == null ? fallback : v;
      } catch (e) { return fallback; }
    },
    setJSON: function (k, v) { return store.set(k, JSON.stringify(v)); }
  };

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
  function escapeHtml(v) {
    return String(v == null ? '' : v).replace(/[&<>"'`]/g, function (c) { return ESC[c]; });
  }

  /* Returns an absolute href when the protocol is allowed, otherwise ''. */
  function safeUrl(raw) {
    if (raw == null) return '';
    var s = String(raw).trim();
    if (!s || /[\u0000-\u001f\u007f\s]/.test(s)) return '';
    var u;
    try { u = new URL(s, document.baseURI); } catch (e) { return ''; }
    if (ALLOWED_PROTOCOLS.indexOf(u.protocol) === -1) return '';
    return u.href;
  }

  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) {
    root = root || document;
    var list = Array.prototype.slice.call(root.querySelectorAll(sel));
    if (root.nodeType === 1 && root.matches && root.matches(sel)) list.unshift(root);
    return list;
  }
  function setText(el, text) { if (el) el.textContent = text == null ? '' : String(text); return el; }

  /* Safe element builder: text children become text nodes, URLs are checked,
     on* attributes and inline styles are ignored. */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'href' || k === 'src' || k === 'action') {
          var u = safeUrl(v);
          if (u) el.setAttribute(k, u);
        } else if (k.slice(0, 2) === 'on' || k === 'style') return;
        else el.setAttribute(k, v === true ? '' : String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) appendChild(el, arguments[i]);
    return el;
  }
  function appendChild(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { appendChild(el, x); }); return; }
    el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }

  /* SVG markup below is a trusted constant, never user content. */
  function svgNode(markup) {
    var t = document.createElement('template');
    t.innerHTML = markup.trim();
    return t.content.firstChild;
  }
  var SVG_ATTR = 'width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"';
  var ICONS = {
    plane: '<svg ' + SVG_ATTR + '><path d="M3.5 11.2 20.5 3.5l-7.2 17-2.4-7.4z"/><path d="M10.9 13.1 20.5 3.5"/></svg>',
    check: '<svg class="check" ' + SVG_ATTR + '><path pathLength="1" d="M5 12.5l4.6 4.6L19 7.5"/></svg>',
    copy: '<svg class="ico-copy" ' + SVG_ATTR + '><rect x="9" y="9" width="11" height="11" rx="1"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
    download: '<svg ' + SVG_ATTR + '><path d="M5 20h14"/><g class="arrow"><path d="M12 4v11"/><path d="m7 11 5 5 5-5"/></g></svg>',
    refresh: '<svg ' + SVG_ATTR + '><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
    padlock: '<svg class="padlock" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="3" y="7" width="10" height="7.5" rx="1.2"/><path class="shackle" d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>',
    search: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
    crosshair: '<svg width="12" height="12" viewBox="0 0 11 11" aria-hidden="true" focusable="false"><path class="m" d="M5.5 0V11M0 5.5H11"/><path class="o" d="M5.5 0V11M0 5.5H11"/></svg>'
  };
  function icon(name) { return svgNode(ICONS[name]); }

  var fmt = {
    int: function (n) { return new Intl.NumberFormat('en-US').format(Number(n) || 0); },
    ms: function (n) { return Math.round(Number(n) || 0) + 'ms'; }
  };

  function tween(dur, onUpdate) {
    if (!dur || reduceMotion.matches) { onUpdate(1); return function () {}; }
    var t0 = performance.now(), raf = 0, stopped = false;
    function step(now) {
      if (stopped) return;
      var t = Math.min(1, (now - t0) / dur);
      onUpdate(1 - Math.pow(1 - t, 3));
      if (t < 1) raf = requestAnimationFrame(step);
    }
    raf = requestAnimationFrame(step);
    return function () { stopped = true; cancelAnimationFrame(raf); };
  }

  /* Animates an SVG circle arc (stroke-dashoffset) and a number from 0 to `to`. */
  function animateScore(o) {
    var to = Math.max(0, Number(o.to) || 0);
    var max = Number(o.max) || 100;
    var ratio = Math.min(1, to / max);
    var r = Number(o.arc.getAttribute('r')) || 52;
    var C = 2 * Math.PI * r;
    o.arc.style.strokeDasharray = String(C);
    function apply(p) {
      o.arc.style.strokeDashoffset = String(C * (1 - ratio * p));
      o.num.textContent = String(Math.round(to * p));
    }
    apply(0);
    return tween(o.ms || 900, apply);
  }

  function stopwatch(el) {
    var t0 = 0, raf = 0, running = false;
    function text(ms) { var s = ms / 1000; return (s < 10 ? '0' : '') + s.toFixed(2) + 's'; }
    function tick() { el.textContent = text(performance.now() - t0); raf = requestAnimationFrame(tick); }
    return {
      start: function () {
        cancelAnimationFrame(raf);
        t0 = performance.now(); running = true; el.setAttribute('data-running', 'true'); tick();
      },
      stop: function () {
        var d = performance.now() - t0;
        if (running) { cancelAnimationFrame(raf); running = false; el.textContent = text(d); el.setAttribute('data-running', 'false'); }
        return d;
      },
      reset: function () {
        cancelAnimationFrame(raf); running = false;
        el.textContent = '00.00s'; el.setAttribute('data-running', 'false');
      }
    };
  }

  function copyText(text) {
    var value = String(text == null ? '' : text);
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(value).then(function () { return true; }, function () { return legacyCopy(value); });
    }
    return Promise.resolve(legacyCopy(value));
  }
  function legacyCopy(value) {
    var ta = h('textarea', { 'aria-hidden': 'true', tabindex: '-1', readonly: true });
    ta.value = value;
    ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* CSV with quote escaping and a spreadsheet formula injection guard. */
  function toCSV(rows, columns) {
    rows = rows || [];
    var cols = columns;
    if (!cols) {
      cols = [];
      rows.forEach(function (r) { Object.keys(r).forEach(function (k) { if (cols.indexOf(k) === -1) cols.push(k); }); });
    }
    function cell(v) {
      if (v == null) return '';
      if (typeof v === 'object') v = JSON.stringify(v);
      var s = String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var lines = [cols.map(cell).join(',')];
    rows.forEach(function (r) { lines.push(cols.map(function (c) { return cell(r[c]); }).join(',')); });
    return lines.join('\r\n');
  }

  /* ------------------------------------------------------------------- brand */
  function cleanBrand(v) {
    return String(v || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40);
  }
  function applyBrand(prev) {
    qsa('[data-brand]').forEach(function (n) { n.textContent = brandName; });
    qsa('[data-brand-upper]').forEach(function (n) { n.textContent = brandName.toUpperCase(); });
    if (prev && prev !== brandName && document.title.indexOf(prev) > -1) {
      document.title = document.title.split(prev).join(brandName);
    }
  }
  function setBrand(v) {
    var next = cleanBrand(v);
    if (!next || next === brandName) return;
    var prev = brandName;
    brandName = next;
    applyBrand(prev);
  }

  /* ----------------------------------------------------------------- session */
  var session = {
    getEmail: function () { return store.get(KEY_EMAIL) || ''; },
    setEmail: function (e) { if (e) store.set(KEY_EMAIL, String(e).trim().toLowerCase()); },
    clear: function () { store.del(KEY_EMAIL); }
  };

  /* --------------------------------------------------------------------- api */
  function ApiError(code, message, status, retryAfter, data) {
    var e = new Error(message || String(code));
    e.name = 'ApiError';
    e.code = String(code || 'UNKNOWN');
    e.status = status || 0;
    e.retryAfter = retryAfter == null || isNaN(retryAfter) ? null : Number(retryAfter);
    e.data = data || null;
    return e;
  }

  function apiFetch(path, opts) {
    opts = opts || {};
    var method = String(opts.method || 'GET').toUpperCase();
    var url = new URL(path, document.baseURI);
    var query = Object.assign({}, opts.query || {});
    var body = opts.body == null ? null : Object.assign({}, opts.body);
    var email = session.getEmail();

    if (method === 'GET' && EMAIL_QUERY_PATHS.indexOf(url.pathname) > -1 && email &&
        !query.email && !url.searchParams.has('email')) {
      query.email = email;
    }
    // The Worker session helper binds the rs_session cookie to the account
    // email. Every same-origin API call carries it so cookie sessions work on
    // bulk, pitch, branch, DNC and device routes from the v2 portal.
    if (email && url.pathname.indexOf('/api/') === 0 && !query.email && !url.searchParams.has('email')) {
      query.email = email;
    }
    if (method === 'POST' && EMAIL_BODY_PATHS.indexOf(url.pathname) > -1 && email) {
      body = body || {};
      if (!body.email) body.email = email;
    }
    Object.keys(query).forEach(function (k) {
      var v = query[k];
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    });

    var init = {
      method: method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: opts.signal
    };
    if (body && method !== 'GET') {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    var t0 = performance.now();
    return fetch(url.toString(), init).then(function (res) {
      var ms = Math.round(performance.now() - t0);
      var brand = res.headers.get('x-app-brand');
      if (brand) setBrand(brand);
      heartbeat.report(ms, res.status);
      return res.text().then(function (text) {
        var data = {};
        if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
        if (data === null || typeof data !== 'object') {
          if (res.ok) data = {};
          else data = { ok: false, code: 'HTTP_' + res.status };
        }
        if (!res.ok || data.ok === false) {
          var code = data.code || data.error || ('HTTP_' + res.status);
          if (typeof code !== 'string') code = 'UNKNOWN';
          var message = data.message || (data.code && typeof data.error === 'string' ? data.error : '') ||
            (!data.code && typeof data.error === 'string' ? data.error : '');
          var retry = data.retry_after != null ? Number(data.retry_after) : Number(res.headers.get('retry-after'));
          throw ApiError(code, message, res.status, retry, data);
        }
        return { data: data, ms: ms, status: res.status };
      });
    }, function (err) {
      if (err && err.name === 'AbortError') throw err;
      heartbeat.fail();
      throw ApiError('NETWORK', 'The request never reached the edge.', 0, null, null);
    });
  }

  var api = {
    get: function (path, query, opts) { return apiFetch(path, Object.assign({}, opts, { method: 'GET', query: query })); },
    post: function (path, body, opts) { return apiFetch(path, Object.assign({}, opts, { method: 'POST', body: body || {} })); }
  };

  var auth = {
    verify: function (o) {
      o = o || {};
      var body = o.magic ? { magic: o.magic } : { email: o.email, code: o.code };
      if (o.magic && o.email) body.email = o.email;
      return apiFetch('/api/auth/verify', { method: 'POST', body: body }).then(function (r) {
        if (r.data && r.data.email) session.setEmail(r.data.email);
        return r;
      });
    },
    me: function () { return apiFetch('/api/auth/me'); },
    logout: function () {
      return apiFetch('/api/auth/logout', { method: 'POST', body: {} }).then(function (r) { session.clear(); return r; });
    },
    magicFromLocation: function () {
      var p = new URLSearchParams(window.location.search);
      var m = p.get('magic') || p.get('token');
      if (m && window.history && history.replaceState) {
        p.delete('magic'); p.delete('token');
        var q = p.toString();
        history.replaceState(null, '', window.location.pathname + (q ? '?' + q : '') + window.location.hash);
      }
      return m || '';
    }
  };

  /* --------------------------------------------------------------- heartbeat */
  var heartbeat = {
    state: 'checking', ms: null, timer: 0,
    render: function () {
      var label = heartbeat.state.toUpperCase();
      qsa('[data-edge]').forEach(function (n) { n.setAttribute('data-state', heartbeat.state); });
      qsa('[data-edge-label]').forEach(function (n) { n.textContent = label; });
      qsa('[data-edge-ms]').forEach(function (n) { n.textContent = heartbeat.ms == null ? '--' : heartbeat.ms + 'ms'; });
    },
    report: function (ms, status) {
      heartbeat.ms = ms;
      heartbeat.state = status >= 500 ? 'degraded' : 'online';
      heartbeat.render();
    },
    fail: function () { heartbeat.ms = null; heartbeat.state = 'offline'; heartbeat.render(); },
    ping: function () { return apiFetch('/api/health').catch(function () { /* state already set */ }); },
    start: function () {
      heartbeat.render();
      heartbeat.ping();
      clearInterval(heartbeat.timer);
      heartbeat.timer = setInterval(function () { if (!document.hidden) heartbeat.ping(); }, 30000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) heartbeat.ping(); });
    }
  };

  /* ------------------------------------------------------------------- audio */
  var audio = {
    enabled: false, ctx: null,
    init: function () { audio.enabled = store.get(KEY_AUDIO) === '1'; audio.sync(); },
    ensure: function () {
      if (!audio.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try { audio.ctx = new AC(); } catch (e) { return null; }
      }
      if (audio.ctx.state === 'suspended') audio.ctx.resume();
      return audio.ctx;
    },
    tone: function (freq, dur, type, gain, delay, slideTo) {
      var ctx = audio.ensure(); if (!ctx) return;
      var t = ctx.currentTime + (delay || 0);
      var osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain || 0.03, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t); osc.stop(t + dur + 0.02);
    },
    play: function (name) {
      if (!audio.enabled) return;
      if (name === 'tick') audio.tone(1800, 0.02, 'square', 0.015);
      else if (name === 'click') audio.tone(640, 0.045, 'triangle', 0.03, 0, 420);
      else if (name === 'ping') { audio.tone(880, 0.08, 'sine', 0.035); audio.tone(1320, 0.12, 'sine', 0.03, 0.07); }
      else if (name === 'arm') { audio.tone(520, 0.03, 'square', 0.02); audio.tone(520, 0.03, 'square', 0.02, 0.06); }
      else if (name === 'error') audio.tone(190, 0.16, 'sawtooth', 0.03, 0, 120);
    },
    toggle: function () {
      audio.enabled = !audio.enabled;
      store.set(KEY_AUDIO, audio.enabled ? '1' : '0');
      audio.sync();
      if (audio.enabled) { audio.ensure(); audio.play('ping'); }
    },
    sync: function () {
      qsa('[data-audio-toggle]').forEach(function (b) {
        b.textContent = 'AUDIO: ' + (audio.enabled ? 'ON' : 'OFF');
        b.setAttribute('aria-pressed', audio.enabled ? 'true' : 'false');
      });
    }
  };

  /* ------------------------------------------------------------------- toast */
  var toastStack = null;
  function ensureStack() {
    if (toastStack && toastStack.isConnected) return toastStack;
    toastStack = h('div', { class: 'toast-stack', role: 'region', 'aria-label': 'Notifications' });
    document.body.appendChild(toastStack);
    return toastStack;
  }
  /* Swipe a toast sideways to dismiss. Movement under 10px is ignored so taps still work. */
  function bindToastSwipe(el, close) {
    var drag = null;
    el.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' || e.target.closest('.toast-x')) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, active: false };
    });
    el.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.active) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
        drag.active = true;
        el.classList.add('is-dragging', 'is-paused');
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      drag.dx = dx;
      el.style.transform = 'translateX(' + dx + 'px)';
      el.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 240));
    });
    function end(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var far = Math.abs(drag.dx) > 80, active = drag.active;
      drag = null;
      if (!active) return;
      el.classList.remove('is-dragging');
      if (far) { close(); return; }
      el.style.transform = ''; el.style.opacity = ''; el.classList.remove('is-paused');
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  var toast = {
    show: function (message, o) {
      o = o || {};
      var type = o.type || 'info';
      var total = o.ms || 3500;
      var stack = ensureStack();
      var el = h('div', { class: 'toast', 'data-type': type, role: type === 'err' ? 'alert' : 'status' },
        h('span', { class: 'toast-dot', 'aria-hidden': 'true' }),
        h('div', { class: 'toast-text' },
          o.title ? h('strong', { class: 'toast-title', text: o.title }) : null,
          h('span', { text: message })),
        h('button', { class: 'toast-x', type: 'button', 'aria-label': 'Dismiss notification', text: '\u00d7' }),
        h('i', { class: 'toast-bar', 'aria-hidden': 'true' }));
      el.style.setProperty('--toast-ms', total + 'ms');
      while (stack.children.length >= 3) stack.firstChild.remove();
      stack.appendChild(el);

      var remaining = total, started = performance.now(), timer = 0, gone = false;
      function close() {
        if (gone) return; gone = true; clearTimeout(timer);
        el.classList.add('is-leaving');
        setTimeout(function () { el.remove(); }, 220);
      }
      function arm() { started = performance.now(); timer = setTimeout(close, remaining); }
      el.addEventListener('mouseenter', function () {
        clearTimeout(timer); remaining -= performance.now() - started; el.classList.add('is-paused');
      });
      el.addEventListener('mouseleave', function () { el.classList.remove('is-paused'); arm(); });
      el.querySelector('.toast-x').addEventListener('click', close);
      bindToastSwipe(el, close);
      arm();
      audio.play(type === 'err' ? 'error' : type === 'ok' ? 'ping' : 'tick');
      return { close: close };
    }
  };

  /* ---------------------------------------------------------------- skeleton */
  var skeleton = {
    fill: function (container, heights, className) {
      container.textContent = '';
      heights.forEach(function (ht) {
        var s = h('div', { class: 'skel ' + (className || ''), 'aria-hidden': 'true' });
        s.style.height = ht + 'px';
        container.appendChild(s);
      });
      container.setAttribute('aria-busy', 'true');
    },
    clear: function (container) { container.textContent = ''; container.removeAttribute('aria-busy'); }
  };

  /* ------------------------------------------------------------------ dialog */
  var downTarget = null;
  var dialog = {
    get: function (idOrEl) { return typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl; },
    open: function (idOrEl) {
      var d = dialog.get(idOrEl);
      if (d && typeof d.showModal === 'function' && !d.open) d.showModal();
      return d;
    },
    close: function (idOrEl) {
      var d = dialog.get(idOrEl);
      if (d && d.open) d.close();
    }
  };

  /* ----------------------------------------------------------- command palette */
  var pal = { items: [], el: null, input: null, list: null, active: 0, filtered: [] };

  function paletteRegister(list) {
    (list || []).forEach(function (it) {
      if (!it || !it.id || typeof it.run !== 'function') return;
      var i = -1;
      for (var k = 0; k < pal.items.length; k++) if (pal.items[k].id === it.id) i = k;
      if (i > -1) pal.items[i] = it; else pal.items.push(it);
    });
  }
  function paletteBuild() {
    if (pal.el) return;
    pal.input = h('input', {
      class: 'pal-input', type: 'text', placeholder: 'Type a command', autocomplete: 'off',
      spellcheck: 'false', role: 'combobox', 'aria-expanded': 'true',
      'aria-controls': 'rs-pal-list', 'aria-label': 'Command search'
    });
    pal.list = h('ul', { class: 'pal-list', id: 'rs-pal-list', role: 'listbox', 'aria-label': 'Commands' });
    pal.el = h('dialog', { class: 'dlg dlg-palette', id: 'rs-palette', 'aria-label': 'Command palette' },
      h('div', null,
        h('div', { class: 'pal-head' }, icon('search'), pal.input, h('span', { class: 'kbd', text: 'Esc' })),
        pal.list,
        h('div', { class: 'pal-foot', text: 'ENTER RUN | UP DOWN MOVE | ESC CLOSE' })));
    document.body.appendChild(pal.el);
    pal.input.addEventListener('input', function () { pal.active = 0; paletteRender(); });
    pal.input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); paletteMove(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); paletteMove(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); paletteRun(pal.filtered[pal.active]); }
    });
  }
  function paletteRender() {
    var q = pal.input.value.trim().toLowerCase();
    pal.filtered = pal.items.filter(function (it) {
      if (!q) return true;
      return (it.label + ' ' + (it.hint || '') + ' ' + (it.keywords || '')).toLowerCase().indexOf(q) > -1;
    }).sort(function (a, b) {
      if (!q) return 0;
      return (a.label.toLowerCase().indexOf(q) === 0 ? 0 : 1) - (b.label.toLowerCase().indexOf(q) === 0 ? 0 : 1);
    });
    pal.list.textContent = '';
    if (!pal.filtered.length) {
      pal.list.appendChild(h('li', { class: 'pal-empty', text: 'No matching command' }));
      pal.input.removeAttribute('aria-activedescendant');
      return;
    }
    pal.filtered.forEach(function (it, i) {
      var li = h('li', { role: 'option', id: 'rs-opt-' + i, 'aria-selected': i === pal.active ? 'true' : 'false' },
        h('span', { text: it.label }),
        it.hint ? h('span', { class: 'pal-hint', text: it.hint }) : null);
      li.addEventListener('mousemove', function () { if (pal.active !== i) { pal.active = i; paletteMark(); } });
      li.addEventListener('click', function () { paletteRun(it); });
      pal.list.appendChild(li);
    });
    paletteMark();
  }
  function paletteMark() {
    Array.prototype.forEach.call(pal.list.children, function (li, i) {
      li.setAttribute('aria-selected', i === pal.active ? 'true' : 'false');
      if (i === pal.active) {
        pal.input.setAttribute('aria-activedescendant', li.id);
        if (li.scrollIntoView) li.scrollIntoView({ block: 'nearest' });
      }
    });
  }
  function paletteMove(d) {
    if (!pal.filtered.length) return;
    pal.active = (pal.active + d + pal.filtered.length) % pal.filtered.length;
    paletteMark(); audio.play('tick');
  }
  function paletteRun(it) {
    if (!it) return;
    dialog.close(pal.el);
    audio.play('click');
    setTimeout(function () { it.run(); }, 0);
  }
  function paletteOpen() {
    paletteBuild();
    pal.input.value = ''; pal.active = 0; paletteRender();
    dialog.open(pal.el);
    pal.input.focus();
  }
  var palette = {
    register: paletteRegister,
    open: paletteOpen,
    close: function () { if (pal.el) dialog.close(pal.el); },
    toggle: function () { if (pal.el && pal.el.open) palette.close(); else paletteOpen(); }
  };

  /* ---------------------------------------------------------- kinetic buttons */
  function ensureLabel(btn, altText) {
    var lab = btn.querySelector(':scope > .btn-label');
    if (lab) {
      if (altText && !lab.querySelector('.l2')) {
        var l1 = lab.querySelector('.l1');
        if (!l1) { var tx = lab.textContent; lab.textContent = ''; l1 = h('span', { class: 'l1', text: tx }); lab.appendChild(l1); }
        lab.appendChild(h('span', { class: 'l2', 'aria-hidden': 'true', text: altText }));
      }
      return lab;
    }
    var text = btn.textContent.trim();
    btn.textContent = '';
    lab = h('span', { class: 'btn-label' });
    if (altText) {
      lab.appendChild(h('span', { class: 'l1', text: text }));
      lab.appendChild(h('span', { class: 'l2', 'aria-hidden': 'true', text: altText }));
    } else {
      lab.textContent = text;
    }
    btn.appendChild(lab);
    return lab;
  }

  function decorateButtons(root) {
    qsa('.btn-send:not([data-rs])', root).forEach(function (btn) {
      btn.setAttribute('data-rs', '1');
      ensureLabel(btn);
      var a = icon('plane'); a.classList.add('plane-a');
      var b = icon('plane'); b.classList.add('plane-b');
      var box = h('span', { class: 'ico plane-box', 'aria-hidden': 'true' }, a, b, icon('check'));
      btn.insertBefore(box, btn.firstChild);
    });
    qsa('.btn-copy:not([data-rs])', root).forEach(function (btn) {
      btn.setAttribute('data-rs', '1');
      ensureLabel(btn, btn.getAttribute('data-copied-label') || 'Copied');
      var box = h('span', { class: 'ico', 'aria-hidden': 'true' }, icon('copy'), icon('check'));
      btn.insertBefore(box, btn.firstChild);
    });
    qsa('.btn-export:not([data-rs])', root).forEach(function (btn) {
      btn.setAttribute('data-rs', '1');
      ensureLabel(btn);
      btn.insertBefore(h('span', { class: 'ico', 'aria-hidden': 'true' }, icon('download')), btn.firstChild);
      btn.appendChild(h('i', { class: 'sweep', 'aria-hidden': 'true' }));
    });
    qsa('.btn-refresh:not([data-rs])', root).forEach(function (btn) {
      btn.setAttribute('data-rs', '1');
      ensureLabel(btn);
      btn.insertBefore(h('span', { class: 'ico', 'aria-hidden': 'true' }, icon('refresh')), btn.firstChild);
    });
    qsa('.btn-destructive:not([data-rs]), [data-confirm]:not([data-rs])', root).forEach(function (btn) {
      btn.setAttribute('data-rs', '1');
      if (!btn.getAttribute('data-confirm')) btn.setAttribute('data-confirm', 'Confirm?');
      ensureLabel(btn, btn.getAttribute('data-confirm'));
      btn.classList.add('btn-destructive');
      btn.appendChild(h('i', { class: 'confirm-bar', 'aria-hidden': 'true' }));
    });
    qsa('.btn-lock:not([data-rs]), .lock-row:not([data-rs])', root).forEach(function (n) { n.setAttribute('data-rs', '1'); });
  }

  var kinetic = {
    launch: function (btn) {
      clearTimeout(btn._rsT);
      btn.classList.remove('is-sent');
      btn.classList.add('is-launching');
      try { if (navigator.vibrate && !reduceMotion.matches) navigator.vibrate(10); } catch (e) { /* optional haptic */ }
    },
    sent: function (btn, hold) {
      clearTimeout(btn._rsT);
      btn.classList.remove('is-launching');
      btn.classList.add('is-sent');
      btn._rsT = setTimeout(function () { kinetic.reset(btn); }, hold || 1600);
    },
    reset: function (btn) {
      clearTimeout(btn._rsT);
      btn.classList.remove('is-launching', 'is-sent');
    },
    busy: function (btn, on) {
      btn.classList.toggle('is-spinning', Boolean(on));
      if (on) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy');
    },
    padlock: function () { return icon('padlock'); }
  };

  function copySource(btn) {
    if (typeof btn._rsCopy === 'function') return btn._rsCopy();
    if (btn.hasAttribute('data-copy')) return btn.getAttribute('data-copy');
    var sel = btn.getAttribute('data-copy-target');
    if (sel) {
      var t = qs(sel);
      if (t) return 'value' in t && t.value != null && t.tagName !== 'BUTTON' ? t.value : t.textContent;
    }
    return null;
  }
  function onCopyClick(btn) {
    var text = copySource(btn);
    if (text == null || text === '') return;
    btn.style.minWidth = btn.getBoundingClientRect().width + 'px';
    Promise.resolve(copyText(text)).then(function (ok) {
      if (!ok) { toast.show('Copy failed. Select the text and copy it by hand.', { type: 'err' }); return; }
      btn.classList.remove('is-copied');
      void btn.offsetWidth;
      btn.classList.add('is-copied');
      audio.play('ping');
      clearTimeout(btn._rsT);
      btn._rsT = setTimeout(function () { btn.classList.remove('is-copied'); btn.style.minWidth = ''; }, 1200);
    });
  }

  function onRsCopyClick(btn) {
    var text = null;
    if (typeof btn._rsCopy === 'function') text = btn._rsCopy();
    else if (btn.hasAttribute('data-copy')) text = btn.getAttribute('data-copy');
    if (text == null || text === '') return;
    Promise.resolve(copyText(text)).then(function (ok) {
      if (!ok) { toast.show('Copy failed. Select the text and copy it by hand.', { type: 'err' }); return; }
      btn.classList.remove('is-copied');
      void btn.offsetWidth;
      btn.classList.add('is-copied');
      audio.play('ping');
      clearTimeout(btn._rsT);
      btn._rsT = setTimeout(function () { btn.classList.remove('is-copied'); }, 1800);
    });
  }

  function scramble(el, to, opts) {
    if (!el) return function () {};
    opts = opts || {};
    var target = Math.round(Number(to) || 0);
    var from = Number(el.getAttribute('data-val'));
    if (!isFinite(from)) from = 0;
    el.setAttribute('data-val', String(target));
    el.style.minWidth = String(Math.max(2, String(target).length)) + 'ch';
    el.style.display = 'inline-block';
    el.style.textAlign = 'right';
    if (reduceMotion.matches) { el.textContent = String(target); return function () {}; }
    var dur = opts.ms || 620, start = performance.now(), stop = false;
    function frame(now) {
      if (stop) return;
      var p = Math.min(1, (now - start) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      if (p >= 1) { el.textContent = String(target); return; }
      var val = Math.round(from + (target - from) * eased);
      var jitter = opts.scramble === false ? 0 : (p < 0.85 ? Math.floor(Math.random() * 10) : 0);
      el.textContent = String(p < 0.15 ? Math.floor(Math.random() * 100) : val).padStart(String(target).length, '0').slice(0, String(target).length - 1) + String(jitter);
      if (requestAnimationFrame) requestAnimationFrame(frame);
    }
    if (requestAnimationFrame) requestAnimationFrame(frame);
    return function () { stop = true; };
  }

  function disarm(btn) {
    clearTimeout(btn._rsArm);
    btn._armed = false;
    btn.classList.remove('is-armed');
    if (btn._rsLabel != null) { if (btn._rsLabel) btn.setAttribute('aria-label', btn._rsLabel); else btn.removeAttribute('aria-label'); }
  }
  function arm(btn) {
    btn._armed = true;
    btn._rsLabel = btn.getAttribute('aria-label') || '';
    btn.setAttribute('aria-label', (btn.getAttribute('data-confirm') || 'Confirm?') + ' Press again to confirm.');
    btn.classList.remove('is-armed');
    void btn.offsetWidth;
    btn.classList.add('is-armed');
    audio.play('arm');
    clearTimeout(btn._rsArm);
    btn._rsArm = setTimeout(function () { disarm(btn); }, 3000);
  }

  /* ------------------------------------------------------------------- tabs */
  function placePill(tabs, animate) {
    var pill = tabs.querySelector('.tab-pill');
    var sel = tabs.querySelector('.tab[aria-selected="true"]');
    if (!pill || !sel || !sel.offsetWidth) return;
    if (!animate) pill.style.transition = 'none';
    pill.style.transform = 'translateX(' + sel.offsetLeft + 'px) scaleX(' + sel.offsetWidth + ')';
    if (!animate) { void pill.offsetWidth; pill.style.transition = ''; }
  }
  function selectTab(tabs, tab, fromUser) {
    var all = qsa('.tab', tabs);
    all.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.setAttribute('tabindex', on ? '0' : '-1');
      var pid = t.getAttribute('aria-controls');
      if (pid) { var p = document.getElementById(pid); if (p) p.hidden = !on; }
    });
    placePill(tabs, fromUser !== false);
    if (fromUser !== false) audio.play('tick');
    tabs.dispatchEvent(new CustomEvent('rs:tab', {
      bubbles: true, detail: { value: tab.getAttribute('data-value') || tab.id, tab: tab }
    }));
  }
  var tabs = {
    select: function (container, value) {
      var t = qs('.tab[data-value="' + value + '"]', container);
      if (t) selectTab(container, t, false);
    }
  };
  var tabObserver = window.ResizeObserver ? new ResizeObserver(function (entries) {
    entries.forEach(function (en) { placePill(en.target, false); });
  }) : null;

  function decorateTabs(root) {
    qsa('[data-tabs]:not([data-rs])', root).forEach(function (el) {
      el.setAttribute('data-rs', '1');
      el.setAttribute('role', 'tablist');
      if (!el.querySelector('.tab-pill')) el.insertBefore(h('span', { class: 'tab-pill', 'aria-hidden': 'true' }), el.firstChild);
      var all = qsa('.tab', el);
      var sel = el.querySelector('.tab[aria-selected="true"]') || all[0];
      all.forEach(function (t) { t.setAttribute('role', 'tab'); t.setAttribute('type', 'button'); });
      if (sel) selectTab(el, sel, false);
      el.addEventListener('click', function (e) {
        var t = e.target.closest('.tab');
        if (t && el.contains(t) && t !== el.querySelector('.tab[aria-selected="true"]')) selectTab(el, t, true);
      });
      el.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        var list = qsa('.tab', el);
        var i = list.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        var next = list[(i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
        next.focus(); selectTab(el, next, true);
      });
      if (tabObserver) tabObserver.observe(el);
    });
  }

  /* ------------------------------------------------------------------ panels */
  function decoratePanels(root) {
    qsa('.panel:not([data-xh])', root).forEach(function (p) {
      p.setAttribute('data-xh', '1');
      ['tl', 'tr', 'bl', 'br'].forEach(function (pos) {
        var x = h('i', { class: 'xh xh-' + pos, 'aria-hidden': 'true' });
        x.appendChild(icon('crosshair'));
        p.appendChild(x);
      });
    });
  }

  function decorateAll(root) {
    decoratePanels(root);
    decorateButtons(root);
    decorateTabs(root);
  }

  /* ----------------------------------------------------------- error cards */
  var ERROR_COPY = {
    SESSION_MISSING: { tone: 'red', title: 'No active session', body: 'This request needs a signed in workspace session and none was found.', hint: 'Sign in with your one time code or open your magic link.', action: { label: 'Sign in', href: '/login' } },
    SESSION_EXPIRED: { tone: 'red', title: 'Code or link expired', body: 'One time codes and magic links stop working 15 minutes after they are issued.', hint: 'Ask your account manager for a fresh code or link.', action: { label: 'Sign in', href: '/login' } },
    INVALID_CODE: { tone: 'red', title: 'Code not accepted', body: 'That code or magic link was already used or was never valid.', hint: 'Each code works once. Request a new one and type it exactly as sent.' },
    TOKEN_ROTATED: { tone: 'red', title: 'Session was rotated', body: 'Your session cookie is older than the latest credential change, so it no longer works.', hint: 'Sign in again with a new code.', action: { label: 'Sign in', href: '/login' } },
    RATE_LIMITED: { tone: 'amber', title: 'Rate limit reached', body: 'Too many requests came from this connection in a short window.', hint: 'The retry button unlocks when the timer reaches zero.' },
    TIER_LOCKED: { tone: 'amber', title: 'Locked on this plan', body: 'This action needs a higher plan, a free device slot, or is not offered right now.', hint: 'Compare plans or request an upgrade.', action: { label: 'See plans', href: '/#pricing' } },
    BRANCH_FORBIDDEN: { tone: 'red', title: 'Branch not available', body: 'That branch does not exist or does not belong to this account.', hint: 'Check the branch id, or switch to the account that minted it.' },
    NOT_FOUND: { tone: 'red', title: 'Record not found', body: 'The lead, user, upgrade or proof record you asked for is missing.', hint: 'It may have been removed. Refresh the list and try again.' },
    INVALID_INPUT: { tone: 'red', title: 'Input rejected', body: 'A field was missing or had a value the server could not accept.', hint: 'Check the highlighted fields and try again.' },
    NONCE_REPLAY: { tone: 'amber', title: 'Request replayed', body: 'The same signed request was sent twice inside the replay window.', hint: 'Wait a moment and send a fresh request.' },
    INTERNAL: { tone: 'red', title: 'Edge error', body: 'The server failed while handling this request.', hint: 'Try again in a few seconds. If it keeps happening, tell your account manager.' },
    NETWORK: { tone: 'red', title: 'No connection to the edge', body: 'The request never reached the server. You may be offline or the network is blocking it.', hint: 'Check your connection and retry.' },
    UNREACHABLE: { tone: 'amber', title: 'Site could not be audited', body: 'The edge worker could not fetch this address. It may be blocked by the SSRF guard, offline, or refusing automated requests.', hint: 'Check the address and try a public http or https page.' },
    UNKNOWN: { tone: 'red', title: 'Unexpected response', body: 'The server answered with something this page does not recognise.', hint: 'Retry once. If it repeats, copy the code above when you report it.' }
  };
  var RETRYABLE = { RATE_LIMITED: 1, NETWORK: 1, INTERNAL: 1, UNREACHABLE: 1, UNKNOWN: 1, NONCE_REPLAY: 1 };

  function normalizeError(err) {
    if (err && err.name === 'ApiError') return err;
    var code = err && err.code ? String(err.code) : 'UNKNOWN';
    return ApiError(code, err && err.message ? err.message : '', err && err.status, err && err.retryAfter, null);
  }

  function errorCard(err, opts) {
    opts = opts || {};
    var e = normalizeError(err);
    var key = String(e.code).toUpperCase();
    var known = Object.prototype.hasOwnProperty.call(ERROR_COPY, key);
    var copy = ERROR_COPY[known ? key : 'UNKNOWN'];
    var card = h('div', { class: 'err-card', 'data-tone': copy.tone, role: 'alert', 'data-code': e.code });
    card.appendChild(h('div', { class: 'err-head' },
      h('span', { class: 'err-code', text: 'ERR / ' + String(e.code).slice(0, 60) }),
      h('span', { class: 'err-http', text: e.status ? 'HTTP ' + e.status : 'NO RESPONSE' })));
    card.appendChild(h('h3', { class: 'err-title', text: copy.title }));
    card.appendChild(h('p', { class: 'err-body', text: copy.body }));
    if (e.message && e.message !== copy.body && e.message !== e.code) {
      card.appendChild(h('p', { class: 'err-server', text: 'SERVER: ' + e.message }));
    }
    card.appendChild(h('p', { class: 'err-hint', text: copy.hint }));

    var retryBtn = null;
    if (typeof opts.onRetry === 'function' && RETRYABLE[key]) {
      retryBtn = h('button', { class: 'btn btn-refresh btn-sm', type: 'button', text: 'Retry' });
      retryBtn.addEventListener('click', function () { opts.onRetry(); });
    }

    if (key === 'RATE_LIMITED') {
      var secs = Math.max(1, Math.ceil(e.retryAfter || 60));
      var left = secs;
      var num = h('span', { class: 'num', text: String(left) });
      var track = h('div', { class: 'err-track', 'aria-hidden': 'true' }, h('i'));
      track.firstChild.style.setProperty('--wait-ms', secs * 1000 + 'ms');
      card.appendChild(h('div', { class: 'err-wait' },
        h('span', null, 'RETRY IN ', num, 's'), track));
      if (retryBtn) retryBtn.disabled = true;
      var iv = setInterval(function () {
        if (!card.isConnected) { clearInterval(iv); return; }
        left -= 1;
        num.textContent = String(Math.max(0, left));
        if (left <= 0) {
          clearInterval(iv);
          if (retryBtn) retryBtn.disabled = false;
          card.setAttribute('data-ready', 'true');
        }
      }, 1000);
    }

    var actions = h('div', { class: 'err-actions' });
    if (retryBtn) actions.appendChild(retryBtn);
    if (copy.action) actions.appendChild(h('a', { class: 'btn btn-ghost btn-sm', href: copy.action.href, text: copy.action.label }));
    if (actions.children.length) card.appendChild(actions);
    return card;
  }

  function showError(container, err, opts) {
    var card = errorCard(err, opts);
    container.textContent = '';
    container.appendChild(card);
    container.hidden = false;
    audio.play('error');
    return card;
  }

  /* ----------------------------------------------------------- global events */
  function isEditable(t) {
    if (!t || !t.tagName) return false;
    var tag = t.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
  }

  function onClickCapture(e) {
    var t = e.target;
    if (!(t instanceof Element)) return;
    var b = t.closest('[data-confirm], .btn-destructive');
    if (!b || b.disabled || !b.matches('.btn')) return;
    if (b.getAttribute('data-rs') === 'inline') return;
    if (!b.getAttribute('data-rs')) decorateButtons(b.parentNode || document);
    if (b._armed) { disarm(b); return; }
    e.preventDefault();
    e.stopPropagation();
    arm(b);
  }

  function onClick(e) {
    var t = e.target;
    if (!(t instanceof Element)) return;

    if (t instanceof HTMLDialogElement && t.open && downTarget === t) { t.close(); return; }

    var opener = t.closest('[data-dialog-open]');
    if (opener) { e.preventDefault(); dialog.open(opener.getAttribute('data-dialog-open')); }
    var closer = t.closest('[data-dialog-close]');
    if (closer) { var d = closer.closest('dialog'); if (d) d.close(); }
    if (t.closest('[data-palette-open]')) { e.preventDefault(); palette.open(); }
    var tgl = t.closest('[data-theme-toggle]');
    if (tgl) { e.preventDefault(); theme.toggleBase(tgl); return; }
    if (t.closest('[data-theme-open]')) { e.preventDefault(); theme.open(); return; }
    if (t.closest('[data-audio-toggle]')) { audio.toggle(); return; }

    var send = t.closest('.btn-send');
    if (send && !send.disabled) {
      kinetic.launch(send);
      if (!send.hasAttribute('data-manual')) {
        clearTimeout(send._rsAuto);
        send._rsAuto = setTimeout(function () { kinetic.sent(send); }, 240);
      }
    }
    var rcopy = t.closest('.rs-copy');
    if (rcopy && !rcopy.disabled) { onRsCopyClick(rcopy); return; }
    var copy = t.closest('.btn-copy');
    if (copy && !copy.disabled) { onCopyClick(copy); return; }
    var exp = t.closest('.btn-export');
    if (exp && !exp.disabled) {
      exp.classList.remove('is-exporting');
      void exp.offsetWidth;
      exp.classList.add('is-exporting');
      clearTimeout(exp._rsT);
      exp._rsT = setTimeout(function () { exp.classList.remove('is-exporting'); }, 760);
    }
    if (t.closest('.btn:not(.btn-copy), .chip')) audio.play('tick');
  }

  function onKeydown(e) {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && String(e.key).toLowerCase() === 'k') {
      e.preventDefault(); palette.toggle(); return;
    }
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditable(e.target) &&
        !document.querySelector('dialog[open]')) {
      e.preventDefault(); palette.open(); return;
    }
    if (e.key === 'Escape') {
      qsa('.is-armed[data-confirm]').forEach(disarm);
    }
  }

  function bindGlobal() {
    document.addEventListener('pointerdown', function (e) { downTarget = e.target; }, true);
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeydown);

    var mac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
    qsa('[data-mod-key]').forEach(function (n) { n.textContent = mac ? 'Cmd' : 'Ctrl'; });

    paletteRegister([
      { id: 'rs.audio', label: 'Toggle hardware audio', hint: 'AUDIO', keywords: 'sound mute click', run: function () { audio.toggle(); } },
      { id: 'rs.theme.open', label: 'Open appearance settings', hint: 'THEME', keywords: 'theme accent dark light', run: function () { theme.open(); } },
      { id: 'rs.theme.dark', label: 'Theme: dark base', hint: 'THEME', run: function () { theme.setBase('dark'); } },
      { id: 'rs.theme.light', label: 'Theme: light base', hint: 'THEME', run: function () { theme.setBase('light'); } },
      { id: 'rs.accent.bubblegum', label: 'Accent: bubblegum', hint: 'ACCENT', run: function () { theme.setAccent('bubblegum'); } },
      { id: 'rs.accent.lime', label: 'Accent: lime', hint: 'ACCENT', run: function () { theme.setAccent('lime'); } },
      { id: 'rs.accent.cyan', label: 'Accent: cyan', hint: 'ACCENT', run: function () { theme.setAccent('cyan'); } }
    ]);
    watchDialogs();
    bindSheetSwipe();
    bindTapState();

    if (window.MutationObserver) {
      var pending = [], scheduled = false;
      new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) pending.push(n); });
        });
        if (!scheduled && pending.length) {
          scheduled = true;
          requestAnimationFrame(function () {
            scheduled = false;
            pending.splice(0).forEach(decorateAll);
          });
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { qsa('[data-tabs]').forEach(function (t) { placePill(t, false); }); });
    }
  }

  /* ------------------------------------------------------------- scroll lock */
  /* One counter for every overlay, so stacked dialogs never unlock the page early. */
  var scrollLock = {
    count: 0,
    owners: new Set(),
    lock: function (owner) {
      if (owner) { if (scrollLock.owners.has(owner)) return; scrollLock.owners.add(owner); }
      if (scrollLock.count++ === 0) {
        var root = document.documentElement;
        var gap = window.innerWidth - root.clientWidth;
        root.style.setProperty('--sbw', (gap > 0 ? gap : 0) + 'px');
        root.classList.add('rs-scroll-locked');
      }
    },
    unlock: function (owner) {
      if (owner) { if (!scrollLock.owners.delete(owner)) return; }
      if (scrollLock.count > 0 && --scrollLock.count === 0) {
        document.documentElement.classList.remove('rs-scroll-locked');
        document.documentElement.style.setProperty('--sbw', '0px');
      }
    }
  };

  function watchDialogs() {
    function sync(d) { if (d.hasAttribute('open')) scrollLock.lock(d); else scrollLock.unlock(d); }
    qsa('dialog').forEach(sync);
    if (!window.MutationObserver) return;
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        if (m.type === 'attributes' && m.target.tagName === 'DIALOG') sync(m.target);
        if (m.type === 'childList') {
          Array.prototype.forEach.call(m.removedNodes, function (n) { if (n.tagName === 'DIALOG') scrollLock.unlock(n); });
        }
      });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['open'], subtree: true, childList: true });
  }

  /* Swipe down on a sheet header or grab handle to dismiss. A 10px guard keeps taps and scrolls intact. */
  function bindSheetSwipe() {
    var query = window.matchMedia ? window.matchMedia('(max-width: 760px)') : { matches: false };
    var drag = null;
    document.addEventListener('pointerdown', function (e) {
      if (!query.matches || e.pointerType === 'mouse') return;
      var grip = e.target.closest && e.target.closest('.dlg-grab, .dlg-head');
      if (!grip) return;
      var d = grip.closest('dialog.dlg');
      if (!d || !d.open) return;
      drag = { d: d, id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, dy: 0, active: false };
    });
    document.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dy = e.clientY - drag.y, dx = e.clientX - drag.x;
      if (!drag.active) {
        if (Math.abs(dy) < 10 && Math.abs(dx) < 10) return;
        if (dy < 0 || Math.abs(dx) > Math.abs(dy)) { drag = null; return; }
        drag.active = true;
        drag.d.classList.add('is-dragging');
        try { drag.d.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
      drag.dy = Math.max(0, dy - 10);
      drag.d.style.transform = 'translateY(' + drag.dy + 'px)';
    });
    function end(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag.d, dy = drag.dy, active = drag.active, speed = dy / Math.max(1, e.timeStamp - drag.t);
      drag = null;
      if (!active) return;
      d.classList.remove('is-dragging');
      d.style.transform = '';
      if (dy > 90 || speed > 0.6) d.close();
    }
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  }

  /* ---------------------------------------------------------- offline banner */
  var netBanner = {
    el: null, timer: 0,
    init: function () {
      netBanner.el = h('div', { class: 'net-banner', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(netBanner.el);
      window.addEventListener('offline', function () {
        netBanner.show('OFFLINE: LINK_SEVERED. Saved pages only.', 'off');
        heartbeat.fail();
      });
      window.addEventListener('online', function () {
        netBanner.show('Link restored. Back online.', 'back');
        clearTimeout(netBanner.timer);
        netBanner.timer = setTimeout(netBanner.hide, 2600);
        heartbeat.ping();
      });
      if (navigator.onLine === false) netBanner.show('OFFLINE: LINK_SEVERED. Saved pages only.', 'off');
    },
    show: function (text, kind) {
      clearTimeout(netBanner.timer);
      netBanner.el.textContent = text;
      netBanner.el.setAttribute('data-kind', kind);
      netBanner.el.classList.add('is-on');
    },
    hide: function () { netBanner.el.classList.remove('is-on'); }
  };

  /* -------------------------------------------------------------------- theme */
  var BASES = ['light', 'dark'];
  var ACCENTS = ['bubblegum', 'lime', 'cyan'];
  var META_BG = { light: '#EEF1F6', dark: '#09090B' };
  var SUN_MARKUP = '<svg class="ico-sun" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>';
  var MOON_MARKUP = '<svg class="ico-moon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20.5 14.2A8.6 8.6 0 0 1 9.8 3.5a8.6 8.6 0 1 0 10.7 10.7z"/></svg>';
  function currentTheme() {
    var t = store.get(KEY_THEME);
    if (t === 'dark' || t === 'light') return t;
    var b = store.get(KEY_THEME_BASE);
    return b === 'dark' ? 'dark' : 'light';
  }
  var theme = {
    bases: BASES, accents: ACCENTS, el: null,
    get: function () {
      var a = store.get(KEY_THEME_ACCENT);
      return { base: currentTheme(), accent: ACCENTS.indexOf(a) > -1 ? a : 'bubblegum' };
    },
    apply: function (base, accent, persist) {
      base = BASES.indexOf(base) > -1 ? base : 'light';
      accent = ACCENTS.indexOf(accent) > -1 ? accent : 'bubblegum';
      var root = document.documentElement;
      root.setAttribute('data-theme', base);
      root.setAttribute('data-base', base);
      root.setAttribute('data-accent', accent);
      root.style.colorScheme = base;
      root.style.removeProperty('background-color');
      qsa('meta[name="theme-color"]').forEach(function (m) { m.setAttribute('content', META_BG[base]); });
      if (persist) { store.set(KEY_THEME, base); store.set(KEY_THEME_BASE, base); store.set(KEY_THEME_ACCENT, accent); }
      qsa('input[name="rs-base"]').forEach(function (i) { i.checked = i.value === base; });
      qsa('input[name="rs-accent"]').forEach(function (i) { i.checked = i.value === accent; });
      qsa('[data-theme-toggle]').forEach(function (b) {
        b.setAttribute('aria-label', base === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
        b.setAttribute('aria-pressed', base === 'dark' ? 'true' : 'false');
      });
      window.dispatchEvent(new CustomEvent('rs:theme', { detail: { theme: base, base: base, accent: accent } }));
    },
    setBase: function (base) { theme.apply(base, theme.get().accent, true); audio.play('tick'); },
    setAccent: function (accent) { theme.apply(theme.get().base, accent, true); audio.play('tick'); },
    toggleBase: function (origin) {
      var next = currentTheme() === 'dark' ? 'light' : 'dark';
      var accent = theme.get().accent;
      function commit() { theme.apply(next, accent, true); }
      if (!origin || !document.startViewTransition || reduceMotion.matches) { commit(); return; }
      var r = origin.getBoundingClientRect();
      var x = r.left + r.width / 2, y = r.top + r.height / 2;
      var endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
      try {
        var vt = document.startViewTransition(function () { commit(); });
        vt.ready.then(function () {
          document.documentElement.animate(
            { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + endRadius + 'px at ' + x + 'px ' + y + 'px)'] },
            { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' }
          );
        }).catch(function () {});
        if (vt.finished && vt.finished.catch) vt.finished.catch(function () {});
      } catch (e) { commit(); }
      audio.play('tick');
    },
    init: function () {
      var cur = theme.get();
      theme.apply(cur.base, cur.accent, false);
      qsa('[data-theme-toggle]').forEach(function (b) {
        if (b.getAttribute('data-rs-toggle')) return;
        b.setAttribute('data-rs-toggle', '1');
        b.innerHTML = SUN_MARKUP + MOON_MARKUP;
      });
      window.addEventListener('storage', function (e) {
        if (e.key === KEY_THEME || e.key === KEY_THEME_BASE || e.key === KEY_THEME_ACCENT) { var t = theme.get(); theme.apply(t.base, t.accent, false); }
      });
    },
    build: function () {
      if (theme.el) return theme.el;
      var cur = theme.get();
      var baseGroup = h('fieldset', { class: 'opt-group' }, h('legend', { text: 'Theme' }));
      BASES.forEach(function (b) {
        var input = h('input', { type: 'radio', name: 'rs-base', value: b });
        input.checked = cur.base === b;
        input.addEventListener('change', function () { theme.setBase(b); });
        baseGroup.appendChild(h('label', { class: 'opt' }, input, b === 'dark' ? 'Obsidian Dark' : 'Architectural White'));
      });
      var accentGroup = h('fieldset', { class: 'opt-group' }, h('legend', { text: 'Accent' }));
      var swatches = h('div', { class: 'swatches' });
      ACCENTS.forEach(function (a) {
        var input = h('input', { type: 'radio', name: 'rs-accent', value: a, 'aria-label': a + ' accent' });
        input.checked = cur.accent === a;
        input.addEventListener('change', function () { theme.setAccent(a); });
        swatches.appendChild(h('label', { class: 'swatch', 'data-v': a }, input, h('span', { class: 'sw', 'aria-hidden': 'true' }), h('span', { text: a })));
      });
      accentGroup.appendChild(swatches);
      theme.el = h('dialog', { class: 'dlg theme-dlg', id: 'rs-theme', 'aria-labelledby': 'rs-theme-title' },
        h('div', { class: 'dlg-body' },
          h('div', { class: 'dlg-grab', 'aria-hidden': 'true' }),
          h('div', { class: 'dlg-head' },
            h('h2', { id: 'rs-theme-title', text: 'Appearance' }),
            h('button', { class: 'dlg-x', type: 'button', 'data-dialog-close': '', 'aria-label': 'Close appearance', text: '\u00d7' })),
          baseGroup, accentGroup,
          h('p', { class: 'muted small', style: null, text: 'Theme and accent are saved on this browser.' })));
      document.body.appendChild(theme.el);
      return theme.el;
    },
    open: function () { dialog.open(theme.build()); }
  };

  /* --------------------------------------------------------------- split OTP */
  function otp(container, opts) {
    opts = opts || {};
    var length = opts.length || 6, boxes = [], api;
    container.textContent = '';
    container.classList.add('otp-row');
    container.setAttribute('role', 'group');
    container.setAttribute('aria-label', opts.label || 'One time code');
    container.setAttribute('data-invalid', 'false');
    for (var i = 0; i < length; i++) {
      var box = h('input', {
        class: 'otp-box', type: 'text', inputmode: 'numeric', pattern: '[0-9]*',
        maxlength: i === 0 ? String(length) : '1', autocomplete: i === 0 ? 'one-time-code' : 'off',
        autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Digit ' + (i + 1) + ' of ' + length
      });
      boxes.push(box);
      container.appendChild(box);
    }
    function value() { return boxes.map(function (b) { return b.value; }).join(''); }
    function mark() { boxes.forEach(function (b) { b.setAttribute('data-filled', b.value ? 'true' : 'false'); }); }
    function notify() {
      var v = value();
      api.invalid(false);
      if (opts.onChange) opts.onChange(v);
      if (v.length === length && opts.onComplete) opts.onComplete(v);
    }
    function fill(text, from) {
      var digits = String(text).replace(/\D/g, '').slice(0, length - from);
      for (var k = 0; k < digits.length; k++) boxes[from + k].value = digits.charAt(k);
      mark();
      boxes[Math.min(from + digits.length, length - 1)].focus();
      notify();
    }
    boxes.forEach(function (b, idx) {
      b.addEventListener('input', function () {
        var digits = b.value.replace(/\D/g, '');
        if (digits.length > 1) { b.value = ''; fill(digits, idx); return; }
        b.value = digits; mark();
        if (digits && idx < length - 1) boxes[idx + 1].focus();
        notify();
      });
      b.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !b.value && idx > 0) {
          e.preventDefault(); boxes[idx - 1].value = ''; boxes[idx - 1].focus(); mark(); notify();
        } else if (e.key === 'ArrowLeft' && idx > 0) { e.preventDefault(); boxes[idx - 1].focus(); }
        else if (e.key === 'ArrowRight' && idx < length - 1) { e.preventDefault(); boxes[idx + 1].focus(); }
      });
      b.addEventListener('paste', function (e) {
        var text = (e.clipboardData || window.clipboardData).getData('text') || '';
        var digits = text.replace(/\D/g, '');
        if (!digits) return;
        e.preventDefault();
        fill(digits, digits.length >= length ? 0 : idx);
      });
      b.addEventListener('focus', function () { b.select(); });
    });
    api = {
      value: value,
      complete: function () { return value().length === length; },
      clear: function () { boxes.forEach(function (b) { b.value = ''; }); mark(); boxes[0].focus(); },
      focus: function () { boxes[0].focus(); },
      disable: function (on) { boxes.forEach(function (b) { b.disabled = Boolean(on); }); container.setAttribute('data-disabled', on ? 'true' : 'false'); },
      invalid: function (on) { container.setAttribute('data-invalid', on ? 'true' : 'false'); }
    };
    return api;
  }

  /* --------------------------------------------------------- pull to refresh */
  function pullToRefresh(opts) {
    opts = opts || {};
    var threshold = opts.threshold || 72, start = null, pull = 0, busy = false;
    var label = h('span', { class: 'ptr-label', text: 'Pull to refresh' });
    var ind = h('div', { class: 'ptr', 'aria-hidden': 'true' }, h('span', { class: 'ptr-ico' }), label);
    document.body.appendChild(ind);
    document.documentElement.style.overscrollBehaviorY = 'contain';
    function setPull(px) {
      ind.classList.remove('is-settle');
      ind.style.opacity = String(Math.min(1, px / threshold));
      ind.style.transform = 'translate(-50%, ' + (Math.min(px, 110) - 80) + 'px)';
      ind.classList.toggle('is-ready', px >= threshold);
      label.textContent = px >= threshold ? 'Release to refresh' : 'Pull to refresh';
    }
    function reset() {
      ind.classList.add('is-settle');
      ind.classList.remove('is-ready', 'is-busy');
      ind.style.opacity = '0'; ind.style.transform = '';
    }
    function onStart(e) {
      if (busy || window.scrollY > 0 || document.querySelector('dialog[open]') || !e.touches[0]) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, active: false };
    }
    function onMove(e) {
      if (!start) return;
      var t = e.touches[0], dy = t.clientY - start.y, dx = t.clientX - start.x;
      if (!start.active) {
        if (Math.abs(dy) < 10 && Math.abs(dx) < 10) return;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) { start = null; return; }
        start.active = true;
      }
      if (window.scrollY > 0) { start = null; reset(); return; }
      if (e.cancelable) e.preventDefault();
      pull = (dy - 10) * 0.55;
      setPull(pull);
    }
    function onEnd() {
      if (!start) return;
      var go = start.active && pull >= threshold;
      start = null;
      if (!go) { pull = 0; reset(); return; }
      busy = true;
      ind.classList.add('is-busy', 'is-settle');
      label.textContent = 'Refreshing';
      ind.style.opacity = '1'; ind.style.transform = 'translate(-50%, 0px)';
      Promise.resolve().then(opts.onRefresh).catch(function () { /* the caller reports its own errors */ }).then(function () {
        busy = false; pull = 0; reset();
      });
    }
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onEnd);
    return {
      destroy: function () {
        document.removeEventListener('touchstart', onStart);
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onEnd);
        document.removeEventListener('touchcancel', onEnd);
        ind.remove();
      }
    };
  }

  /* --------------------------------------------------------------- auto sync */
  /* Runs fn every 45s, but only while the tab is visible and the browser is online. */
  function autoSync(fn, o) {
    o = o || {};
    var every = o.every || 45000, timer = 0, last = 0, running = false, active = false;
    function ready() { return !document.hidden && navigator.onLine !== false; }
    function run(force) {
      if (running || (!force && !ready())) return Promise.resolve();
      running = true; last = Date.now();
      return Promise.resolve().then(fn).catch(function () { /* the caller reports its own errors */ }).then(function () { running = false; });
    }
    function tick() { if (ready() && Date.now() - last >= every - 500) run(false); }
    function wake() { if (ready() && Date.now() - last >= every) run(false); }
    return {
      start: function (immediate) {
        if (active) return; active = true;
        timer = setInterval(tick, 5000);
        document.addEventListener('visibilitychange', wake);
        window.addEventListener('online', wake);
        if (immediate) run(true);
      },
      stop: function () {
        active = false; clearInterval(timer);
        document.removeEventListener('visibilitychange', wake);
        window.removeEventListener('online', wake);
      },
      now: function () { return run(true); }
    };
  }

  /* ---------------------------------------------------------- service worker */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    var host = location.hostname;
    if (location.protocol !== 'https:' && host !== 'localhost' && host !== '127.0.0.1') return;
    function go() { navigator.serviceWorker.register('/sw.js').catch(function () { /* optional */ }); }
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
  }

  /* ----------------------------------------------- public config and payments */
  var configPromise = null;
  /* GET /api/config. Resolves to an empty object when the route is absent or unreachable. */
  function loadConfig(force) {
    if (!configPromise || force) {
      configPromise = apiFetch('/api/config').then(function (r) { return r.data || {}; }).catch(function () { return {}; });
    }
    return configPromise;
  }
  var PAY_RULES = [
    { label: 'bKash', rx: /bkash[^0-9+]{0,24}(\+?\d[\d\s-]{8,16}\d)/i, strip: true },
    { label: 'Nagad', rx: /nagad[^0-9+]{0,24}(\+?\d[\d\s-]{8,16}\d)/i, strip: true },
    { label: 'USDT', rx: /(T[1-9A-HJ-NP-Za-km-z]{33}|0x[a-fA-F0-9]{40})/, strip: false }
  ];
  /* Shows PAYMENT_INSTRUCTIONS as text, plus one tap copy rows for numbers and addresses found in it. */
  function paymentBlock(container, text) {
    container.textContent = '';
    var raw = String(text || '').trim();
    if (!raw) { container.hidden = true; return false; }
    var box = h('div', { class: 'pay-block' }, h('p', { class: 'pay-text', text: raw }));
    PAY_RULES.forEach(function (rule) {
      var m = raw.match(rule.rx);
      if (!m) return;
      var shown = m[1].replace(/\s+/g, ' ').trim();
      var copyValue = rule.strip ? shown.replace(/[\s-]/g, '') : shown;
      var btn = h('button', { class: 'btn btn-copy btn-sm', type: 'button', text: 'Copy' });
      btn._rsCopy = function () { return copyValue; };
      box.appendChild(h('div', { class: 'pay-row' }, h('span', { text: rule.label }), h('code', { text: shown }), btn));
    });
    container.appendChild(box);
    container.hidden = false;
    decorateAll(container);
    return true;
  }

  /* ----------------------------------------------------------- confirm dialog */
  /* Replaces window.confirm. Resolves true after two presses inside the 3 second window. */
  function confirmDialog(o) {
    o = o || {};
    return new Promise(function (resolve) {
      var done = false;
      var attrs = { class: 'btn btn-sm', type: 'button', text: o.confirmLabel || 'Confirm' };
      if (o.danger !== false) attrs['data-confirm'] = o.armedLabel || 'Press again';
      var yes = h('button', attrs);
      var no = h('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: o.cancelLabel || 'Cancel' });
      var d = h('dialog', { class: 'dlg', 'aria-labelledby': 'rs-confirm-title' },
        h('div', { class: 'dlg-body' },
          h('div', { class: 'dlg-grab', 'aria-hidden': 'true' }),
          h('div', { class: 'dlg-head' }, h('h2', { id: 'rs-confirm-title', text: o.title || 'Please confirm' })),
          o.body ? h('p', { class: 'muted', style: null, text: o.body }) : null,
          h('div', { class: 'row-actions' }, yes, no)));
      document.body.appendChild(d);
      decorateAll(d);
      function finish(v) {
        if (done) return; done = true; resolve(v);
        if (d.open) d.close();
        setTimeout(function () { d.remove(); }, 320);
      }
      yes.addEventListener('click', function () { finish(true); });
      no.addEventListener('click', function () { finish(false); });
      d.addEventListener('close', function () { finish(false); });
      dialog.open(d);
    });
  }

  /* ---------------------------------------------------------------- tap state */
  /* Touch screens keep :hover stuck, so taps get an explicit class the kinetic CSS also listens to. */
  function bindTapState() {
    var SEL = '.btn-send, .btn-export, .btn-refresh, .btn-copy, .btn-lock, .lock-row, .btn-destructive, [data-confirm]';
    document.addEventListener('pointerdown', function (e) {
      var t = e.target.closest && e.target.closest(SEL);
      if (!t) return;
      t.classList.add('is-tap');
      clearTimeout(t._rsTap);
      t._rsTap = setTimeout(function () { t.classList.remove('is-tap'); }, 340);
    }, { passive: true });
    document.addEventListener('pointercancel', function (e) {
      var t = e.target.closest && e.target.closest(SEL);
      if (t) t.classList.remove('is-tap');
    }, { passive: true });
  }

  /* -------------------------------------------------------------- time helpers */
  function ago(ts) {
    var t = typeof ts === 'number' ? ts : Date.parse(ts);
    if (!isFinite(t)) return '';
    var s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    var m = s / 60; if (m < 60) return Math.floor(m) + 'm ago';
    var hr = m / 60; if (hr < 24) return Math.floor(hr) + 'h ago';
    return Math.floor(hr / 24) + 'd ago';
  }
  /* Keeps "Updated 12s ago" fresh once a second. getTime returns a ms timestamp or 0. */
  function liveAgo(el, getTime, prefix) {
    function draw() {
      var t = getTime();
      if (!t) { el.textContent = (prefix || 'Updated ') + 'not yet'; return; }
      var s = Math.max(0, Math.round((Date.now() - t) / 1000));
      el.textContent = (prefix || 'Updated ') + (s < 60 ? s + 's' : Math.floor(s / 60) + 'm') + ' ago';
    }
    draw();
    var timer = setInterval(function () { if (!el.isConnected) { clearInterval(timer); return; } draw(); }, 1000);
    return { draw: draw, stop: function () { clearInterval(timer); } };
  }

  /* ----------------------------------------------------------- sniper tag codes */
  var SNIPER_LABELS = { BURNING_AD_SPEND: 'AD BURN', RICH_NO_WEBSITE: 'RICH NO SITE', DIRECT_MOBILE: 'DIRECT MOBILE', RECEPTION: 'RECEPTION' };
  var SNIPER_ALIASES = { AD_BURN: 'BURNING_AD_SPEND', 'AD BURN': 'BURNING_AD_SPEND', RICH_NO_SITE: 'RICH_NO_WEBSITE', 'RICH NO SITE': 'RICH_NO_WEBSITE', 'DIRECT MOBILE': 'DIRECT_MOBILE' };
  function sniperLabel(code) { return SNIPER_LABELS[code] || String(code || '').replace(/_/g, ' '); }
  function listify(v) {
    if (v == null || v === '') return [];
    if (Array.isArray(v)) return v;
    if (typeof v === 'string') { try { var p = JSON.parse(v); return Array.isArray(p) ? p : [p]; } catch (e) { return v.split(/[,|]/).map(function (x) { return x.trim(); }).filter(Boolean); } }
    return [v];
  }
  /* Stored tags win. Where a lead carries none, the same four codes are derived from its own fields. */
  function sniperTags(L) {
    var out = [];
    function add(code) {
      var c = String(code && typeof code === 'object' ? (code.code || code.tag || code.name) : code || '').toUpperCase().trim();
      c = SNIPER_ALIASES[c] || c.replace(/\s+/g, '_');
      if (SNIPER_LABELS[c] && out.indexOf(c) === -1) out.push(c);
    }
    ['sniper_tags', 'sniper_tag', 'sniper_codes', 'sniper_tags_json', 'tags'].forEach(function (k) { listify(L[k]).forEach(add); });
    if (out.length) return out;
    var raw = L.defect_flags_json || L.defect_flags || [];
    if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch (e) { raw = raw.split(/[,|]/); } }
    var codes = [];
    (Array.isArray(raw) ? raw : [raw]).forEach(function (d) {
      codes.push(String(d && typeof d === 'object' ? (d.code || d.id || d.tag || d.name || '') : d || '').toUpperCase().trim());
    });
    if (codes.indexOf('BURNING_AD_SPEND') > -1 || JSON.stringify(raw).toLowerCase().indexOf('wasted_ad_pixel') > -1) add('BURNING_AD_SPEND');
    if (codes.indexOf('RICH_NO_WEBSITE') > -1) add('RICH_NO_WEBSITE');
    if (codes.indexOf('DIRECT_MOBILE') > -1 || String(L.phone_type || '').toUpperCase() === 'MOBILE') add('DIRECT_MOBILE');
    if (codes.indexOf('RECEPTION') > -1 || String(L.primary_channel || '').toLowerCase() === 'call' || L.reception_number) add('RECEPTION');
    if (!L.website && Number(L.rating) >= 4.3 && Number(L.reviews_count || L.reviews || 0) >= 30) add('RICH_NO_WEBSITE');
    return out;
  }

  /* -------------------------------------------------------------- pill groups */
  /* Accessible radio pill group, the replacement for native selects with a few options. */
  function pills(container, o) {
    o = o || {};
    var options = (o.options || []).slice(), current = o.value, buttons = [];
    container.classList.add('pills');
    container.setAttribute('role', 'radiogroup');
    if (o.label) container.setAttribute('aria-label', o.label);
    function build() {
      container.textContent = ''; buttons = [];
      options.forEach(function (opt) {
        var b = h('button', { class: 'pill', type: 'button', role: 'radio', 'aria-checked': 'false', 'data-value': String(opt.value), text: opt.label });
        if (opt.disabled) b.disabled = true;
        b.addEventListener('click', function () { set(opt.value, true); });
        b.addEventListener('keydown', function (e) {
          var step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          var i = buttons.indexOf(b), n = buttons[(i + step + buttons.length) % buttons.length];
          n.focus(); n.click();
        });
        buttons.push(b); container.appendChild(b);
      });
      paint();
    }
    function paint() {
      var any = false;
      buttons.forEach(function (b) {
        var on = b.getAttribute('data-value') === String(current);
        any = any || on;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.classList.toggle('is-on', on);
        b.tabIndex = on ? 0 : -1;
      });
      if (!any && buttons[0]) buttons[0].tabIndex = 0;
    }
    function set(v, fromUser) {
      current = v; paint();
      if (fromUser) audio.play('tick');
      if (fromUser && o.onChange) o.onChange(v);
    }
    build();
    return {
      get value() { return current; },
      set: function (v) { set(v, false); },
      options: function (list, keep) { options = list.slice(); if (!keep) current = options[0] ? options[0].value : undefined; build(); }
    };
  }

  /* ----------------------------------------------------------- custom picker */
  /* Hairline listbox for longer lists. A bottom sheet on phones, an anchored menu on desktop. */
  function picker(o) {
    o = o || {};
    var options = (o.options || []).slice(), current = o.value;
    var labelEl = h('span', { class: 'pick-label' });
    var trigger = h('button', { class: 'pick-trigger' + (o.className ? ' ' + o.className : ''), type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
      labelEl, h('span', { class: 'pick-caret', 'aria-hidden': 'true' }));
    if (o.label) trigger.setAttribute('aria-label', o.label);
    function labelFor(v) {
      for (var i = 0; i < options.length; i++) if (String(options[i].value) === String(v)) return options[i].label;
      if (o.allowCustom && v != null && String(v).trim()) return String(v);
      return '';
    }
    function paint() {
      var l = labelFor(current);
      labelEl.textContent = l || o.placeholder || 'Choose';
      trigger.classList.toggle('is-empty', !l);
    }
    function mobile() { return window.matchMedia && window.matchMedia('(max-width: 760px)').matches; }
    function open() {
      var q = '', rawQ = '';
      var list = h('div', { class: 'pick-list', role: 'listbox', 'aria-label': o.title || o.label || 'Options' });
      var filter = (o.filter || o.allowCustom) ? h('input', { class: 'pick-filter', type: 'text', placeholder: o.allowCustom ? (o.filterPlaceholder || 'Search or type any custom value...') : 'Search', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Filter options' }) : null;
      var dlg = h('dialog', { class: 'dlg picker-dlg', 'aria-label': o.title || o.label || 'Options' },
        h('div', { class: 'dlg-grab', 'aria-hidden': 'true' }),
        o.title && mobile() ? h('div', { class: 'dlg-head' }, h('h2', { text: o.title })) : null,
        filter, list);
      function items() { return qsa('.pick-item', list); }
      function applyCustom(text) {
        var value = String(text == null ? '' : text).trim();
        if (!value) return;
        current = value; paint(); dlg.close();
        audio.play('tick');
        if (o.onChange) o.onChange(value);
      }
      function hasExactOption() {
        return options.some(function (opt) {
          return String(opt.label || '').toLowerCase() === q || String(opt.value || '').toLowerCase() === q;
        });
      }
      function draw() {
        list.textContent = '';
        var showCustom = o.allowCustom && rawQ.length >= 2 && !hasExactOption();
        if (showCustom) {
          var customBtn = h('button', { class: 'pick-item is-custom', type: 'button', role: 'option', 'aria-selected': String(current) === rawQ ? 'true' : 'false', 'data-custom': rawQ },
            h('span', { class: 'pick-custom-label', text: 'Use custom: "' + rawQ + '"' }),
            h('span', { class: 'pick-custom-badge', text: 'CUSTOM' }));
          customBtn.addEventListener('click', function () { applyCustom(rawQ); });
          list.appendChild(customBtn);
        }
        var shown = options.filter(function (opt) { return !q || (opt.label + ' ' + (opt.hint || '')).toLowerCase().indexOf(q) > -1; });
        if (!shown.length && !showCustom) list.appendChild(h('p', { class: 'pick-empty', text: 'No match' }));
        shown.forEach(function (opt) {
          var on = String(opt.value) === String(current);
          var b = h('button', { class: 'pick-item', type: 'button', role: 'option', 'aria-selected': on ? 'true' : 'false', 'data-value': String(opt.value) },
            h('span', { text: opt.label }), opt.hint ? h('span', { class: 'pick-hint', text: opt.hint }) : null);
          b.addEventListener('click', function () {
            current = opt.value; paint(); dlg.close();
            audio.play('tick');
            if (o.onChange) o.onChange(opt.value);
          });
          list.appendChild(b);
        });
      }
      draw();
      if (filter) {
        filter.addEventListener('input', function () { rawQ = filter.value.trim(); q = rawQ.toLowerCase(); draw(); });
        filter.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter' || !o.allowCustom || rawQ.length < 2) return;
          var focused = document.activeElement;
          var focusedOption = focused && focused.classList && focused.classList.contains('pick-item') ? focused : null;
          if (focusedOption && !focusedOption.classList.contains('is-custom')) return;
          if (hasExactOption()) return;
          e.preventDefault(); applyCustom(rawQ);
        });
      }
      dlg.addEventListener('keydown', function (e) {
        var step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (step) {
          e.preventDefault();
          var all = items(); if (!all.length) return;
          var i = all.indexOf(document.activeElement);
          all[(i + step + all.length) % all.length].focus();
          return;
        }
        if (e.key === 'Home' || e.key === 'End') {
          var opts = items(); if (!opts.length) return;
          e.preventDefault();
          (e.key === 'Home' ? opts[0] : opts[opts.length - 1]).focus();
        }
      });
      dlg.addEventListener('close', function () {
        trigger.setAttribute('aria-expanded', 'false');
        setTimeout(function () { dlg.remove(); }, 260);
        trigger.focus();
      });
      document.body.appendChild(dlg);
      if (!mobile()) {
        var r = trigger.getBoundingClientRect(), width = Math.max(r.width, 220);
        dlg.classList.add('is-anchored');
        dlg.style.minWidth = width + 'px';
        dlg.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + 'px';
        var below = window.innerHeight - r.bottom, up = r.top > below && below < 260;
        dlg.style.top = up ? 'auto' : Math.round(r.bottom + 4) + 'px';
        dlg.style.bottom = up ? Math.round(window.innerHeight - r.top + 4) + 'px' : 'auto';
      }
      trigger.setAttribute('aria-expanded', 'true');
      dialog.open(dlg);
      var sel = qs('.pick-item[aria-selected="true"]', list) || items()[0];
      if (filter) filter.focus(); else if (sel) sel.focus();
    }
    trigger.addEventListener('click', open);
    paint();
    return {
      el: trigger,
      get value() { return current; },
      set: function (v) { current = v; paint(); },
      options: function (list, keep) { options = list.slice(); if (!keep) current = options[0] ? options[0].value : undefined; paint(); }
    };
  }

  /* ----------------------------------------------------------- payment rails */
  function normalizeRails(raw) {
    var out = [];
    function push(r, fallbackName) {
      if (r == null) return;
      if (typeof r === 'string') { out.push({ name: fallbackName || r, account: fallbackName ? r : '', note: '' }); return; }
      var name = r.name || r.label || r.method || r.rail || r.id || fallbackName;
      if (!name) return;
      var account = r.account || r.number || r.address || r.wallet || r.handle || r.value || r.email || '';
      var note = r.note || r.instructions || r.description || '';
      if (r.enabled === false) return;
      var configured = r.configured !== false && String(account).trim().length > 0;
      out.push({ name: String(name), account: String(account), number: String(r.number || account || ''), configured: configured, note: String(note) });
    }
    if (Array.isArray(raw)) raw.forEach(function (r) { push(r); });
    else if (raw && typeof raw === 'object') Object.keys(raw).forEach(function (k) { push(raw[k], k); });
    return out;
  }
  /* Renders payment_instructions and the chosen rail with a one tap copy button on the account. */
  function paymentRails(container, cfg, activeName) {
    container.textContent = '';
    var rails = normalizeRails(cfg && cfg.payment_rails);
    var text = String((cfg && cfg.payment_instructions) || '').trim();
    var rail = rails.filter(function (r) { return r.name === activeName; })[0];
    if (!text && !rail) { container.hidden = true; return false; }
    var box = h('div', { class: 'pay-block' });
    if (text) box.appendChild(h('p', { class: 'pay-text', text: text }));
    if (rail) {
      if (rail.account && rail.configured) {
        if (rail.note) box.appendChild(h('p', { class: 'pay-text', text: rail.note }));
        var btn = h('button', { class: 'btn btn-copy btn-sm', type: 'button', text: 'Copy' });
        btn._rsCopy = function () { return rail.account; };
        box.appendChild(h('div', { class: 'pay-row' }, h('span', { text: rail.name }), h('code', { text: rail.account }), btn));
      } else {
        var liveNote = rail.note || 'Live number via support@rentasweep.com';
        box.appendChild(h('p', { class: 'pay-text', text: liveNote }));
        var disabledBtn = h('button', { class: 'btn btn-copy btn-sm', type: 'button', disabled: true, text: 'Unavailable' });
        box.appendChild(h('div', { class: 'pay-row' }, h('span', { text: rail.name }), h('code', { text: 'Live number via support@rentasweep.com' }), disabledBtn));
      }
    }
    container.appendChild(box);
    container.hidden = false;
    decorateAll(container);
    return true;
  }
  function priceOf(cfg, plan, fallback) {
    var p = cfg && cfg.prices ? cfg.prices[plan] : null;
    if (p && typeof p === 'object') p = p.price != null ? p.price : (p.monthly != null ? p.monthly : (p.usd != null ? p.usd : null));
    if (p == null || p === '') return fallback;
    var n = Number(String(p).replace(/[^0-9.]/g, ''));
    return isFinite(n) ? n : fallback;
  }
  function flag(cfg, name) {
    var f = cfg && cfg.feature_flags;
    if (!f || typeof f !== 'object' || !(name in f)) return undefined;
    var v = f[name];
    return !(v === false || String(v).toLowerCase() === 'false' || v === 0);
  }

  /* --------------------------------------------------------- scroll progress */
  function initScrollProgress() {
    if (!qs('.rs-top') || qs('.rs-progress')) return;
    var bar = h('div', { class: 'rs-progress', 'aria-hidden': 'true' }, h('i'));
    document.body.appendChild(bar);
    var fill = bar.firstChild, scheduled = false;
    function draw() {
      scheduled = false;
      var doc = document.documentElement;
      var max = Math.max(1, doc.scrollHeight - window.innerHeight);
      var p = Math.max(0, Math.min(1, (window.scrollY || doc.scrollTop || 0) / max));
      fill.style.transform = 'scaleX(' + p + ')';
    }
    function onScroll() { if (scheduled) return; scheduled = true; if (requestAnimationFrame) requestAnimationFrame(draw); else draw(); }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    draw();
  }

  /* -------------------------------------------------------------------- init */
  var inited = false, queue = [];
  function ready(fn) { if (inited) fn(); else queue.push(fn); }

  function init() {
    if (inited) return;
    applyBrand();
    theme.init();
    if (typeof window.matchMedia === 'function') { /* theme toggles are bound through global click */ }
    initScrollProgress();
    audio.init();
    decorateAll(document);
    bindGlobal();
    heartbeat.start();
    netBanner.init();
    registerSW();
    inited = true;
    queue.splice(0).forEach(function (fn) { try { fn(); } catch (err) { if (window.console) console.error(err); } });
    window.dispatchEvent(new Event('rs:ready'));
  }

  window.RS = {
    version: '2.1.0',
    get BRAND_NAME() { return brandName; },
    ready: ready,
    reduceMotion: reduceMotion,
    apiFetch: apiFetch, ApiError: ApiError, api: api, auth: auth, session: session,
    escapeHtml: escapeHtml, safeUrl: safeUrl, h: h, svgNode: svgNode, icon: icon, ICONS: ICONS,
    qs: qs, qsa: qsa, setText: setText, store: store, fmt: fmt,
    tween: tween, animateScore: animateScore, stopwatch: stopwatch, scramble: scramble,
    copyText: copyText, download: download, toCSV: toCSV,
    toast: toast, skeleton: skeleton, dialog: dialog, palette: palette, audio: audio,
    kinetic: kinetic, tabs: tabs, heartbeat: heartbeat, bind: decorateAll,
    errorCard: errorCard, showError: showError,
    theme: theme, scrollLock: scrollLock, otp: otp, pullToRefresh: pullToRefresh, autoSync: autoSync,
    config: loadConfig, paymentBlock: paymentBlock, paymentRails: paymentRails, confirmDialog: confirmDialog, netBanner: netBanner,
    pills: pills, picker: picker, ago: ago, liveAgo: liveAgo, sniper: { labels: SNIPER_LABELS, label: sniperLabel, tags: sniperTags }, priceOf: priceOf, flag: flag, rails: normalizeRails,
    registerSW: registerSW
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
