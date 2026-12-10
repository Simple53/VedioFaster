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
  const short = wave(240);
  const long = wave(3800);
  const video = url => `<video muted controls width="240" height="120" src="${url}"></video>`;
  const host = 'https://video-fixture.test';
  const reports = [];

  async function fixture(script, html, test, { origin = host, path = '/', pages = {} } = {}) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.route(`${origin}/**`, route => route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<meta name="viewport" content="width=device-width, initial-scale=1">' +
          (pages[new URL(route.request().url()).pathname] ?? html),
      }));
      await page.addInitScript({
        content: `if (window === window.top) addEventListener("DOMContentLoaded", () => {\n${script}\n});`,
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

  const catalog = '/Staff/DetailStaffProgress';
  const lesson = id => `/Staff/ShowVideo/?staffCourseProgressSID=${id}&gongingTrainingSID=demo`;
  function row(id, status) {
    return `<tr id="tableDataGrid_datagrid-row-${id}"><td>${status}</td>
      <td><button class="studyBtn" onclick="window.open('${lesson(id)}')">学习</button></td></tr>`;
  }
  await fixture(source, '<a href="/Staff/Index">模拟登录</a>', async page => {
    await page.getByText('登录后查找培训课程', { exact: true }).waitFor();
    await page.getByRole('button', { name: '开始连播' }).click();
    await page.getByRole('link', { name: '模拟登录' }).click();
    await page.waitForURL(url => url.searchParams.get('staffCourseProgressSID') === 'first');
    await page.waitForURL(url => url.searchParams.get('staffCourseProgressSID') === 'next');
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0);
    assert.equal(page.context().pages().length, 1);
  }, {
    origin: 'https://kwstudy.neea.edu.cn',
    path: '/Home/Index',
    pages: {
      '/Staff/Index': '<button onclick="location.href=\'/Staff/DetailsTraining\'">进行中</button>',
      '/Staff/DetailsTraining': `<button onclick="window.open('${catalog}?trainingSID=demo')">进入学习</button>`,
      [catalog]: `<table></table><script>
        const pending = sessionStorage.getItem('fixture.completed') ? '' : ${JSON.stringify(row('first', '学习中'))};
        document.querySelector('table').innerHTML =
          ${JSON.stringify(row('previous', '已完成'))} + pending + ${JSON.stringify(row('next', '未学习'))};
      </script>`,
      '/Staff/ShowVideo/': `<main></main><script>
        const initial = new URLSearchParams(location.search).get('staffCourseProgressSID') === 'first';
        document.querySelector('main').innerHTML = initial ?
          ${JSON.stringify(video(short))} : ${JSON.stringify(video(long))};
        if (initial) document.querySelector('video').addEventListener('ended', () => {
          sessionStorage.setItem('fixture.completed', '1');
        });
      </script>`,
    },
  });
  reports.push('培训平台模拟：登录后进入课程，按目录切到下一节并续播');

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
