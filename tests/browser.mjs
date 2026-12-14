import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

function wave(milliseconds) {
  const samples = milliseconds * 8;
  const bytes = Buffer.alloc(44 + samples, 128);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(8000, 28);
  bytes.writeUInt16LE(1, 32);
  bytes.writeUInt16LE(8, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(samples, 40);
  return `data:audio/wav;base64,${bytes.toString('base64')}`;
}

export async function run(browser) {
  const source = await readFile(new URL('../vediofaster.user.js', import.meta.url), 'utf8');
  const basic = source.replace(/  \/\/ BEGIN OPTIONAL[\s\S]*?  \/\/ END OPTIONAL\r?\n/, '');
  const lines = value => value.trimEnd().split(/\r?\n/).length;
  assert.ok(lines(basic) * 2 <= lines(source));
  // Ensure no hardcoded third-party training domain remains
  assert.equal(source.includes('kwstudy.neea.edu.cn'), false, 'Should not hardcode any target website hostname');

  const short = wave(240);
  const long = wave(3800);
  const video = url => `<video muted controls width="240" height="120" src="${url}"></video>`;
  const host = 'https://video-fixture.test';
  const reports = [];

  async function fixture(script, html, test, { origin = host, path = '/', pages = {}, onRequest } = {}) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.route(`${origin}/**`, route => {
        onRequest?.(route.request());
        const reqUrl = new URL(route.request().url());
        const body = pages[reqUrl.pathname] ?? html;
        const resolved = typeof body === 'function' ? body(reqUrl) : body;
        if (reqUrl.pathname.startsWith('/api/')) {
          route.fulfill({ contentType: 'application/json; charset=utf-8', body: resolved });
          return;
        }
        route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: '<meta name="viewport" content="width=device-width, initial-scale=1">' + resolved,
        });
      });
      await page.addInitScript({
        content: `if (window === window.top) {\n${script}\n}`,
      });
      await page.goto(origin + path);
      await test(page);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }

  for (const [label, script] of [['完整', source], ['精简', basic]]) {
    await fixture(script, `${video(short)}<button id="next">下一集</button>
      <script>
        document.querySelector('#next').onclick = () => {
          history.pushState(null, '', '/second');
          document.querySelector('video').src = ${JSON.stringify(long)};
        };
      </script>`, async page => {
      const start = page.getByRole('button', { name: '开始连播' });
      await start.waitFor();
      assert.equal(await page.locator('video').evaluate(element => element.paused), true);
      await start.click();
      await page.waitForURL('**/second');
      await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
      await page.locator('video').evaluate(element => element.pause());
      await page.waitForTimeout(900);
      assert.equal(await page.locator('video').evaluate(element => element.paused), true);
      await page.getByRole('button', { name: '停止连播' }).click();
      await start.waitFor();
    });
    reports.push(`${label}版：原生 ended、同一视频节点换源、手动暂停、关闭连播`);

    await fixture(script, `${video(short)}<a rel="next" href="/two">继续</a>`, async page => {
      await page.getByRole('button', { name: '开始连播' }).click();
      await page.waitForURL('**/two');
      await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
      await page.getByRole('button', { name: '停止连播' }).waitFor();
    }, { pages: { '/two': video(long) } });
    reports.push(`${label}版：同源跨页连播及会话状态恢复`);
  }

  await fixture(source, `${video(short)}
    <button onclick="window.clicked = true">下一节</button>
    <button onclick="window.clicked = true">Next lesson</button>`, async page => {
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.getByText('已播完 · 请手动选择下一集', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => Boolean(window.clicked)), false);
  });
  reports.push('多个候选入口时保留手动选择');

  await fixture(source, `<div id="player"></div><button onclick="window.clicked = true">下一课</button>
    <script>
      setTimeout(() => {
        document.querySelector('#player').attachShadow({mode:'open'}).innerHTML =
          ${JSON.stringify(video(short))};
      }, 400);
    </script>`, async page => {
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.waitForFunction(() => window.clicked === true);
  });
  reports.push('动态挂载的开放 Shadow DOM 与外部下一课按钮');

  await fixture(source, '<iframe src="/player"></iframe><button onclick="window.clicked = true">Next video</button>',
    async page => {
      await page.getByRole('button', { name: '开始连播' }).click();
      await page.waitForFunction(() => window.clicked === true);
    }, { pages: { '/player': video(short) } });
  reports.push('同源 iframe 及父页面下一集按钮');

  // 1. Universal multi-tab course catalog (必修课 -> 选修课 -> 拓展课 -> 全部学完) on a generic domain
  await fixture(source, '', async page => {
    await page.evaluate(() => {
      localStorage.setItem('VedioFaster.config', JSON.stringify({
        keepAliveMinutes: 10,
        autoTokenLogin: true,
        finishDelayMs: 300,
        tabSettleMs: 300,
      }));
    });
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.waitForURL(url => url.pathname === '/watch' && url.searchParams.get('id') === 'req-1');
    await page.waitForURL(url => url.pathname === '/watch' && url.searchParams.get('id') === 'elec-1');
    await page.waitForURL(url => url.pathname === '/watch' && url.searchParams.get('id') === 'ext-1');
    await page.getByText('全部菜单课程已学完', { exact: true }).waitFor({ timeout: 15000 });
    assert.equal(page.context().pages().length, 1);
  }, {
    origin: 'https://course-platform.test',
    path: '/portal',
    pages: {
      '/portal': '<button onclick="location.href=\'/training\'">进行中</button>',
      '/training': '<button onclick="window.open(\'/catalog\')">进入学习</button>',
      '/catalog': `
        <div role="tablist">
          <button role="tab" id="tab-req" aria-selected="true" onclick="showTab('req')">必修课</button>
          <button role="tab" id="tab-elec" aria-selected="false" onclick="showTab('elec')">选修课</button>
          <button role="tab" id="tab-ext" aria-selected="false" onclick="showTab('ext')">拓展课</button>
        </div>
        <table id="list"><tbody></tbody></table>
        <script>
          const done = JSON.parse(sessionStorage.getItem('doneLessons') || '[]');
          const data = {
            req: [
              { id: 'req-0', title: '必修导学', status: '已完成' },
              { id: 'req-1', title: '必修第一讲', status: done.includes('req-1') ? '已完成' : '学习中' },
            ],
            elec: [
              { id: 'elec-1', title: '选修专题课', status: done.includes('elec-1') ? '已完成' : '未学习' },
            ],
            ext: [
              { id: 'ext-1', title: '拓展前沿课', status: done.includes('ext-1') ? '已完成' : '未学习' },
            ],
          };
          window.showTab = function(key) {
            for (const k of ['req', 'elec', 'ext']) {
              document.getElementById('tab-' + k).setAttribute('aria-selected', String(k === key));
            }
            const tbody = document.querySelector('#list tbody');
            tbody.innerHTML = data[key].map(item =>
              '<tr id="row-' + item.id + '"><td>' + item.title + '</td><td>' + item.status + '</td>' +
              '<td><button onclick="window.open(\\'/watch?id=' + item.id + '\\')">学习</button></td></tr>'
            ).join('');
          };
          showTab('req');
        </script>`,
      '/watch': `<main></main><script>
        const id = new URLSearchParams(location.search).get('id');
        document.querySelector('main').innerHTML = ${JSON.stringify(video(short))};
        document.querySelector('video').addEventListener('ended', () => {
          const done = JSON.parse(sessionStorage.getItem('doneLessons') || '[]');
          if (!done.includes(id)) done.push(id);
          sessionStorage.setItem('doneLessons', JSON.stringify(done));
        });
      </script>`,
    },
  });
  reports.push('通用多菜单连播：自动依次切换必修课、选修课、拓展课直至全部学完');

  // 2. Card-grid layout + URL-based sibling navigation tabs on another generic domain
  await fixture(source, '', async page => {
    await page.evaluate(() => {
      localStorage.setItem('VedioFaster.config', JSON.stringify({
        keepAliveMinutes: 10,
        autoTokenLogin: true,
        finishDelayMs: 300,
        tabSettleMs: 300,
      }));
    });
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.waitForURL('**/play/elec-2');
    await page.getByText('全部菜单课程已学完', { exact: true }).waitFor({ timeout: 15000 });
  }, {
    origin: 'https://mooc-example.test',
    path: '/required',
    pages: {
      '/required': `
        <nav class="course-nav">
          <a href="/required" class="active">必修课程</a>
          <a href="/elective">选修课程</a>
        </nav>
        <div class="course-card"><h3>必修A</h3><span>100%</span><a href="/play/req-a">开始学习</a></div>`,
      '/elective': `
        <nav class="course-nav">
          <a href="/required">必修课程</a>
          <a href="/elective" class="active">选修课程</a>
        </nav>
        <div id="cards"></div>
        <script>
          const pct = sessionStorage.getItem('elec2Done') ? '100%' : '35%';
          document.getElementById('cards').innerHTML =
            '<div class="course-card"><h3>选修B</h3><span>' + pct + '</span><a href="/play/elec-2">继续学习</a></div>';
        </script>`,
      '/play/elec-2': `${video(short)}<script>
        document.querySelector('video').addEventListener('ended', () => {
          sessionStorage.setItem('elec2Done', '1');
        });
      </script>`,
    },
  });
  reports.push('通用卡片布局与链接式并列菜单：基于百分比进度跨页切换选修课并学完');

  // 3. Keep-alive background ping during playback (prevents session timeout without interrupting video)
  let keepAlivePings = 0;
  await fixture(source, video(long), async page => {
    await page.evaluate(() => {
      localStorage.setItem('VedioFaster.config', JSON.stringify({
        keepAliveMinutes: 10,
        keepAliveMs: 450,
        autoTokenLogin: true,
      }));
    });
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
    await page.waitForTimeout(1100);
    assert.ok(keepAlivePings >= 1, 'Expected at least 1 keep-alive ping during playback');
    assert.equal(await page.locator('video').evaluate(v => !v.paused && v.currentTime > 0), true);
  }, {
    origin: 'https://keepalive-fixture.test',
    path: '/player',
    onRequest(req) {
      if (req.resourceType() === 'fetch') keepAlivePings++;
    },
  });
  reports.push('定时保活刷新：视频播放期间后台静默保活不中断播放');

  // 4. Browser-cached Token automatic login after session timeout redirect
  await fixture(source, '', async page => {
    await page.evaluate(() => {
      localStorage.setItem('VedioFaster.config', JSON.stringify({
        keepAliveMinutes: 10,
        autoTokenLogin: true,
        finishDelayMs: 300,
        tabSettleMs: 300,
      }));
      localStorage.setItem('access_token', 'cached-jwt-token-xyz');
      document.cookie = 'session_sid=sid-999; path=/';
    });
    await page.goto('https://token-school.test/catalog');
    // Start automation on catalog so token is cached and lastActiveUrl is recorded
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.waitForURL('**/play-token');
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
    // Simulate session timeout: clear auth token & cookie and redirect to login page
    await page.evaluate(() => {
      localStorage.removeItem('access_token');
      document.cookie = 'session_sid=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
      location.assign('/login');
    });
    // Wait until /login is visited and then restored back to /play-token
    await page.waitForURL('**/login', { timeout: 10000 });
    await page.waitForURL('**/play-token', { timeout: 10000 });
    await page.waitForLoadState('domcontentloaded');
    const restoredToken = await page.evaluate(() => localStorage.getItem('access_token'));
    const restoredCookie = await page.evaluate(() => document.cookie);
    assert.equal(restoredToken, 'cached-jwt-token-xyz');
    assert.ok(restoredCookie.includes('session_sid=sid-999'));
  }, {
    origin: 'https://token-school.test',
    path: '/login',
    pages: {
      '/catalog': `
        <script>
          if (!localStorage.getItem('access_token')) location.replace('/login');
        </script>
        <table><tbody>
          <tr><td>课程一</td><td>未学习</td><td><a href="/play-token">学习</a></td></tr>
        </tbody></table>`,
      '/play-token': `
        <script>
          if (!localStorage.getItem('access_token')) location.replace('/login');
        </script>
        ${video(long)}`,
      '/login': `
        <h1>用户登录</h1>
        <form><input type="text" name="user"><input type="password" name="pass"><button type="submit">登录</button></form>`,
    },
  });
  reports.push('浏览器缓存 Token 登录：超时跳转登录页后自动恢复缓存 Token 并返回续播');

  // 5. /Staff portal auto-jump + vertical custom-div sidebar menu (考核内容: 必修课/选修课/拓展课, style-only active state)
  await fixture(source, '', async page => {
    await page.evaluate(() => {
      localStorage.setItem('VedioFaster.config', JSON.stringify({
        keepAliveMinutes: 10,
        autoTokenLogin: true,
        autoStart: true,
        finishDelayMs: 300,
        tabSettleMs: 300,
      }));
    });
    // Reload /Staff with autoStart enabled -> should automatically jump through /Staff -> /Staff/DetailsTraining -> catalog -> play all 3 sidebar categories!
    await page.goto('https://portal-staff.test/Staff');
    await page.waitForURL(url => url.pathname === '/Staff/ShowVideo' && url.searchParams.get('id') === 'elec-1', { timeout: 15000 });
    await page.waitForURL(url => url.pathname === '/Staff/ShowVideo' && url.searchParams.get('id') === 'ext-1', { timeout: 15000 });
    await page.getByText('全部菜单课程已学完', { exact: true }).waitFor({ timeout: 15000 });
    // Verify SVG icon controls exist in panel
    await page.getByRole('button', { name: '保活与 Token 设置' }).click();
    await page.getByRole('button', { name: '缓存当前 Token' }).waitFor();
    await page.getByRole('button', { name: 'Token 登录' }).waitFor();
  }, {
    origin: 'https://portal-staff.test',
    path: '/Staff',
    pages: {
      '/Staff': `
        <div class="card">
          <span>2026年度培训</span>
          <button onclick="location.href='/Staff/DetailsTraining'">进行中</button>
        </div>`,
      '/Staff/DetailsTraining': `
        <button onclick="window.open('/Staff/DetailStaffProgress')">进入学习</button>`,
      '/Staff/DetailStaffProgress': `
        <div style="display:flex;gap:16px">
          <div class="left-panel">
            <h3>考核内容</h3>
            <div id="m-req" onclick="pick('req')" style="padding:10px;background:#5476ce;color:#fff">必修课</div>
            <div id="m-elec" onclick="pick('elec')" style="padding:10px;background:#fff;color:#5476ce">选修课</div>
            <div id="m-ext" onclick="pick('ext')" style="padding:10px;background:#fff;color:#5476ce">拓展课</div>
          </div>
          <table><tbody id="rows"></tbody></table>
        </div>
        <script>
          const done = JSON.parse(sessionStorage.getItem('staffDone') || '[]');
          const cats = {
            req: [{ id: 'req-1', title: '必修课程1', status: '已完成' }],
            elec: [{ id: 'elec-1', title: '选修课程1', status: done.includes('elec-1') ? '已完成' : '未学习' }],
            ext: [{ id: 'ext-1', title: '拓展课程1', status: done.includes('ext-1') ? '已完成' : '未学习' }],
          };
          window.pick = function(key) {
            for (const k of ['req', 'elec', 'ext']) {
              const el = document.getElementById('m-' + k);
              el.style.background = k === key ? '#5476ce' : '#fff';
              el.style.color = k === key ? '#fff' : '#5476ce';
            }
            document.getElementById('rows').innerHTML = cats[key].map(it =>
              '<tr><td>' + it.title + '</td><td>' + it.status + '</td><td><button onclick="window.open(\\'/Staff/ShowVideo?id=' + it.id + '\\')">学习</button></td></tr>'
            ).join('');
          };
          pick('req');
        </script>`,
      '/Staff/ShowVideo': `<main></main><script>
        const id = new URLSearchParams(location.search).get('id');
        document.querySelector('main').innerHTML = ${JSON.stringify(video(short))};
        document.querySelector('video').addEventListener('ended', () => {
          const done = JSON.parse(sessionStorage.getItem('staffDone') || '[]');
          if (!done.includes(id)) done.push(id);
          sessionStorage.setItem('staffDone', JSON.stringify(done));
        });
      </script>`,
    },
  });
  reports.push('Staff 入口自动跳转 + 竖排 div 考核内容菜单（必修/选修/拓展）样式态识别与 SVG 面板交互');

  // 6. Backend API data discovery (未播放/未放完 from fetch JSON, no "学习中" in DOM)
  await fixture(source, '', async page => {
    await page.evaluate(() => {
      localStorage.setItem('VedioFaster.config', JSON.stringify({
        keepAliveMinutes: 10,
        autoTokenLogin: true,
        finishDelayMs: 300,
        tabSettleMs: 300,
      }));
    });
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.waitForURL(url => url.pathname === '/play-api' && url.searchParams.get('id') === 'unplayed-1', { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
  }, {
    origin: 'https://api-school.test',
    path: '/list',
    pages: {
      '/list': `
        <div role="tablist">
          <button role="tab" aria-selected="true">学习中</button>
          <button role="tab" aria-selected="false">未播放</button>
          <button role="tab" aria-selected="false">已完成</button>
        </div>
        <ul id="courses"></ul>
        <script>
          setTimeout(() => fetch('/api/courses').then(r => r.json()).then(data => {
            document.getElementById('courses').innerHTML = data.rows.map(r =>
              '<li data-id="' + r.id + '"><span>' + r.courseName + '</span><a href="' + r.playUrl + '">播放</a></li>'
            ).join('');
          }), 100);
        </script>`,
      '/api/courses': () => JSON.stringify({
        rows: [
          { id: 'done-1', courseName: '已播完视频', progress: 100, playUrl: '/play-api?id=done-1' },
          { id: 'unplayed-1', courseName: '未播放视频一', progress: 0, status: '未播放', playUrl: '/play-api?id=unplayed-1' },
        ],
      }),
      '/play-api': video(long),
    },
  });
  reports.push('后台数据解析：自动拦截 API JSON 查找未播放/未放完视频并直接播放');

  // 7. Background playback guard when switching windows/tabs (blur + visibilitychange + forced pause)
  await fixture(source, `${video(long)}<script>
    window.siteBlurFired = false;
    window.addEventListener('blur', () => {
      window.siteBlurFired = true;
      document.querySelector('video').pause();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) document.querySelector('video').pause();
    });
  </script>`, async page => {
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
    // Simulate switching away from window (blur event)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    assert.equal(await page.evaluate(() => window.siteBlurFired), false, 'Site blur listener should be blocked');
    assert.equal(await page.evaluate(() => document.hidden), false);
    assert.equal(await page.evaluate(() => document.hasFocus()), true);
    // Even if a site timer forcefully pauses the video while blurred, script must resume it!
    await page.evaluate(() => document.querySelector('video').pause());
    await page.waitForTimeout(800);
    assert.equal(await page.locator('video').evaluate(v => v.paused), false, 'Video should stay playing in background');
  }, { origin: 'https://bg-play.test' });
  reports.push('后台切窗播放保护：拦截切窗暂停并自动恢复后台续播');

  // 8. Exact real-world scenario: 2D Category (必修/选修/拓展) x Status (学习中 empty -> 未播放) + EasyUI split-table + nav noise on /Staff
  await fixture(source, '', async page => {
    await page.evaluate(() => {
      localStorage.setItem('VedioFaster.config', JSON.stringify({
        keepAliveMinutes: 10,
        autoTokenLogin: true,
        finishDelayMs: 300,
        tabSettleMs: 300,
      }));
    });
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.waitForURL(url => url.pathname === '/Staff/ShowVideo' && url.searchParams.get('id') === 'elec-u1', { timeout: 15000 });
    await page.waitForURL(url => url.pathname === '/Staff/ShowVideo' && url.searchParams.get('id') === 'ext-u1', { timeout: 15000 });
    await page.getByText('全部菜单课程已学完', { exact: true }).waitFor({ timeout: 15000 });
  }, {
    origin: 'https://real-2d.test',
    path: '/Staff',
    pages: {
      '/Staff': `
        <nav><button>进行中</button><button>已结束</button></nav>
        <div class="training-card">
          <h3>2026年度培训</h3>
          <button onclick="location.href='/Staff/DetailStaffProgress'">进行中</button>
        </div>`,
      '/Staff/DetailStaffProgress': `
        <div style="display:flex;gap:16px">
          <div class="left-box">
            <h4>考核内容</h4>
            <div id="cat-req" onclick="setCat('req')" style="padding:8px;background:#5476ce;color:#fff">必修课</div>
            <div id="cat-elec" onclick="setCat('elec')" style="padding:8px;background:#fff;color:#5476ce">选修课</div>
            <div id="cat-ext" onclick="setCat('ext')" style="padding:8px;background:#fff;color:#5476ce">拓展课</div>
          </div>
          <div>
            <div role="tablist">
              <button role="tab" id="st-learning" aria-selected="true" onclick="setStatus('learning')">学习中</button>
              <button role="tab" id="st-unplayed" aria-selected="false" onclick="setStatus('unplayed')">未播放</button>
              <button role="tab" id="st-done" aria-selected="false" onclick="setStatus('done')">已完成</button>
            </div>
            <div class="datagrid-view" style="display:flex">
              <table class="datagrid-view1"><tbody id="left-rows"></tbody></table>
              <table class="datagrid-view2"><tbody id="right-rows"></tbody></table>
            </div>
          </div>
        </div>
        <script>
          let curCat = 'req';
          let curStatus = 'learning';
          const done = JSON.parse(sessionStorage.getItem('done2d') || '[]');
          const db = {
            req: [{ id: 'req-d1', title: '必修已完成', done: true }],
            elec: [{ id: 'elec-u1', title: '选修未播放1', done: done.includes('elec-u1') }],
            ext: [{ id: 'ext-u1', title: '拓展未播放1', done: done.includes('ext-u1') }],
          };
          function render() {
            for (const c of ['req', 'elec', 'ext']) {
              const el = document.getElementById('cat-' + c);
              el.style.background = c === curCat ? '#5476ce' : '#fff';
              el.style.color = c === curCat ? '#fff' : '#5476ce';
            }
            for (const s of ['learning', 'unplayed', 'done']) {
              document.getElementById('st-' + s).setAttribute('aria-selected', String(s === curStatus));
            }
            const list = db[curCat].filter(item => {
              if (curStatus === 'learning') return false; // 学习中 is always empty!
              if (curStatus === 'unplayed') return !item.done;
              return item.done;
            });
            document.getElementById('left-rows').innerHTML = list.map((it, idx) =>
              '<tr datagrid-row-index="' + idx + '"><td>' + it.title + '</td><td>' + (it.done ? '已完成' : '未播放') + '</td></tr>'
            ).join('');
            document.getElementById('right-rows').innerHTML = list.map((it, idx) =>
              '<tr datagrid-row-index="' + idx + '"><td><a href="javascript:void(0)" onclick="window.open(\\'/Staff/ShowVideo?id=' + it.id + '\\')">学习</a></td></tr>'
            ).join('');
          }
          window.setCat = c => { curCat = c; curStatus = 'learning'; render(); };
          window.setStatus = s => { curStatus = s; render(); };
          render();
        </script>`,
      '/Staff/ShowVideo': `<main></main><script>
        const id = new URLSearchParams(location.search).get('id');
        document.querySelector('main').innerHTML = ${JSON.stringify(video(short))};
        document.querySelector('video').addEventListener('ended', () => {
          const done = JSON.parse(sessionStorage.getItem('done2d') || '[]');
          if (!done.includes(id)) done.push(id);
          sessionStorage.setItem('done2d', JSON.stringify(done));
        });
      </script>`,
    },
  });
  reports.push('二维菜单引擎：Staff 干扰导航下自动跳转 + 空「学习中」自动切「未播放」+ EasyUI 分裂表格 + 选修/拓展全自动学完');

  return { fullLines: lines(source), basicLines: lines(basic), reports };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: process.env.VEDIOFASTER_BROWSER_CHANNEL });
  try {
    console.log(await run(browser));
  } finally {
    await browser.close();
  }
}
