// ==UserScript==
// @name         VedioFaster 视频连播
// @namespace    https://github.com/Simple53/VedioFaster
// @version      0.0.1
// @description  播完当前网页视频后，使用页面提供的下一集入口继续播放
// @match        *://*/*
// @noframes
// @run-at       document-idle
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
  let timer;
  const source = video => video.currentSrc || video.src || video.srcObject;
  const visible = element => element.getClientRects().length > 0 &&
    element.ownerDocument.defaultView.getComputedStyle(element).visibility === 'visible';

  function nextControl(root) {
    const nextLabel = /^(?:下一集|下一节|下一课|下一讲|下一个视频|下一节课|next (?:episode|lesson|video|lecture))$/i;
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
    view ??= (enhancedView || basicView)(toggle);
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
    entry.video.play().catch(() => {
      if (enabled && current === entry) show('请点击播放器上的播放按钮');
    });
  }

  function scan(startPlayback = true) {
    const videos = (discover || (root => [...root.querySelectorAll('video')]))(document)
      .filter(video => source(video) && visible(video));
    const video = videos.find(item => !item.paused && !item.ended) ||
      (videos.includes(current?.video) ? current.video : videos[0]);
    if (video === current?.video && (!video || source(video) === current.source)) {
      if (!video && showOnPage?.() && !view) show('请先打开课程播放器');
      return;
    }
    clearTimeout(timer);
    timer = undefined;
    current?.detach();
    current = undefined;
    if (!video) {
      show('等待课程播放器');
      return;
    }
    const entry = { video, source: source(video), attempted: false };
    const playing = () => {
      if (enabled) show('播放中 · 播完后查找下一集');
    };
    const ended = () => {
      if (!enabled || !video.ended || timer) return;
      const url = location.href;
      timer = setTimeout(() => {
        timer = undefined;
        scan();
        if (!enabled || current !== entry || location.href !== url || !video.ended) return;
        const next = findNext(video);
        show(next ? '正在打开下一集' : '已播完 · 请手动选择下一集');
        next?.click();
      }, 800);
    };
    entry.detach = () => {
      video.removeEventListener('playing', playing);
      video.removeEventListener('ended', ended);
    };
    current = entry;
    video.addEventListener('playing', playing);
    video.addEventListener('ended', ended);
    show(enabled ? '连播已开启' : '播放结束后打开下一集');
    if (startPlayback) play(entry);
  }

  function toggle() {
    enabled = !enabled;
    try { sessionStorage.setItem(key, String(enabled)); } catch { /* Keep current tab state. */ }
    clearTimeout(timer);
    timer = undefined;
    scan(false);
    show(enabled ? (current ? '连播已开启' : '等待课程播放器') : '连播已停止');
    if (enabled && current) {
      current.attempted = false;
      play(current);
    }
  }

  let discover;
  let playerRoots;
  let showOnPage;
  let enhancedView;

  // BEGIN OPTIONAL
  showOnPage = () => location.hostname === 'kwstudy.neea.edu.cn' &&
    location.pathname.toLowerCase().startsWith('/staff/');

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

  enhancedView = toggle => {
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
        padding: 16px;
        box-shadow: 0 4px 20px rgb(0 0 0 / 12%);
        font: 400 13px/1.6 "Microsoft YaHei UI", "Noto Sans SC", "PingFang SC", sans-serif;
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
      header { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; }
      svg { width: 20px; height: 20px; color: var(--accent); }
      p { margin: 8px 0 12px; color: var(--muted); }
      button {
        width: 100%;
        min-height: 44px;
        padding: 8px 12px;
        border: 0;
        border-radius: 12px;
        background: var(--accent);
        color: var(--accent-foreground);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
      }
      button[aria-pressed="true"] { background: var(--default); color: var(--foreground); }
      button:hover { box-shadow: inset 0 0 0 1px currentColor; }
      button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .collapse {
        display: grid;
        place-items: center;
        margin-inline-start: auto;
        width: 32px;
        min-height: 32px;
        padding: 0;
        border-radius: 8px;
        color: var(--foreground);
        background: transparent;
      }
      .collapse svg { width: 16px; height: 16px; color: currentColor; }
      .collapse[aria-expanded="false"] svg { transform: rotate(180deg); }
      .panel:has([aria-expanded="false"]) { width: auto; padding: 8px 12px; }
    `;
    const panel = document.createElement('section');
    panel.className = 'panel';
    panel.setAttribute('aria-label', '视频连播');
    const header = document.createElement('header');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const icon = document.createElementNS(svg.namespaceURI, 'path');
    icon.setAttribute('d', 'M5 5.5 15 12 5 18.5z M19 5v14');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '1.75');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    svg.append(icon);
    header.append(svg, '视频连播');
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener('click', toggle);
    const controls = document.createElement('div');
    controls.append(status, button);
    const collapse = button.cloneNode(false);
    collapse.className = 'collapse';
    collapse.setAttribute('aria-label', '收起连播面板');
    collapse.setAttribute('aria-expanded', 'true');
    const caret = svg.cloneNode(true);
    caret.firstElementChild.setAttribute('d', 'm6 9 6 6 6-6');
    collapse.append(caret);
    collapse.addEventListener('click', () => {
      controls.hidden = !controls.hidden;
      collapse.setAttribute('aria-expanded', String(!controls.hidden));
      collapse.setAttribute('aria-label', controls.hidden ? '展开连播面板' : '收起连播面板');
    });
    header.append(collapse);
    panel.append(header, controls);
    root.append(style, panel);
    document.body.append(host);
    return { update(active, message) {
      status.textContent = message;
      button.textContent = active ? '停止连播' : '开始连播';
      button.setAttribute('aria-pressed', String(active));
    } };
  };
  // END OPTIONAL

  scan();
  setInterval(scan, 750);
})();
