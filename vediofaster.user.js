// ==UserScript==
// @name         VedioFaster 通用视频连播
// @namespace    https://github.com/Simple53/VedioFaster
// @version      0.1.3
// @description  通用网页视频连播：自动解析后台数据与课程目录查找未播放/未放完视频、并列菜单自动切换、后台切窗续播、定时保活与缓存 Token 登录
// @match        *://*/*
// @noframes
// @run-at       document-start
// @grant        none
// @updateURL    https://raw.githubusercontent.com/Simple53/VedioFaster/main/vediofaster.user.js
// @downloadURL  https://raw.githubusercontent.com/Simple53/VedioFaster/main/vediofaster.user.js
// ==/UserScript==

(() => {
  'use strict';

  const key = 'VedioFaster.enabled';
  let enabled = false;
  try { enabled = sessionStorage.getItem(key) === 'true'; } catch { /* Tab-only fallback. */ }
  let current;
  let view;
  let lastMessage;
  let timer;
  const source = video => video.currentSrc || video.src || video.srcObject;
  const visible = element => element && element.getClientRects().length > 0 &&
    element.ownerDocument.defaultView.getComputedStyle(element).visibility === 'visible';

  function nextControl(root) {
    const nextLabel = /^(?:下一集|下一节|下一课|下一讲|下一个视频|下一节课|下一章|next (?:episode|lesson|video|lecture|chapter))$/i;
    const matches = [...root.querySelectorAll('a[rel~="next"], a[href], button, [role="button"]')]
      .filter(control => {
        if (!visible(control) || control.closest('[inert], [hidden], [aria-disabled="true"]') ||
            control.matches(':disabled, [download]')) return false;
        if (control.matches('a[href]') &&
            (control.origin !== location.origin || !['', '_self'].includes(control.target.toLowerCase()) ||
              control.getAttribute('href') === '#')) return false;
        return control.matches('a[rel~="next"][href]') ||
          [control.getAttribute('aria-label'), control.getAttribute('title'), control.textContent]
            .some(label => nextLabel.test(label?.trim().replace(/\s+/g, ' ')));
      });
    return matches;
  }

  function findNext(video) {
    for (const root of playerRoots?.(video) || [video.getRootNode()]) {
      const matches = nextControl(root);
      if (matches.length) return matches.length === 1 ? matches[0] : undefined;
    }
  }

  function show(message) {
    const state = `${enabled}:${message}`;
    if (state === lastMessage) return;
    lastMessage = state;
    view ??= (enhancedView || basicView)(toggle, site?.panelApi);
    view.update(enabled, message);
  }

  function basicView(toggle) {
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener('click', toggle);
    button.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647';
    document.body.append(button);
    return { update(active, status) {
      button.textContent = active ? '停止连播' : '开始连播';
      button.title = status;
      button.setAttribute('aria-pressed', String(active));
    } };
  }

  function play(entry) {
    if (!enabled || entry.video.ended || !entry.source || entry.attempted) return;
    entry.attempted = true;
    if (!entry.video.paused) return;
    entry.video.play().catch(async error => {
      if (site && error.name === 'NotAllowedError' && enabled && current === entry &&
          !entry.video.muted) {
        entry.video.muted = true;
        try { await entry.video.play(); return; } catch { entry.video.muted = false; }
      }
      if (site?.tryPlayerBigPlay?.(entry.video)) return;
      if (enabled && current === entry) show('请点击播放器上的播放按钮');
    });
  }

  function scan(startPlayback = true) {
    const videos = (discover || (root => [...root.querySelectorAll('video')]))(document)
      .filter(video => source(video) && visible(video));
    const video = videos.find(item => !item.paused && !item.ended) ||
      (videos.includes(current?.video) ? current.video : videos[0]);
    if (video === current?.video && (!video || source(video) === current.source)) {
      if (!video && site && startPlayback) site.enter();
      if (site) site.onTick(current?.video);
      return;
    }
    clearTimeout(timer);
    timer = undefined;
    current?.detach();
    current = undefined;
    if (!video) {
      show('等待课程播放器');
      if (site && startPlayback) site.enter();
      return;
    }
    const entry = { video, source: source(video), attempted: false };
    const onPause = site ? site.onPause(video) : undefined;
    const playing = () => {
      site?.onPlaying?.(video);
      if (enabled) show('播放中 · 播完后自动续播');
    };
    const ended = () => {
      if (!enabled || !video.ended || timer) return;
      const url = location.href;
      timer = setTimeout(() => {
        timer = undefined;
        scan();
        if (!enabled || current !== entry || location.href !== url || !video.ended) return;
        const next = findNext(video);
        if (next) {
          show('正在打开下一集');
          next.click();
          return;
        }
        if (site?.finish(video)) return;
        show('已播完 · 请手动选择下一集');
      }, 800);
    };
    entry.detach = () => {
      video.removeEventListener('playing', playing);
      video.removeEventListener('ended', ended);
      if (onPause) {
        video.removeEventListener('pause', onPause.resume);
        onPause.detach();
      }
    };
    current = entry;
    video.addEventListener('playing', playing);
    video.addEventListener('ended', ended);
    if (onPause) video.addEventListener('pause', onPause.resume);
    show(enabled ? '连播已开启' : '播放结束后打开下一集');
    if (startPlayback) play(entry);
  }

  function toggle() {
    enabled = !enabled;
    try { sessionStorage.setItem(key, String(enabled)); } catch { /* Keep current tab state. */ }
    clearTimeout(timer);
    timer = undefined;
    site?.onToggle?.(enabled);
    scan(false);
    show(enabled ? (current ? '连播已开启' : '正在识别页面结构') : '连播已停止');
    if (enabled && current) {
      current.attempted = false;
      play(current);
    } else if (enabled) {
      site?.enter();
    }
  }

  let discover;
  let playerRoots;
  let site;
  let enhancedView;

  // BEGIN OPTIONAL
  const KEYS = {
    catalogUrl: 'VedioFaster.catalogUrl',
    lastActiveUrl: 'VedioFaster.lastActiveUrl',
    completedLesson: 'VedioFaster.completedLesson',
    completedAt: 'VedioFaster.completedAt',
    visitedTabs: 'VedioFaster.visitedTabs',
    visitedStatusTabs: 'VedioFaster.visitedStatusTabs',
    activeTab: 'VedioFaster.activeTab',
    retryReload: 'VedioFaster.retryReload',
    tokenGuard: 'VedioFaster.tokenGuard',
    config: 'VedioFaster.config',
    tokenCache: 'VedioFaster.tokenCache',
  };

  const DEFAULT_CONFIG = {
    keepAliveMinutes: 10,
    autoTokenLogin: true,
    autoStart: false,
    stallTimeoutSec: 90,
    finishDelayMs: 4000,
    tabSettleMs: 1200,
  };

  const normalize = value => (value || '').replace(/\s+/g, ' ').trim();
  const sGet = k => { try { return sessionStorage.getItem(k); } catch { return null; } };
  const sSet = (k, v) => { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* ignore */ } };
  const lGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const lSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignore */ } };
  const readJson = (getter, k, fallback) => {
    try {
      const raw = getter(k);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  };

  function getConfig() {
    const saved = readJson(lGet, KEYS.config, {});
    return { ...DEFAULT_CONFIG, ...(saved && typeof saved === 'object' ? saved : {}) };
  }

  function saveConfig(patch) {
    const next = { ...getConfig(), ...patch };
    lSet(KEYS.config, JSON.stringify(next));
    return next;
  }

  if (!enabled && getConfig().autoStart) {
    enabled = true;
    sSet(key, 'true');
  }

  // ---------- Background Playback Guard (Keep playing when switching windows/tabs) ----------
  const nativeHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden') ||
    Object.getOwnPropertyDescriptor(document, 'hidden');
  const nativeVisDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState') ||
    Object.getOwnPropertyDescriptor(document, 'visibilityState');
  const nativeHasFocus = Document.prototype.hasFocus;
  let realHidden = Boolean(nativeHiddenDesc?.get ? nativeHiddenDesc.get.call(document) : document.hidden);
  let realBlurred = false;

  const isBackground = () => realHidden || realBlurred;

  window.addEventListener('blur', event => {
    realBlurred = true;
    if (enabled) event.stopImmediatePropagation();
  }, true);
  window.addEventListener('focus', () => {
    realBlurred = false;
  }, true);
  document.addEventListener('visibilitychange', event => {
    realHidden = Boolean(nativeHiddenDesc?.get ? nativeHiddenDesc.get.call(document) : false);
    if (enabled) event.stopImmediatePropagation();
  }, true);
  document.addEventListener('webkitvisibilitychange', event => {
    realHidden = Boolean(nativeHiddenDesc?.get ? nativeHiddenDesc.get.call(document) : false);
    if (enabled) event.stopImmediatePropagation();
  }, true);
  window.addEventListener('pagehide', event => {
    if (enabled) event.stopImmediatePropagation();
  }, true);

  try {
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get() { return enabled ? false : Boolean(nativeHiddenDesc?.get?.call(document)); },
    });
    Object.defineProperty(document, 'webkitHidden', {
      configurable: true,
      get() { return enabled ? false : Boolean(nativeHiddenDesc?.get?.call(document)); },
    });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get() { return enabled ? 'visible' : (nativeVisDesc?.get?.call(document) || 'visible'); },
    });
    Object.defineProperty(document, 'webkitVisibilityState', {
      configurable: true,
      get() { return enabled ? 'visible' : (nativeVisDesc?.get?.call(document) || 'visible'); },
    });
    document.hasFocus = function hasFocus() {
      return enabled ? true : nativeHasFocus.call(document);
    };
  } catch { /* Non-configurable environment fallback handled by onPause/onTick. */ }

  // ---------- Passive Backend Data Interception (Fetch & XHR) ----------
  const backendLessons = new Map();
  const TITLE_KEYS = ['courseName', 'lessonName', 'videoName', 'chapterName', 'sectionName', 'subjectName', 'courseTitle', 'title', 'name'];
  const ID_KEYS = ['staffCourseProgressSID', 'courseProgressId', 'lessonId', 'videoId', 'courseId', 'chapterId', 'sid', 'SID', 'id', 'ID'];
  const URL_KEYS = ['playUrl', 'videoUrl', 'studyUrl', 'courseUrl', 'lessonUrl', 'detailUrl', 'href', 'link', 'url'];
  const BOOL_DONE_KEYS = ['isFinish', 'isFinished', 'finished', 'isComplete', 'isCompleted', 'completed', 'isLearned', 'learned', 'isPassed', 'passed', 'isWatched', 'watched', 'isEnd'];
  const PCT_KEYS = ['progress', 'percent', 'studyPercent', 'finishPercent', 'learnPercent', 'playPercent', 'finishRate', 'completionRate', 'studyProgress', 'playProgress', 'rate', 'schedule'];
  const WATCHED_TIME_KEYS = ['watchTime', 'studyTime', 'playTime', 'playedTime', 'learnedTime', 'viewTime', 'currentTime', 'lastTime', 'alreadyTime'];
  const TOTAL_TIME_KEYS = ['duration', 'totalTime', 'videoTime', 'videoDuration', 'courseTime', 'needTime', 'allTime'];
  const STATUS_KEYS = ['studyStatus', 'playStatus', 'learnStatus', 'finishStatus', 'statusName', 'statusText', 'progressText', 'status', 'state'];

  function pickField(obj, keys) {
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
    }
    const lowerMap = new Map();
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined && v !== null && v !== '') {
        lowerMap.set(k.toLowerCase().replace(/[_-]/g, ''), v);
      }
    }
    for (const k of keys) {
      const hit = lowerMap.get(k.toLowerCase().replace(/[_-]/g, ''));
      if (hit !== undefined) return hit;
    }
    return undefined;
  }

  function parseNumeric(val) {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string') {
      const m = val.trim().match(/^(\d+(?:\.\d+)?)\s*%?$/);
      if (m) return Number(m[1]);
    }
    return null;
  }

  function classifyBackendRecord(rec) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
    const rawTitle = pickField(rec, TITLE_KEYS);
    const rawId = pickField(rec, ID_KEYS);
    if (!rawTitle && !rawId) return null;

    let status = 'unknown';
    const doneBool = pickField(rec, BOOL_DONE_KEYS);
    if (typeof doneBool === 'boolean') {
      status = doneBool ? 'done' : 'pending';
    } else if (doneBool === 1 || doneBool === '1' || doneBool === 'true') {
      status = 'done';
    } else if (doneBool === 0 || doneBool === '0' || doneBool === 'false') {
      status = 'pending';
    }

    if (status === 'unknown') {
      const pctRaw = pickField(rec, PCT_KEYS);
      const pct = parseNumeric(pctRaw);
      if (pct !== null) {
        const normalizedPct = (pct > 0 && pct <= 1 && !String(pctRaw).includes('%') && pct !== 1) ? pct * 100 : pct;
        if (normalizedPct >= 99.9) status = 'done';
        else if (normalizedPct > 0) status = 'in_progress';
        else status = 'pending';
      }
    }

    if (status === 'unknown') {
      const watched = parseNumeric(pickField(rec, WATCHED_TIME_KEYS));
      const total = parseNumeric(pickField(rec, TOTAL_TIME_KEYS));
      if (watched !== null && total !== null && total > 0) {
        if (watched >= total * 0.99) status = 'done';
        else if (watched > 0) status = 'in_progress';
        else status = 'pending';
      }
    }

    if (status === 'unknown') {
      const st = pickField(rec, STATUS_KEYS);
      if (typeof st === 'string') {
        if (/(?:学习中|播放中|进行中|继续学习|继续观看|未看完|未放完|未播完|in\s*progress)/i.test(st)) status = 'in_progress';
        else if (/(?:未播放|待播放|未学习|未开始|未完成|待学习|未观看|not\s*started|unwatched|unplayed|pending)/i.test(st)) status = 'pending';
        else if (/(?:已完成|已学完|已播放|已播完|已修完|已通过|已结束|completed|finished|done)/i.test(st)) status = 'done';
      }
    }

    let playUrl = '';
    const rawUrl = pickField(rec, URL_KEYS);
    if (typeof rawUrl === 'string' && rawUrl.trim() && !/^javascript:/i.test(rawUrl.trim())) {
      try {
        const u = new URL(rawUrl.trim(), location.href);
        if (u.origin === location.origin && u.href !== location.href) playUrl = u.href;
      } catch { /* ignore */ }
    }

    if (status === 'unknown' && !playUrl) return null;
    return {
      id: rawId != null ? String(rawId) : '',
      title: rawTitle != null ? normalize(String(rawTitle)) : '',
      status,
      playUrl,
      updatedAt: Date.now(),
    };
  }

  function ingestBackendPayload(data, depth = 0) {
    if (!data || typeof data !== 'object' || depth > 5) return;
    if (Array.isArray(data)) {
      for (const item of data) {
        const parsed = classifyBackendRecord(item);
        if (parsed) {
          const mapKey = parsed.id || parsed.playUrl || parsed.title;
          if (mapKey) backendLessons.set(mapKey, parsed);
        } else if (item && typeof item === 'object') {
          ingestBackendPayload(item, depth + 1);
        }
      }
      return;
    }
    for (const val of Object.values(data)) {
      if (val && typeof val === 'object') ingestBackendPayload(val, depth + 1);
    }
  }

  function lookupBackendStatus(el, text) {
    if (!backendLessons.size) return 'unknown';
    const htmlHint = [
      el.id,
      el.getAttribute('data-id'),
      el.querySelector('a[href]')?.getAttribute('href'),
      el.querySelector('[onclick]')?.getAttribute('onclick'),
      el.getAttribute('onclick'),
    ].filter(Boolean).join(' ');
    for (const lesson of backendLessons.values()) {
      if (lesson.status === 'unknown') continue;
      if (lesson.id && lesson.id.length >= 2 && htmlHint.includes(lesson.id)) return lesson.status;
      if (lesson.title && lesson.title.length >= 2 && text.includes(lesson.title)) return lesson.status;
    }
    return 'unknown';
  }

  try {
    const nativeFetch = window.fetch;
    if (typeof nativeFetch === 'function') {
      window.fetch = function interceptedFetch(...args) {
        const promise = nativeFetch.apply(this, args);
        promise.then(res => {
          try {
            const ct = res.headers?.get('content-type') || '';
            if (res.ok && /json|javascript|text\/plain/i.test(ct)) {
              res.clone().json().then(ingestBackendPayload).catch(() => {});
            }
          } catch { /* ignore */ }
        }).catch(() => {});
        return promise;
      };
    }
    const nativeXhrOpen = XMLHttpRequest.prototype.open;
    const nativeXhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function interceptedOpen(method, url, ...rest) {
      this._vfUrl = url;
      return nativeXhrOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function interceptedSend(...args) {
      this.addEventListener('load', () => {
        try {
          if (this.status >= 200 && this.status < 300 && typeof this.responseText === 'string') {
            const trimmed = this.responseText.trim();
            if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
              ingestBackendPayload(JSON.parse(trimmed));
            }
          }
        } catch { /* ignore */ }
      });
      return nativeXhrSend.apply(this, args);
    };
  } catch { /* ignore hook restrictions */ }

  function isDisabledControl(el) {
    if (!el || !visible(el)) return true;
    if (el.closest('[inert], [hidden], [aria-disabled="true"]')) return true;
    if (el.matches(':disabled, [disabled], .disabled, .is-disabled, .ant-btn-disabled')) return true;
    return false;
  }

  function isActiveElement(el) {
    if (!el) return false;
    if (el.getAttribute('aria-selected') === 'true') return true;
    if (['page', 'true', 'step'].includes(el.getAttribute('aria-current'))) return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    if (/(?:^|[-_\s])(active|selected|select|current|is-active|is-selected|tabs-selected|layui-this|ant-tabs-tab-active|checked|choosed|chosen|primary|highlight|on|cur)(?:$|[-_\s])/i.test(cls)) {
      return true;
    }
    const parent = el.parentElement;
    if (parent && (parent.localName === 'li' || parent.getAttribute('role') === 'presentation')) {
      const pCls = typeof parent.className === 'string' ? parent.className : '';
      if (/(?:^|[-_\s])(active|selected|select|current|is-active|tabs-selected|layui-this|checked|choosed|chosen|on|cur)(?:$|[-_\s])/i.test(pCls)) {
        return true;
      }
    }
    return false;
  }

  // ---------- Browser Token Cache & Auto Login ----------
  const LOGIN_URL_RE = /(?:^|[\/#?&=_-])(?:login|signin|sign-in|logon|passport|sso|cas|oauth)(?:$|[\/#?&.=_-])/i;
  const AUTH_KEY_RE = /token|auth|jwt|ticket|session|access|refresh|sid|uid|user|login|credential|bearer|sso|csrf|xsrf/i;

  function isLoginUrl(urlString) {
    try {
      const u = new URL(urlString, location.href);
      return LOGIN_URL_RE.test(u.pathname + u.hash);
    } catch {
      return false;
    }
  }

  function isLoginPage() {
    if (current?.video) return false;
    const pwdInputs = [...document.querySelectorAll('input[type="password"]')].filter(visible);
    if (pwdInputs.length > 0) return true;
    if (isLoginUrl(location.href) && !findCourseItems().length) return true;
    return false;
  }

  function getTokenCache() {
    const cache = readJson(lGet, KEYS.tokenCache, null);
    if (!cache || typeof cache !== 'object') return null;
    const count = Object.keys(cache.localStorage || {}).length +
      Object.keys(cache.sessionStorage || {}).length +
      (cache.cookies || []).length +
      (cache.rawToken ? 1 : 0);
    return count > 0 ? { ...cache, count } : null;
  }

  function readCookies() {
    if (!document.cookie) return [];
    return document.cookie.split(';').map(item => {
      const idx = item.indexOf('=');
      if (idx <= 0) return null;
      return { name: item.slice(0, idx).trim(), value: item.slice(idx + 1).trim() };
    }).filter(Boolean);
  }

  function captureTokens(manual = false) {
    const ls = {};
    const ss = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.startsWith('VedioFaster.')) continue;
        const v = localStorage.getItem(k);
        if (v == null || v.length > 16384) continue;
        if (AUTH_KEY_RE.test(k) || manual) ls[k] = v;
      }
    } catch { /* ignore */ }
    try {
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (!k || k.startsWith('VedioFaster.')) continue;
        const v = sessionStorage.getItem(k);
        if (v == null || v.length > 16384) continue;
        if (AUTH_KEY_RE.test(k) || manual) ss[k] = v;
      }
    } catch { /* ignore */ }
    const cookies = readCookies();
    const total = Object.keys(ls).length + Object.keys(ss).length + cookies.length;
    if (!total) return 0;
    const prev = getTokenCache();
    const snapshot = {
      updatedAt: Date.now(),
      localStorage: ls,
      sessionStorage: ss,
      cookies,
      ...(prev?.rawToken ? { rawToken: prev.rawToken } : {}),
    };
    lSet(KEYS.tokenCache, JSON.stringify(snapshot));
    return total;
  }

  function applyTokenInput(rawInput) {
    const text = (rawInput || '').trim();
    if (!text) return 0;
    const prev = getTokenCache() || { localStorage: {}, sessionStorage: {}, cookies: [] };
    const ls = { ...(prev.localStorage || {}) };
    const ss = { ...(prev.sessionStorage || {}) };
    const cookies = [...(prev.cookies || [])];
    let rawToken = prev.rawToken;
    let applied = 0;

    if (text.startsWith('{') && text.endsWith('}')) {
      try {
        const obj = JSON.parse(text);
        if (obj.localStorage || obj.sessionStorage || obj.cookies) {
          Object.assign(ls, obj.localStorage || {});
          Object.assign(ss, obj.sessionStorage || {});
          if (Array.isArray(obj.cookies)) {
            for (const c of obj.cookies) {
              if (c?.name) cookies.push({ name: String(c.name), value: String(c.value ?? '') });
            }
          }
          applied = Object.keys(obj.localStorage || {}).length +
            Object.keys(obj.sessionStorage || {}).length +
            (Array.isArray(obj.cookies) ? obj.cookies.length : 0);
        } else {
          for (const [k, v] of Object.entries(obj)) {
            ls[k] = typeof v === 'string' ? v : JSON.stringify(v);
            applied++;
          }
        }
      } catch { /* fallback below */ }
    }

    if (!applied && text.includes('=') && !/^Bearer\s/i.test(text)) {
      const pairs = text.split(/[;\r\n]+/).map(s => s.trim()).filter(Boolean);
      for (const pair of pairs) {
        const idx = pair.indexOf('=');
        if (idx > 0) {
          const name = pair.slice(0, idx).trim();
          const value = pair.slice(idx + 1).trim();
          if (name) {
            ls[name] = value;
            cookies.push({ name, value });
            applied++;
          }
        }
      }
    }

    if (!applied) {
      rawToken = text;
      const existingAuthKeys = Object.keys(ls).filter(k => AUTH_KEY_RE.test(k));
      const targets = existingAuthKeys.length ? existingAuthKeys : ['token', 'access_token', 'Authorization'];
      for (const k of targets) ls[k] = text;
      cookies.push({ name: 'token', value: text.replace(/^Bearer\s+/i, '') });
      applied = targets.length;
    }

    const dedupCookies = [...new Map(cookies.map(c => [c.name, c])).values()];
    lSet(KEYS.tokenCache, JSON.stringify({
      updatedAt: Date.now(),
      localStorage: ls,
      sessionStorage: ss,
      cookies: dedupCookies,
      ...(rawToken ? { rawToken } : {}),
    }));
    return applied;
  }

  function writeCachedTokensToBrowser(cache) {
    for (const [k, v] of Object.entries(cache.localStorage || {})) {
      if (!k.startsWith('VedioFaster.')) lSet(k, String(v));
    }
    for (const [k, v] of Object.entries(cache.sessionStorage || {})) {
      if (!k.startsWith('VedioFaster.')) sSet(k, String(v));
    }
    for (const c of cache.cookies || []) {
      if (!c?.name) continue;
      try {
        document.cookie = `${c.name}=${c.value}; path=/; SameSite=Lax`;
      } catch { /* ignore */ }
    }
  }

  function restoreTokens(manual = false) {
    const cache = getTokenCache();
    if (!cache) return false;
    const now = Date.now();
    if (!manual) {
      const guard = readJson(sGet, KEYS.tokenGuard, { count: 0, ts: 0 });
      const recent = now - (guard.ts || 0) < 60000;
      const count = recent ? (guard.count || 0) : 0;
      if (count >= 2) {
        show('缓存 Token 已失效 · 请重新登录或更新 Token');
        return false;
      }
      sSet(KEYS.tokenGuard, JSON.stringify({ count: count + 1, ts: now }));
    } else {
      sSet(KEYS.tokenGuard, JSON.stringify({ count: 0, ts: now }));
    }
    writeCachedTokensToBrowser(cache);
    const target = sGet(KEYS.lastActiveUrl) || sGet(KEYS.catalogUrl);
    show('正在使用浏览器缓存 Token 登录');
    if (target && target !== location.href && !isLoginUrl(target)) {
      try {
        const u = new URL(target, location.href);
        if (u.origin === location.origin) {
          location.assign(u.href);
          return true;
        }
      } catch { /* fallback to reload */ }
    }
    location.reload();
    return true;
  }

  // ---------- Universal DOM Structure Analyzer ----------
  const COURSE_MENU_RE = /(?:必修|选修|拓展|专业|公需|通识|公开|专题|基础|进阶|选学|自选|必学|核心|推荐|全部课程|我的课程|课程列表|未播放|未放完|未播完|待播放|未学习|未完成|待学习|未开始|学习中|播放中|模块|阶段|章节|目录|学习任务|培训内容|微课|录播|直播|required|elective|optional|extended|unplayed|unwatched|module|course|chapter|category)/i;
  const EXCLUDE_MENU_RE = /^(?:退出|注销|登出|登录|注册|首页|主页|返回|个人中心|我的信息|账号|密码|设置|消息|通知|公告|帮助|客服|反馈|下载|证书|打印|发票|订单|购物车|考试|测验|问卷|评价|论坛|讨论|问答|笔记|收藏|上一页|下一页|首页|尾页|已完成|已学完|已播放|已播完|已结束|logout|sign\s*out|login|profile|settings|help|prev|next|completed|finished|\d+)$/i;
  const COMPLETED_RE = /(?:已完成|已学完|已播放|已播完|已修完|已通过|已结束|100(?:\.0+)?\s*%|completed|finished)/i;
  const IN_PROGRESS_RE = /(?:学习中|播放中|进行中|继续学习|继续观看|继续播放|未看完|未放完|未播完|in\s*progress|continue)/i;
  const PENDING_RE = /(?:未播放|待播放|未学习|未开始|未完成|待学习|去学习|开始学习|开始播放|未观看|0(?:\.0+)?\s*%|not\s*started|unwatched|unplayed|pending)/i;
  const STUDY_BTN_RE = /^(?:继续学习|开始学习|进入学习|去学习|学习|继续播放|开始播放|观看|播放|听课|立即学习|进入观看|study|learn|watch|play|start|continue)$/i;
  const ENTRY_LEARN_RE = /^(?:进入学习|开始学习|继续学习|去学习|进入课程|开始培训|立即学习|enter\s*course|continue\s*learning|start\s*learning)$/i;
  const ENTRY_BTN_RE = /^(?:进入学习|开始学习|继续学习|去学习|进行中|进入课程|开始培训|立即学习|enter\s*course|continue\s*learning|start\s*learning)$/i;
  const PORTAL_LINK_RE = /\/(?:detailstaffprogress|detailstraining|courseprogress|trainingdetail|studydetail|mycourses?)\b/i;
  const RETURN_BTN_RE = /^(?:返回目录|返回课程|返回列表|返回培训|课程目录|back\s*to\s*(?:course|catalog|list))$/i;
  const NEXT_PAGE_RE = /^(?:下一页|下页|next\s*page|next|>|›|»)$/i;

  function parseClockSeconds(str) {
    const parts = str.split(':').map(Number);
    if (parts.some(n => !Number.isFinite(n))) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function progressRatio(el) {
    const bar = el.querySelector('progress, [role="progressbar"], [aria-valuenow]');
    if (bar) {
      const now = Number(bar.getAttribute('aria-valuenow') ?? bar.value);
      const max = Number(bar.getAttribute('aria-valuemax') ?? bar.max ?? 100);
      if (Number.isFinite(now) && Number.isFinite(max) && max > 0) return now / max;
    }
    const text = normalize(el.innerText || el.textContent);
    const pct = text.match(/(\d+(?:\.\d+)?)\s*%/);
    if (pct) return Number(pct[1]) / 100;
    const clock = text.match(/(\d{1,2}:\d{2}(?::\d{2})?)\s*\/\s*(\d{1,2}:\d{2}(?::\d{2})?)/);
    if (clock) {
      const cur = parseClockSeconds(clock[1]);
      const tot = parseClockSeconds(clock[2]);
      if (cur !== null && tot !== null && tot > 0) return cur / tot;
    }
    return null;
  }

  function itemStatus(el) {
    const text = normalize(el.innerText || el.textContent);
    const backend = lookupBackendStatus(el, text);
    if (backend !== 'unknown') return backend;
    const ratio = progressRatio(el);
    if (ratio !== null) {
      if (ratio >= 0.999) return 'done';
      if (ratio > 0) return 'in_progress';
      return 'pending';
    }
    if (IN_PROGRESS_RE.test(text)) return 'in_progress';
    if (PENDING_RE.test(text)) return 'pending';
    if (COMPLETED_RE.test(text)) return 'done';
    const cls = typeof el.className === 'string' ? el.className : '';
    if (/(?:^|[-_\s])(completed|finished|learned|done|is-finished)(?:$|[-_\s])/i.test(cls)) return 'done';
    return 'unknown';
  }

  const CATEGORY_MENU_RE = /(?:必修|选修|拓展|专业|公需|通识|公开|专题|基础|进阶|选学|自选|必学|核心|推荐|模块|阶段|章节|目录|微课|录播|直播|required|elective|optional|extended|module|chapter|category)/i;
  const STATUS_MENU_RE = /^(?:全部|全部课程|未播放|未放完|未播完|待播放|未学习|未完成|待学习|未开始|学习中|播放中|进行中|unplayed|unwatched|in\s*progress|all)$/i;
  const STATUS_PREFER_RE = /^(?:未播放|未放完|未播完|待播放|未学习|未完成|待学习|未开始|全部|全部课程|unplayed|unwatched|all)$/i;

  function findActionInItem(item) {
    const queryControls = root => [
      ...root.querySelectorAll('button, a, input[type="button"], [role="button"], [onclick], [class*="btn"], [class*="study"], [class*="play"]'),
    ].filter(el => !isDisabledControl(el));

    const pickFrom = controls => {
      const explicit = controls.find(el => {
        const label = normalize(el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent);
        return STUDY_BTN_RE.test(label);
      });
      if (explicit) return explicit;
      const sameOriginLink = controls.find(el =>
        el.matches('a[href]') && el.origin === location.origin && el.getAttribute('href') !== '#' &&
        !/^javascript:/i.test(el.getAttribute('href') || '') && !el.matches('[download]'));
      if (sameOriginLink) return sameOriginLink;
      const jsLinkOrBtn = controls.find(el => el.matches('button, a, input[type="button"], [role="button"], [onclick]'));
      if (jsLinkOrBtn) return jsLinkOrBtn;
      return null;
    };

    const direct = pickFrom(queryControls(item));
    if (direct) return direct;

    // EasyUI / split-table support: find paired row with same datagrid-row-index
    const rowIdx = item.getAttribute?.('datagrid-row-index');
    if (rowIdx != null) {
      const gridView = item.closest('.datagrid-view') || document;
      const paired = [...gridView.querySelectorAll(`tr[datagrid-row-index="${CSS.escape(rowIdx)}"]`)]
        .filter(r => r !== item && visible(r));
      for (const pRow of paired) {
        const found = pickFrom(queryControls(pRow));
        if (found) return found;
      }
    }

    if (item.matches('a[href], button, [role="button"], [tabindex]') && !isDisabledControl(item)) return item;
    if (typeof item.onclick === 'function' || item.hasAttribute('onclick')) return item;
    return null;
  }

  function findCourseItems(root = document, excludeContainers = []) {
    const excluded = Array.isArray(excludeContainers) ? excludeContainers.filter(Boolean) : [excludeContainers].filter(Boolean);
    const raw = [
      ...root.querySelectorAll('tbody tr, tr[id*="row"], tr[datagrid-row-index], tr'),
      ...root.querySelectorAll('[role="listitem"], [role="treeitem"], [class*="course"], [class*="lesson"], [class*="chapter"], [class*="video-item"], [class*="study-item"], [class*="card"], article, li'),
    ];
    const seen = new Set();
    const candidates = [];
    for (const el of raw) {
      if (seen.has(el) || !visible(el)) continue;
      if (excluded.some(c => c.contains(el))) continue;
      if (el.localName === 'tr' && el.closest('thead')) continue;
      if (el.localName === 'tr' && !el.querySelector('td')) continue;
      if (el.closest('[role="tablist"], .nav-tabs, .el-tabs__nav, .ant-tabs-nav-list, .layui-tab-title')) continue;
      seen.add(el);
      const text = normalize(el.innerText || el.textContent);
      if (!text || text.length > 500 || ENTRY_BTN_RE.test(text) || STATUS_MENU_RE.test(text)) continue;
      const status = itemStatus(el);
      const action = findActionInItem(el);
      if ((status !== 'unknown' && (action || status === 'done')) ||
          (action && STUDY_BTN_RE.test(normalize(action.value || action.textContent)))) {
        candidates.push({ el, status, action, text });
      }
    }
    // Keep leaf-most items (exclude ancestor wrappers containing other matched items)
    const set = new Set(candidates.map(c => c.el));
    return candidates.filter(c => {
      for (const other of set) {
        if (other !== c.el && c.el.contains(other)) return false;
      }
      return true;
    });
  }

  function lessonSignature(item) {
    const action = item.action;
    const href = action?.getAttribute?.('href') || '';
    const onclick = action?.getAttribute?.('onclick') || '';
    const id = item.el.id || item.el.getAttribute('data-id') || '';
    const title = item.text.replace(/(?:学习中|未学习|已完成|已学完|继续学习|开始学习|学习|\d+(?:\.\d+)?%)/g, '').trim().slice(0, 60);
    return `${id}|${href}|${onclick}|${title}`;
  }

  function tabSignature(tab, index) {
    const label = normalize(tab.getAttribute('aria-label') || tab.textContent);
    const keyPart = tab.getAttribute('href') || tab.getAttribute('aria-controls') ||
      tab.getAttribute('data-tab') || tab.getAttribute('data-key') || tab.id || String(index);
    return `${label}|${keyPart}`;
  }

  function extractTabItems(container) {
    const directTabs = [...container.querySelectorAll(':scope > [role="tab"], :scope > a, :scope > button, :scope > .el-tabs__item, :scope > .ant-tabs-tab, :scope > li')];
    const items = [];
    for (const node of directTabs) {
      if (!visible(node)) continue;
      let clickable = node;
      if (node.localName === 'li') {
        const inner = node.querySelector(':scope > a, :scope > button, :scope > [role="tab"], :scope > span');
        if (inner && visible(inner)) clickable = inner;
      }
      if (isDisabledControl(clickable)) continue;
      const label = normalize(clickable.getAttribute('aria-label') || clickable.textContent);
      if (!label || label.length > 24 || EXCLUDE_MENU_RE.test(label)) continue;
      if (clickable.matches('a[href]') && clickable.origin !== location.origin) continue;
      items.push({ el: clickable, wrapper: node, label, active: isActiveElement(clickable) || isActiveElement(node) });
    }
    return items;
  }

  function detectVisualActive(items) {
    if (items.some(it => it.active) || items.length < 2) return items;
    const bgCounts = new Map();
    const bgs = items.map(it => {
      const target = it.el;
      const bg = target.ownerDocument.defaultView.getComputedStyle(target).backgroundColor || '';
      bgCounts.set(bg, (bgCounts.get(bg) || 0) + 1);
      return bg;
    });
    const uniqueIdx = bgs.findIndex(bg => bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && bgCounts.get(bg) === 1);
    if (uniqueIdx >= 0 && bgCounts.size === 2) {
      return items.map((it, idx) => idx === uniqueIdx ? { ...it, active: true } : it);
    }
    const colorCounts = new Map();
    const colors = items.map(it => {
      const color = it.el.ownerDocument.defaultView.getComputedStyle(it.el).color || '';
      colorCounts.set(color, (colorCounts.get(color) || 0) + 1);
      return color;
    });
    const uniqueColorIdx = colors.findIndex(c => c && colorCounts.get(c) === 1);
    if (uniqueColorIdx >= 0 && colorCounts.size === 2) {
      return items.map((it, idx) => idx === uniqueColorIdx ? { ...it, active: true } : it);
    }
    return items;
  }

  function findBottomUpCourseMenus() {
    const nodes = [...document.querySelectorAll('button, a, li, div, span, p, dd')];
    const leaves = [];
    for (const el of nodes) {
      if (!visible(el) || isDisabledControl(el)) continue;
      if (el.closest('td, th, thead, tbody')) continue;
      if (el.matches('a[href]') && el.origin !== location.origin) continue;
      const label = normalize(el.getAttribute('aria-label') || el.textContent);
      if (!label || label.length < 2 || label.length > 16) continue;
      if (EXCLUDE_MENU_RE.test(label) || !COURSE_MENU_RE.test(label)) continue;
      // Ensure leaf-most match (no visible child with the exact same label)
      const hasSameChild = [...el.children].some(ch => visible(ch) && normalize(ch.textContent) === label);
      if (hasSameChild) continue;
      // Climb 1 level if parent is a dedicated button/item wrapper for this exact label
      let target = el;
      const p = el.parentElement;
      if (p && visible(p) && normalize(p.textContent) === label &&
          ['BUTTON', 'A', 'LI', 'DIV'].includes(p.tagName) && p.children.length <= 2) {
        target = p;
      }
      leaves.push({ el: target, label });
    }
    const uniqueLeaves = [...new Map(leaves.map(item => [item.el, item])).values()];
    const groups = new Map();
    for (const item of uniqueLeaves) {
      const parent = item.el.parentElement;
      if (!parent) continue;
      // If parent only wraps this single item (e.g. <div class="row"><button>必修课</button></div>), group by grandparent
      const groupKey = (parent.children.length === 1 && parent.parentElement) ? parent.parentElement : parent;
      if (!groups.has(groupKey)) groups.set(groupKey, []);
      groups.get(groupKey).push({
        el: item.el,
        wrapper: parent === groupKey ? item.el : parent,
        label: item.label,
        active: isActiveElement(item.el) || (parent !== groupKey && isActiveElement(parent)),
      });
    }
    const result = [];
    for (const [container, rawItems] of groups) {
      if (rawItems.length < 2 || rawItems.length > 15) continue;
      const items = detectVisualActive(rawItems);
      result.push({ container, items });
    }
    return result;
  }

  function findAllTabGroups() {
    const containers = new Set([
      ...document.querySelectorAll('[role="tablist"], .nav-tabs, .nav-pills, .el-tabs__nav, .ant-tabs-nav-list, .layui-tab-title, .tabs, .tab-nav, .tab-header, .tab-list, .ivu-tabs-nav, .van-tabs__nav'),
      ...document.querySelectorAll('nav, ul, ol, [class*="tab"], [class*="menu"], [class*="nav"]'),
    ]);

    const candidates = [];
    const seenContainers = new Set();

    const addCandidate = (container, rawItems, isSemanticTablist, bottomUpBonus = 0) => {
      if (seenContainers.has(container)) return;
      if (rawItems.length < 2 || rawItems.length > 20) return;
      const items = detectVisualActive(rawItems);
      const categoryMatches = items.filter(it => CATEGORY_MENU_RE.test(it.label)).length;
      const statusMatches = items.filter(it => STATUS_MENU_RE.test(it.label)).length;
      const courseMatches = items.filter(it => COURSE_MENU_RE.test(it.label)).length;
      const hasActive = items.some(it => it.active);

      if (!isSemanticTablist && courseMatches < 2 && !(courseMatches >= 1 && hasActive)) return;

      seenContainers.add(container);
      const kind = (categoryMatches >= statusMatches && categoryMatches > 0) ? 'category'
        : (statusMatches >= 1 ? 'status' : 'category');
      const score = items.length + (isSemanticTablist ? 20 : 0) + (hasActive ? 15 : 0) +
        courseMatches * 25 + bottomUpBonus;
      const tabs = items.map((it, idx) => ({ ...it, signature: tabSignature(it.el, idx) }));
      candidates.push({ container, tabs, score, courseMatches, kind });
    };

    for (const container of containers) {
      if (!visible(container)) continue;
      const rawItems = extractTabItems(container);
      const isSemanticTablist = container.matches('[role="tablist"], .nav-tabs, .el-tabs__nav, .ant-tabs-nav-list, .layui-tab-title, .tabs, .tab-nav, .tab-header, .tab-list');
      addCandidate(container, rawItems, isSemanticTablist, 0);
    }

    for (const { container, items } of findBottomUpCourseMenus()) {
      addCandidate(container, items, false, 10);
    }

    candidates.sort((a, b) => b.score - a.score);
    const categoryGroup = candidates.find(g => g.kind === 'category') || null;
    const statusGroup = candidates.find(g => g.kind === 'status' && g.container !== categoryGroup?.container) || null;
    return { categoryGroup, statusGroup, primary: categoryGroup || statusGroup };
  }

  function findSiblingTabGroup() {
    return findAllTabGroups().primary;
  }

  function findPaginationNext() {
    const controls = [...document.querySelectorAll('a, button, [role="button"], li')].filter(el => !isDisabledControl(el));
    return controls.find(el => {
      const label = normalize(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent);
      return NEXT_PAGE_RE.test(label) && !el.closest('[role="tablist"]');
    });
  }

  function findReturnToCatalogControl() {
    const controls = [...document.querySelectorAll('a[href], button, [role="button"]')].filter(el => !isDisabledControl(el));
    return controls.find(el => {
      if (el.matches('a[href]') && el.origin !== location.origin) return false;
      const label = normalize(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent);
      return RETURN_BTN_RE.test(label);
    });
  }

  function findPortalEntry() {
    const inNav = el => Boolean(el.closest('header, nav, footer, [role="tablist"], .nav-tabs'));

    // 1. Explicit learning entry buttons (进入学习 / 开始学习 / 继续学习 / 去学习 / 立即学习)
    const controls = [...document.querySelectorAll('button, a, input[type="button"], [role="button"], [onclick], [class*="btn"]')].filter(el => {
      if (isDisabledControl(el) || inNav(el)) return false;
      if (el.matches('a[href]') && el.origin !== location.origin && !/^javascript:/i.test(el.getAttribute('href') || '')) return false;
      if (el.matches('a[href]') && el.getAttribute('href') === '#') return false;
      const label = normalize(el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent);
      return ENTRY_BTN_RE.test(label);
    });
    const learnBtns = controls.filter(el => {
      const label = normalize(el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent);
      return ENTRY_LEARN_RE.test(label);
    });
    if (learnBtns.length >= 1) return learnBtns[0];

    // 2. Active "进行中" buttons (prefer native button/link/onclick)
    const nativeControls = controls.filter(el => el.matches('button, a, input[type="button"], [role="button"], [onclick]'));
    if (nativeControls.length >= 1) return nativeControls[0];
    if (controls.length >= 1) return controls[0];

    // 3. Direct same-origin link pointing to a training progress / detail page
    const directLinks = [...document.querySelectorAll('a[href]')].filter(link =>
      !isDisabledControl(link) && !inNav(link) &&
      link.origin === location.origin && PORTAL_LINK_RE.test(link.pathname));
    if (directLinks.length >= 1) return directLinks[0];

    // 4. Card/row marked "进行中" containing a clickable action/link
    const cards = [...document.querySelectorAll('[class*="card"], [class*="item"], li, tr')].filter(el =>
      visible(el) && !inNav(el) && /进行中/.test(normalize(el.innerText || el.textContent)) &&
      (el.innerText || '').length < 400);
    for (const card of cards) {
      const act = findActionInItem(card);
      if (act && act !== card) return act;
    }
    return null;
  }

  function markOpening() {
    opening = true;
    setTimeout(() => { opening = false; }, 4500);
  }

  function openSameTab(control) {
    const nativeOpen = window.open;
    const restore = () => {
      if (window.open === sameTabOpen) window.open = nativeOpen;
    };
    function sameTabOpen(url, ...options) {
      const destination = new URL(url || 'about:blank', location.href);
      if (destination.origin !== location.origin) {
        return nativeOpen.call(window, url, ...options);
      }
      restore();
      if (!enabled) return window;
      location.assign(destination.href);
      return window;
    }
    window.open = sameTabOpen;
    setTimeout(restore, 4000);
    const prevTarget = control.matches?.('a[href]') ? control.getAttribute('target') : null;
    if (prevTarget && prevTarget.toLowerCase() === '_blank' && control.origin === location.origin) {
      control.setAttribute('target', '_self');
      setTimeout(() => control.setAttribute('target', prevTarget), 500);
    }
    control.click();
  }

  // ---------- Universal Controller ----------
  const pageLoadedAt = Date.now();
  let opening = false;
  let pendingFinish = false;
  let tabSwitchUntil = 0;
  let lastKeepAliveAt = Date.now();
  let keepAliveInFlight = false;
  let lastVideoTime = -1;
  let lastVideoProgressAt = Date.now();
  let retryTimer;

  function maybeKeepAlive(video) {
    const cfg = getConfig();
    const intervalMs = cfg.keepAliveMs || (cfg.keepAliveMinutes > 0 ? cfg.keepAliveMinutes * 60 * 1000 : 0);
    if (!enabled || !intervalMs || keepAliveInFlight) return;
    if (Date.now() - lastKeepAliveAt < intervalMs) return;
    lastKeepAliveAt = Date.now();

    if (video && !video.ended) {
      keepAliveInFlight = true;
      const urls = [location.href];
      const cat = sGet(KEYS.catalogUrl);
      if (cat && cat !== location.href) {
        try {
          if (new URL(cat, location.href).origin === location.origin) urls.push(cat);
        } catch { /* ignore */ }
      }
      Promise.all(urls.map(u => fetch(u, { credentials: 'include', cache: 'no-store' })))
        .then(responses => {
          const expired = responses.some(r => r.status === 401 || r.status === 403 || (r.redirected && isLoginUrl(r.url)));
          if (expired) {
            if (cfg.autoTokenLogin && restoreTokens(false)) return;
            show('会话可能已超时 · 请刷新或使用 Token 登录');
          } else {
            captureTokens(false);
          }
        })
        .catch(() => { /* network hiccup; stall detector handles persistent failure */ })
        .finally(() => { keepAliveInFlight = false; });
    } else if (!isLoginPage()) {
      show('定时刷新页面以保持登录状态');
      location.reload();
    }
  }

  function checkVideoStall(video) {
    if (!enabled || !video || video.paused || video.ended || video.seeking) {
      lastVideoProgressAt = Date.now();
      return;
    }
    const cfg = getConfig();
    const t = video.currentTime;
    if (t !== lastVideoTime) {
      lastVideoTime = t;
      lastVideoProgressAt = Date.now();
      return;
    }
    const stallMs = (cfg.stallTimeoutSec || 90) * 1000;
    if (Date.now() - lastVideoProgressAt > stallMs) {
      lastVideoProgressAt = Date.now();
      show('检测到播放卡顿超时 · 正在自动刷新恢复');
      location.reload();
    }
  }

  function shouldShowPanelInitially() {
    if (enabled || current?.video) return true;
    if (getTokenCache()) return true;
    if (findCourseItems().length > 0) return true;
    const tabs = findSiblingTabGroup();
    if (tabs && tabs.courseMatches >= 2) return true;
    if (findPortalEntry()) return true;
    if (isLoginPage() && (sGet(KEYS.catalogUrl) || sGet(KEYS.lastActiveUrl))) return true;
    return false;
  }

  function findInlineNextLesson(video) {
    const items = findCourseItems();
    if (!items.length) return null;
    const activeIdx = items.findIndex(it => isActiveElement(it.el) || isActiveElement(it.action));
    const pending = items.filter((it, idx) =>
      idx !== activeIdx && (it.status === 'in_progress' || it.status === 'pending') && it.action);
    if (pending.length) {
      return pending.find(it => it.status === 'in_progress') || pending[0];
    }
    if (activeIdx >= 0 && activeIdx + 1 < items.length) {
      const nextItem = items[activeIdx + 1];
      if (nextItem.status !== 'done' && nextItem.action) return nextItem;
    }
    return null;
  }

  let lastBgResumeAt = 0;
  let initialPlayRetries = 0;
  let lastInitRetryAt = 0;

  function resumeInBackground(video) {
    const now = Date.now();
    if (now - lastBgResumeAt < 600) return;
    lastBgResumeAt = now;
    video.play().catch(async error => {
      if (error?.name === 'NotAllowedError' && !video.muted && enabled) {
        video.muted = true;
        try { await video.play(); return; } catch { video.muted = false; }
      }
      if (enabled) show('后台播放受限 · 请返回播放器');
    });
  }

  function tryPlayerBigPlay(video) {
    const selectors = [
      '.vjs-big-play-button',
      '.prism-big-play-btn',
      '.xgplayer-start',
      '.dplayer-play-icon',
      '.plyr__control--overlaid',
      '[class*="big-play"]',
      '[class*="play-btn"]',
    ].join(',');
    for (const root of playerRoots?.(video) || [document]) {
      const btn = [...root.querySelectorAll(selectors)].find(el => !isDisabledControl(el));
      if (btn) {
        btn.click();
        return true;
      }
    }
    return false;
  }

  function findPendingBackendLesson() {
    if (!backendLessons.size) return null;
    const lastSig = sGet(KEYS.completedLesson);
    const lastAt = Number(sGet(KEYS.completedAt) || 0);
    const candidates = [...backendLessons.values()].filter(item =>
      (item.status === 'pending' || item.status === 'in_progress') && item.playUrl);
    if (!candidates.length) return null;
    const ordered = [
      ...candidates.filter(it => it.status === 'in_progress'),
      ...candidates.filter(it => it.status === 'pending'),
    ];
    for (const item of ordered) {
      const signature = `api|${item.id}|${item.playUrl}|${item.title}`;
      if (lastSig && signature === lastSig && Date.now() - lastAt < 120000) continue;
      return { ...item, signature };
    }
    return null;
  }

  function switchToNextStatusTab(statusGroup) {
    if (!statusGroup || !statusGroup.tabs.length) return false;
    const visited = new Set(readJson(sGet, KEYS.visitedStatusTabs, []));
    const active = statusGroup.tabs.find(t => t.active);
    if (active) visited.add(active.signature);
    sSet(KEYS.visitedStatusTabs, JSON.stringify([...visited]));

    const remaining = statusGroup.tabs.filter(t => !visited.has(t.signature));
    if (!remaining.length) return false;
    // Prefer 未播放 / 未学习 / 未完成 / 全部 over 学习中
    const nextTab = remaining.find(t => STATUS_PREFER_RE.test(t.label)) || remaining[0];
    tabSwitchUntil = Date.now() + (getConfig().tabSettleMs || 1200);
    show(`切换筛选栏至「${nextTab.label}」`);
    openSameTab(nextTab.el);
    return true;
  }

  function switchToNextSiblingTab(tabGroup) {
    if (!tabGroup || !tabGroup.tabs.length) return false;
    const visited = new Set(readJson(sGet, KEYS.visitedTabs, []));
    const active = tabGroup.tabs.find(t => t.active) ||
      tabGroup.tabs.find(t => t.signature === sGet(KEYS.activeTab));
    if (active) visited.add(active.signature);
    sSet(KEYS.visitedTabs, JSON.stringify([...visited]));

    const nextTab = tabGroup.tabs.find(t => !visited.has(t.signature));
    if (!nextTab) return false;

    sSet(KEYS.activeTab, nextTab.signature);
    sSet(KEYS.visitedStatusTabs, '[]');
    sSet(KEYS.retryReload, '0');
    tabSwitchUntil = Date.now() + (getConfig().tabSettleMs || 1200);
    show(`当前菜单已学完 · 切换至「${nextTab.label}」`);
    openSameTab(nextTab.el);
    return true;
  }

  site = {
    tryPlayerBigPlay,
    onToggle(active) {
      if (active) {
        sSet(KEYS.visitedTabs, '[]');
        sSet(KEYS.visitedStatusTabs, '[]');
        sSet(KEYS.retryReload, '0');
        sSet(KEYS.tokenGuard, null);
        lastKeepAliveAt = Date.now();
        initialPlayRetries = 0;
        opening = false;
      } else {
        clearTimeout(retryTimer);
        retryTimer = undefined;
      }
    },
    onPlaying(video) {
      opening = false;
      initialPlayRetries = 0;
      lastVideoTime = video.currentTime;
      lastVideoProgressAt = Date.now();
      sSet(KEYS.lastActiveUrl, location.href);
      captureTokens(false);
    },
    onTick(video) {
      if (!view && shouldShowPanelInitially()) {
        show(enabled ? '正在识别页面结构' : '就绪 · 点击开始连播');
      }
      if (!isLoginPage() && (enabled || current?.video)) {
        sSet(KEYS.lastActiveUrl, location.href);
      }
      if (enabled) {
        if (video && video.paused && !video.ended && !video.seeking) {
          if (isBackground()) {
            resumeInBackground(video);
          } else if (video.currentTime === 0 && initialPlayRetries < 5 && Date.now() - lastInitRetryAt > 1200) {
            initialPlayRetries++;
            lastInitRetryAt = Date.now();
            video.play().catch(async error => {
              if (error?.name === 'NotAllowedError' && !video.muted && enabled) {
                video.muted = true;
                try { await video.play(); return; } catch { video.muted = false; }
              }
              tryPlayerBigPlay(video);
            });
          }
        }
        maybeKeepAlive(video);
        checkVideoStall(video);
      }
    },
    enter() {
      if (opening || Date.now() < tabSwitchUntil) return;

      if (isLoginPage()) {
        const cfg = getConfig();
        if (enabled && cfg.autoTokenLogin && getTokenCache()) {
          if (restoreTokens(false)) return;
        }
        if (enabled || getTokenCache() || sGet(KEYS.catalogUrl)) {
          show(getTokenCache() ? '检测到登录页 · 可点击「Token 登录」' : '请先登录，登录后将自动继续');
        }
        return;
      }

      if (!enabled) {
        if (!view && shouldShowPanelInitially()) {
          show('已识别课程页面 · 点击开始连播');
        }
        return;
      }

      captureTokens(false);
      sSet(KEYS.lastActiveUrl, location.href);

      const { categoryGroup, statusGroup, primary: tabGroup } = findAllTabGroups();
      // If returning to an SPA catalog URL, restore the previously active category tab if not yet exhausted
      const savedTabSig = sGet(KEYS.activeTab);
      if (categoryGroup && savedTabSig) {
        const visited = new Set(readJson(sGet, KEYS.visitedTabs, []));
        const savedTab = categoryGroup.tabs.find(t => t.signature === savedTabSig);
        if (savedTab && !savedTab.active && !visited.has(savedTab.signature)) {
          tabSwitchUntil = Date.now() + (getConfig().tabSettleMs || 1200);
          show(`正在恢复菜单「${savedTab.label}」`);
          openSameTab(savedTab.el);
          return;
        }
      }

      const items = findCourseItems(document, [categoryGroup?.container, statusGroup?.container]);
      const hasDone = items.some(it => it.status === 'done');
      const hasActionablePending = items.some(it => (it.status === 'in_progress' || it.status === 'pending') && it.action);
      if (items.length > 0 && (hasActionablePending || hasDone)) {
        const pending = items.filter(it => it.status === 'in_progress' || it.status === 'pending');
        const chosen = pending.find(it => it.status === 'in_progress') || pending[0];
        if (chosen && chosen.action) {
          const sig = lessonSignature(chosen);
          const lastSig = sGet(KEYS.completedLesson);
          const lastAt = Number(sGet(KEYS.completedAt) || 0);
          if (lastSig && sig === lastSig && Date.now() - lastAt < 120000) {
            const retries = Number(sGet(KEYS.retryReload) || 0);
            if (retries < 3) {
              if (!retryTimer) {
                show(`等待平台更新进度 · 即将自动刷新 (${retries + 1}/3)`);
                retryTimer = setTimeout(() => {
                  retryTimer = undefined;
                  sSet(KEYS.retryReload, String(retries + 1));
                  if (enabled) location.reload();
                }, 6000);
              }
              return;
            }
            const alt = pending.find(it => lessonSignature(it) !== lastSig && it.action);
            if (!alt) {
              show('平台进度暂未更新 · 已暂停等待手动确认');
              return;
            }
            markOpening();
            sSet(KEYS.catalogUrl, location.href);
            sSet(KEYS.completedLesson, lessonSignature(alt));
            sSet(KEYS.retryReload, '0');
            show('正在打开下一门待学习课程');
            openSameTab(alt.action);
            return;
          }
          markOpening();
          sSet(KEYS.catalogUrl, location.href);
          if (categoryGroup) {
            const activeTab = categoryGroup.tabs.find(t => t.active);
            if (activeTab) sSet(KEYS.activeTab, activeTab.signature);
          }
          sSet(KEYS.completedLesson, sig);
          sSet(KEYS.retryReload, '0');
          show('正在打开待学习课程');
          openSameTab(chosen.action);
          return;
        }

        // Check backend JSON data for any unplayed/unfinished lesson with direct playable URL
        const backendPending = findPendingBackendLesson();
        if (backendPending) {
          markOpening();
          sSet(KEYS.catalogUrl, location.href);
          sSet(KEYS.completedLesson, backendPending.signature);
          sSet(KEYS.retryReload, '0');
          show(`根据后台数据打开未播完课程：${backendPending.title || '下一节'}`);
          location.assign(backendPending.playUrl);
          return;
        }

        // Current status filter / page has no pending items -> switch status filter (e.g. 学习中 -> 未播放), then pagination, then category (必修课 -> 选修课 -> 拓展课)!
        if (statusGroup && switchToNextStatusTab(statusGroup)) return;

        const nextPage = findPaginationNext();
        if (nextPage) {
          tabSwitchUntil = Date.now() + (getConfig().tabSettleMs || 1200);
          show('当前页已学完 · 翻到下一页');
          openSameTab(nextPage);
          return;
        }

        if (categoryGroup && switchToNextSiblingTab(categoryGroup)) return;

        show(tabGroup ? '全部菜单课程已学完' : '当前目录课程已全部学完');
        return;
      }

      // Check backend JSON first if available
      const backendPending = findPendingBackendLesson();
      if (backendPending) {
        markOpening();
        sSet(KEYS.catalogUrl, location.href);
        sSet(KEYS.completedLesson, backendPending.signature);
        sSet(KEYS.retryReload, '0');
        show(`根据后台数据打开未播放课程：${backendPending.title || '下一节'}`);
        location.assign(backendPending.playUrl);
        return;
      }

      // On portal/hub pages (e.g. /Staff) without course tabs, jump immediately!
      const entry = findPortalEntry();
      if (entry && !categoryGroup) {
        markOpening();
        show(`正在进入「${normalize(entry.value || entry.textContent)}」`);
        openSameTab(entry);
        return;
      }

      // Allow brief initial settle time for AJAX course tables to render before switching empty tabs
      if (Date.now() - pageLoadedAt < (getConfig().tabSettleMs || 1200)) {
        show('正在等待页面加载课程目录');
        return;
      }

      if (entry) {
        markOpening();
        show(`正在进入「${normalize(entry.value || entry.textContent)}」`);
        openSameTab(entry);
        return;
      }

      // Current tab is empty (e.g. "学习中" has 0 rows) -> switch status filter (e.g. to "未播放"), then next category ("选修课"/"拓展课")!
      if (statusGroup && switchToNextStatusTab(statusGroup)) return;
      if (categoryGroup && switchToNextSiblingTab(categoryGroup)) return;

      if (categoryGroup) {
        show('全部菜单课程已学完');
        return;
      }

      show('等待课程目录或播放器');
    },
    finish(video) {
      // 1. Check for inline playlist / chapter list on the same page
      const inlineNext = findInlineNextLesson(video);
      if (inlineNext) {
        sSet(KEYS.completedLesson, lessonSignature(inlineNext));
        sSet(KEYS.completedAt, String(Date.now()));
        show('本节已播完 · 打开目录中下一节');
        openSameTab(inlineNext.action);
        return true;
      }

      // 2. Check if there is a sibling tab right on the same page with more courses
      const tabGroup = findSiblingTabGroup();
      if (tabGroup && !sGet(KEYS.catalogUrl) && switchToNextSiblingTab(tabGroup)) {
        return true;
      }

      // 3. Return to saved catalog URL or click visible "返回目录" button
      const catalogUrl = sGet(KEYS.catalogUrl);
      const returnBtn = findReturnToCatalogControl();
      if (!catalogUrl && !returnBtn) return false;
      if (pendingFinish) return true;
      pendingFinish = true;
      const playerUrl = location.href;
      sSet(KEYS.completedAt, String(Date.now()));
      show('已播完 · 等待平台保存进度后返回目录');
      setTimeout(() => {
        pendingFinish = false;
        if (!enabled || location.href !== playerUrl) return;
        if (catalogUrl && catalogUrl !== location.href) {
          location.assign(catalogUrl);
        } else if (returnBtn) {
          openSameTab(returnBtn);
        }
      }, getConfig().finishDelayMs || 4000);
      return true;
    },
    onPause(video) {
      return {
        detach() {},
        resume() {
          if (!enabled || !video.paused || video.ended || video.seeking) return;
          if (!isBackground()) return;
          resumeInBackground(video);
        },
      };
    },
    panelApi: {
      getConfig,
      saveConfig,
      getTokenCount() {
        return getTokenCache()?.count || 0;
      },
      getTokenSummary() {
        const cache = getTokenCache();
        if (!cache) return '未缓存';
        return `已缓存 ${cache.count} 项`;
      },
      captureNow() {
        const count = captureTokens(true);
        show(count ? `已缓存当前站点 ${count} 项 Token` : '当前页面未检测到可读取的 Token/Cookie');
        return count;
      },
      loginWithToken(rawInput) {
        if (rawInput && rawInput.trim()) {
          const applied = applyTokenInput(rawInput);
          if (!applied) {
            show('Token 格式无法识别');
            return false;
          }
        }
        if (!getTokenCache()) {
          show('尚无缓存 Token · 请先登录后缓存或粘贴 Token');
          return false;
        }
        return restoreTokens(true);
      },
    },
  };

  playerRoots = video => {
    const roots = [];
    let container = video;
    while (container) {
      const root = container.getRootNode();
      roots.push(root);
      container = root.host || root.defaultView?.frameElement;
    }
    return roots;
  };

  // Open player shadow roots and same-origin frame documents share the top-level controls.
  discover = root => {
    const videos = [];
    for (const element of root.querySelectorAll('*')) {
      if (element.localName === 'video') videos.push(element);
      if (element.shadowRoot) videos.push(...discover(element.shadowRoot));
      if (element.localName === 'iframe' && element.contentDocument && visible(element)) {
        videos.push(...discover(element.contentDocument));
      }
    }
    return videos;
  };

  enhancedView = (toggle, api) => {
    const host = document.createElement('div');
    host.lang = 'zh-Hans';
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial !important;
        position: fixed !important;
        inset: auto 16px 16px auto !important;
        z-index: 2147483647 !important;
      }
      .panel {
        --surface: oklch(0.99 0.004 167);
        --foreground: oklch(0.25 0.025 173);
        --muted: oklch(0.46 0.031 173);
        --accent: oklch(0.49 0.105 171);
        --accent-foreground: white;
        --border: oklch(0.87 0.021 169);
        --default: oklch(0.94 0.016 169);
        box-sizing: border-box;
        width: min(264px, calc(100vw - 32px));
        color: var(--foreground);
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 16px;
        padding: 12px 14px;
        box-shadow: 0 4px 20px rgb(0 0 0 / 12%);
        font: 400 12px/1.5 "Microsoft YaHei UI", "Noto Sans SC", "PingFang SC", sans-serif;
        line-break: strict;
        text-align: start;
      }
      @media (prefers-color-scheme: dark) {
        .panel {
          --surface: oklch(0.24 0.022 169);
          --foreground: oklch(0.96 0.012 169);
          --muted: oklch(0.79 0.024 169);
          --accent: oklch(0.81 0.114 169);
          --accent-foreground: oklch(0.23 0.039 171);
          --border: oklch(0.39 0.035 169);
          --default: oklch(0.32 0.026 169);
        }
      }
      .bar { display: flex; align-items: center; gap: 6px; }
      .status {
        margin: 8px 0 0;
        color: var(--muted);
        font-size: 12px;
        line-height: 1.45;
      }
      button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        border: 0;
        border-radius: 10px;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        flex-shrink: 0;
      }
      .primary-btn {
        height: 34px;
        padding: 0 12px;
        background: var(--accent);
        color: var(--accent-foreground);
      }
      .primary-btn[aria-pressed="true"] { background: var(--default); color: var(--foreground); }
      .primary-btn svg { width: 15px; height: 15px; }
      .icon-btn {
        width: 30px;
        height: 30px;
        padding: 0;
        border-radius: 8px;
        color: var(--foreground);
        background: transparent;
      }
      .action-btn {
        flex: 1;
        height: 30px;
        padding: 0 8px;
        border-radius: 8px;
        font-size: 12px;
        font-weight: 500;
        background: var(--default);
        color: var(--foreground);
      }
      .icon-btn svg, .action-btn svg { width: 15px; height: 15px; color: currentColor; }
      button:hover { box-shadow: inset 0 0 0 1px currentColor; }
      button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .spacer { flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; font-weight: 600; font-size: 13px; }
      .spacer svg { width: 16px; height: 16px; color: var(--accent); flex-shrink: 0; }
      .collapse[aria-expanded="false"] svg { transform: rotate(180deg); }
      .panel:has(.collapse[aria-expanded="false"]) { width: auto; padding: 6px 8px; }
      .panel:has(.collapse[aria-expanded="false"]) .spacer { display: none; }
      .details[hidden], .settings[hidden] { display: none; }
      .settings {
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--border);
        display: grid;
        gap: 8px;
      }
      .row { display: flex; align-items: center; gap: 6px; }
      .row svg { width: 14px; height: 14px; color: var(--muted); flex-shrink: 0; }
      .lbl { font-size: 12px; color: var(--muted); white-space: nowrap; }
      select, input[type="text"] {
        box-sizing: border-box;
        height: 28px;
        padding: 2px 6px;
        border: 1px solid var(--border);
        border-radius: 8px;
        background: var(--surface);
        color: var(--foreground);
        font: inherit;
        font-size: 12px;
      }
      input[type="text"] { flex: 1; min-width: 0; }
      .check { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); cursor: pointer; white-space: nowrap; }
      .check input { margin: 0; accent-color: var(--accent); }
      .badge {
        min-width: 20px;
        height: 20px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--default);
        color: var(--muted);
        font-size: 11px;
        font-weight: 600;
        display: inline-grid;
        place-items: center;
      }
    `;
    const makeSvg = (d, filled = false) => {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', filled ? 'currentColor' : 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.75');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
      return svg;
    };

    const PLAY_D = 'M7 5.5 19 12 7 18.5z';
    const STOP_D = 'M6.5 6.5h11v11h-11z';

    const panel = document.createElement('section');
    panel.className = 'panel';
    panel.setAttribute('aria-label', '视频连播');

    const bar = document.createElement('div');
    bar.className = 'bar';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'primary-btn';
    button.setAttribute('aria-label', '开始连播');
    button.title = '开始连播';
    const playIcon = makeSvg(PLAY_D, true);
    const playText = document.createElement('span');
    playText.textContent = '开始连播';
    button.append(playIcon, playText);
    button.addEventListener('click', toggle);

    const brand = document.createElement('div');
    brand.className = 'spacer';
    brand.append(makeSvg('M5 5.5 15 12 5 18.5z M19 5v14'), '连播');

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'icon-btn';
    settingsBtn.setAttribute('aria-label', '保活与 Token 设置');
    settingsBtn.title = '保活与 Token 设置';
    settingsBtn.setAttribute('aria-expanded', 'false');
    settingsBtn.append(makeSvg('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.5-2-3.4-2.3.9a7.4 7.4 0 0 0-2.2-1.3L14.4 3h-4.8l-.4 2.4a7.4 7.4 0 0 0-2.2 1.3l-2.3-.9-2 3.4 2 1.5a7.4 7.4 0 0 0 0 2.6l-2 1.5 2 3.4 2.3-.9a7.4 7.4 0 0 0 2.2 1.3l.4 2.4h4.8l.4-2.4a7.4 7.4 0 0 0 2.2-1.3l2.3.9 2-3.4-2-1.5c.1-.4.1-.9.1-1.3Z'));

    const collapse = document.createElement('button');
    collapse.type = 'button';
    collapse.className = 'icon-btn collapse';
    collapse.setAttribute('aria-label', '收起连播面板');
    collapse.title = '收起连播面板';
    collapse.setAttribute('aria-expanded', 'true');
    collapse.append(makeSvg('m6 9 6 6 6-6'));

    bar.append(button, brand, settingsBtn, collapse);

    const status = document.createElement('p');
    status.className = 'status';
    status.setAttribute('role', 'status');

    const settings = document.createElement('div');
    settings.className = 'settings';
    settings.hidden = true;

    const cfg = api?.getConfig?.() || DEFAULT_CONFIG;

    const refreshRow = document.createElement('div');
    refreshRow.className = 'row';
    const clockSvg = makeSvg('M12 7v5l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z');
    const refreshLbl = document.createElement('span');
    refreshLbl.className = 'lbl';
    refreshLbl.textContent = '保活刷新';
    const refreshSelect = document.createElement('select');
    refreshSelect.setAttribute('aria-label', '定时保活刷新间隔');
    refreshSelect.title = '定时保活刷新间隔';
    for (const [val, text] of [['0', '关闭'], ['5', '5 分钟'], ['10', '10 分钟'], ['15', '15 分钟'], ['30', '30 分钟']]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = text;
      refreshSelect.append(opt);
    }
    refreshSelect.value = String(cfg.keepAliveMinutes ?? 10);
    refreshSelect.addEventListener('change', () => {
      api?.saveConfig?.({ keepAliveMinutes: Number(refreshSelect.value) });
    });
    refreshRow.append(clockSvg, refreshLbl, refreshSelect);

    const toggleRow = document.createElement('div');
    toggleRow.className = 'row';
    const autoStartLabel = document.createElement('label');
    autoStartLabel.className = 'check';
    autoStartLabel.title = '打开当前站点时自动启动连播';
    const autoStartCheck = document.createElement('input');
    autoStartCheck.type = 'checkbox';
    autoStartCheck.checked = Boolean(cfg.autoStart);
    autoStartCheck.addEventListener('change', () => {
      api?.saveConfig?.({ autoStart: autoStartCheck.checked });
    });
    autoStartLabel.append(autoStartCheck, '自动启动');

    const autoLoginLabel = document.createElement('label');
    autoLoginLabel.className = 'check';
    autoLoginLabel.title = '超时掉线时自动用缓存 Token 登录';
    const autoLoginCheck = document.createElement('input');
    autoLoginCheck.type = 'checkbox';
    autoLoginCheck.checked = cfg.autoTokenLogin !== false;
    autoLoginCheck.addEventListener('change', () => {
      api?.saveConfig?.({ autoTokenLogin: autoLoginCheck.checked });
    });
    autoLoginLabel.append(autoLoginCheck, '掉线自动重登');
    toggleRow.append(autoStartLabel, autoLoginLabel);

    const tokenRow = document.createElement('div');
    tokenRow.className = 'row';
    const keySvg = makeSvg('M15 7a4 4 0 1 0-3.8 5.2L4 19.4V21h3v-2h2v-2h2l1.8-1.8A4 4 0 0 0 15 7Z');
    const tokenInput = document.createElement('input');
    tokenInput.type = 'text';
    tokenInput.placeholder = '粘贴 Token / Cookie / JSON';
    tokenInput.setAttribute('aria-label', '手动输入 Token');
    tokenInput.title = '粘贴 Token / Cookie / JSON（留空用已缓存）';

    const tokenBadge = document.createElement('span');
    tokenBadge.className = 'badge';
    tokenBadge.title = '已缓存 Token 项数';
    tokenRow.append(keySvg, tokenInput, tokenBadge);

    const tokenBtnsRow = document.createElement('div');
    tokenBtnsRow.className = 'row';
    const cacheBtn = document.createElement('button');
    cacheBtn.type = 'button';
    cacheBtn.className = 'action-btn';
    cacheBtn.setAttribute('aria-label', '缓存当前 Token');
    cacheBtn.title = '缓存当前 Token';
    cacheBtn.append(makeSvg('M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z M17 21v-8H7v8 M7 3v5h8'), '缓存Token');
    cacheBtn.addEventListener('click', () => {
      api?.captureNow?.();
      updateBadge();
    });

    const loginBtn = document.createElement('button');
    loginBtn.type = 'button';
    loginBtn.className = 'action-btn';
    loginBtn.setAttribute('aria-label', 'Token 登录');
    loginBtn.title = '使用缓存或输入的 Token 登录';
    loginBtn.append(makeSvg('M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4 M10 17l5-5-5-5 M15 12H3'), 'Token登录');
    loginBtn.addEventListener('click', () => {
      api?.loginWithToken?.(tokenInput.value);
      updateBadge();
    });

    tokenBtnsRow.append(cacheBtn, loginBtn);
    settings.append(refreshRow, toggleRow, tokenRow, tokenBtnsRow);

    const details = document.createElement('div');
    details.className = 'details';
    details.append(status, settings);

    function updateBadge() {
      const count = api?.getTokenCount?.() || 0;
      tokenBadge.textContent = String(count);
      tokenBadge.title = `Token 缓存：${api?.getTokenSummary?.() || '未缓存'}`;
    }

    settingsBtn.addEventListener('click', () => {
      if (details.hidden) {
        details.hidden = false;
        collapse.setAttribute('aria-expanded', 'true');
        collapse.setAttribute('aria-label', '收起连播面板');
        collapse.title = '收起连播面板';
      }
      settings.hidden = !settings.hidden;
      settingsBtn.setAttribute('aria-expanded', String(!settings.hidden));
      updateBadge();
    });

    collapse.addEventListener('click', () => {
      details.hidden = !details.hidden;
      collapse.setAttribute('aria-expanded', String(!details.hidden));
      const label = details.hidden ? '展开连播面板' : '收起连播面板';
      collapse.setAttribute('aria-label', label);
      collapse.title = label;
    });

    panel.append(bar, details);
    root.append(style, panel);
    document.body.append(host);
    return { update(active, message) {
      status.textContent = message;
      status.title = message;
      const label = active ? '停止连播' : '开始连播';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.setAttribute('aria-pressed', String(active));
      playIcon.firstElementChild.setAttribute('d', active ? STOP_D : PLAY_D);
      playText.textContent = label;
      if (!settings.hidden) updateBadge();
    } };
  };
  // END OPTIONAL

  function boot() {
    scan();
    setInterval(scan, 750);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
