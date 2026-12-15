const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'dailynote-report-'));
process.env.DATA_DIR = path.join(temporary, 'data');
process.env.UPLOAD_DIR = path.join(temporary, 'uploads');
delete process.env.REDIS_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.VERCEL;

const store = require('../src/datastore');
const { makeUserRecord } = require('../src/auth');
const server = http.createServer(require('../src/server'));
let browser;

async function verify() {
  const password = crypto.randomBytes(24).toString('hex');
  const user = await store.insert('users', { ...makeUserRecord('report-qa', password), role: 'member' });
  const other = await store.insert('users', { ...makeUserRecord('report-other', password), role: 'member' });
  await store.insert('work_logs', { userId: user.id, workDate: '2026-12-07', todo: ['테스트 진행'], remarks: '원인 확인' });
  await store.insert('work_logs', { userId: user.id, workDate: '2026-12-11', todo: [{ task: '테스트 진행', checked: true }] });
  await store.insert('work_logs', { userId: user.id, workDate: '2026-12-23', todo: ['월간 업무'] });
  await store.insert('work_logs', { userId: other.id, workDate: '2026-12-11', todo: ['다른 사용자 업무'] });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE_PATH });
  const base = 'http://127.0.0.1:' + server.address().port;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.goto(base);
  await page.locator('#username').fill('report-qa');
  await page.locator('#password').fill(password);
  await page.locator('.login-btn').click();
  await page.locator('#worklog-list .worklog-card').first().waitFor();
  // An active journal date filter must not restrict the independent report.
  await page.locator('#open-search-btn').click();
  await page.locator('#filter-date').fill('2026-12-23');
  await page.locator('#filter-btn').click();
  await page.locator('#active-filter').waitFor();
  await page.locator('#loading-overlay').waitFor({ state: 'hidden' });

  const trigger = page.locator('#menu-tools');
  const open = page.getByRole('menuitem', { name: '주간·월간 보고서' });
  assert.equal(await page.locator('.worklog-report-toolbar').count(),0);
  const dialog = page.getByRole('dialog', { name: '업무보고서' });
  const preview = dialog.getByLabel('미리보기 · 편집');
  await trigger.click();
  await open.click();
  await dialog.getByLabel('주간 기준일').fill('2026-12-11');
  await page.waitForFunction(() => document.querySelector('#worklog-report-preview').value.includes('테스트 진행'));
  const weekly = await preview.inputValue();
  assert.match(weekly, /완료 업무\n- 테스트 진행/);
  assert.match(weekly, /원인 확인/);
  assert.doesNotMatch(weekly, /월간 업무|다른 사용자 업무/);
  await preview.fill('수정한 주간 보고서');
  await dialog.getByRole('button', { name: '보고서 복사' }).click();
  await dialog.getByText('보고서를 복사했습니다.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '수정한 주간 보고서');

  await dialog.getByLabel('보고서 종류').selectOption('month');
  await dialog.getByLabel('대상 월').fill('2026-12');
  assert.match(await preview.inputValue(), /월간 업무/);
  await dialog.getByLabel('보고서 종류').selectOption('week');
  assert.equal(await preview.inputValue(), '수정한 주간 보고서');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await trigger.evaluate(node => node === document.activeElement), true);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/worklogs', route => route.fulfill({ status: 500 }));
  await trigger.click();
  await open.click();
  await dialog.getByText('업무일지를 불러오지 못했습니다.').waitFor();
  await page.unroute('**/api/worklogs');
  await dialog.getByRole('button', { name: '다시 불러오기' }).click();
  await preview.fill('모바일 복사');
  assert.equal(await dialog.evaluate(node => node.scrollWidth === node.clientWidth), true);
  const bounds = await dialog.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 844);
  await dialog.getByRole('button', { name: '보고서 복사' }).click();
  await dialog.getByText('보고서를 복사했습니다.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '모바일 복사');

  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new Error('Clipboard denied'); };
    document.execCommand = () => false;
  });
  await preview.fill('직접 복사할 보고서');
  await dialog.getByRole('button', { name: '보고서 복사' }).click();
  await dialog.getByText('선택된 본문을 직접 복사해 주세요.').waitFor();
  assert.equal(await preview.evaluate(node => node.value.slice(node.selectionStart, node.selectionEnd)), '직접 복사할 보고서');
  await dialog.getByRole('button', { name: '보고서 닫기' }).click();

  await store.update('users', user.id, { permissions: { worklogRead: false } });
  await page.reload();
  await page.locator('#main-section').waitFor();
  if(await trigger.isVisible()) await trigger.click();
  assert.equal(await open.isVisible(), false);
  assert.deepEqual(errors, []);
  console.log('Report browser checks passed at 1440×1000 and 390×844.');
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await browser?.close();
  if (server.listening) await new Promise(resolve => server.close(resolve));
  fs.rmSync(temporary, { recursive: true, force: true });
});
