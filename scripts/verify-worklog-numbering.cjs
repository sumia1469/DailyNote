const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');

async function verify() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'daily-todo-numbering-'));
  process.env.DATA_DIR = path.join(tmp, 'data');
  process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
  delete process.env.REDIS_URL;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.VERCEL;
  const ds = require('../src/datastore');
  const {makeUserRecord} = require('../src/auth');
  const server = http.createServer(require('../src/server'));
  let browser;
  try {
    const password = crypto.randomBytes(24).toString('hex');
    const user = await ds.insert('users', {...makeUserRecord('번호 확인', password), role:'member'});
    const secondUser = await ds.insert('users', {...makeUserRecord('다른 계정', password), role:'member'});
    const task = (text, children = []) => ({task:text, children, checked:false});
    const saved = await ds.insert('work_logs', {
      userId: user.id, workDate: '2026-12-11',
      todo: [task('4. 메인', [task('4-8. 자식', [task('9) 손자')])]), task('두 번째'), task('세 번째')],
      nextDayPlan: ['다음 계획'], remarks: '비고', memo: '메모'
    });
    await ds.insert('work_logs', {
      userId: secondUser.id, workDate: '2026-12-11', todo:['다른 업무']
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({
      headless:true,
      ...(process.env.BROWSER_EXECUTABLE_PATH ? {executablePath:process.env.BROWSER_EXECUTABLE_PATH} : {})
    });
    const page = await browser.newPage({viewport:{width:1440, height:1000}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    const field = key => page.locator('[data-worklog-field="' + key + '"]');
    const todos = field('todo');
    const numbers = todos.locator('.worklog-item-number');
    const names = todos.locator('.todo-text-btn');
    const dialog = page.locator('#todo-numbering-dialog');
    const selector = dialog.locator('select');
    async function login(username) {
      await page.locator('#username').fill(username);
      await page.locator('#password').fill(password);
      await page.locator('.login-btn').click();
      await todos.waitFor();
      await page.locator('#loading-overlay').waitFor({state:'hidden'});
    }
    async function settings() {
      if (!await page.locator('#app-sidebar').evaluate(element => element.classList.contains('is-open'))) {
        await page.locator('#sidebar-open').click();
      }
      await page.locator('#account-settings-open').click();
      await page.getByRole('menuitem', {name:'TODO 번호 표시', exact:true}).click();
      await dialog.waitFor();
    }
    async function selectStyle(style) {
      await settings();
      await selector.selectOption(style);
      await dialog.getByRole('button', {name:'저장', exact:true}).click();
      await dialog.waitFor({state:'hidden'});
    }

    await login(user.username);
    assert.deepEqual(await numbers.allTextContents(), []);
    await selectStyle('decimal');
    assert.deepEqual(await numbers.allTextContents(), ['1.', '1.1.', '1.1.1.', '2.', '3.']);
    assert.deepEqual(await names.allTextContents(), ['메인', '자식', '손자', '두 번째', '세 번째']);
    assert.deepEqual(await field('nextDayPlan').locator('.worklog-item-number').allTextContents(), ['1.']);
    assert.equal(await field('remarks').locator('.worklog-item-bullet').count(), 1);
    assert.equal(await field('memo').locator('.worklog-item-number').count(), 0);

    const modes = {
      greek:['α.','α.','α.','β.','γ.'],
      greekUpper:['Α.','Α.','Α.','Β.','Γ.'],
      paren:['1)','1)','1)','2)','3)'],
      romanLower:['i.','i.','i.','ii.','iii.'],
      mixed: ['1.', '1-1.', '1)', '2.', '3.'],
      arabic: ['1.', '1.', '1.', '2.', '3.'],
      hangul: ['가.', '가.', '가.', '나.', '다.'],
      jamo: ['ㄱ.', 'ㄱ.', 'ㄱ.', 'ㄴ.', 'ㄷ.'],
      upper: ['A.', 'A.', 'A.', 'B.', 'C.'],
      lower: ['a.', 'a.', 'a.', 'b.', 'c.'],
      roman: ['I.', 'I.', 'I.', 'II.', 'III.'],
      dot: Array(5).fill('•'),
      circle: Array(5).fill('○'),
      square: Array(5).fill('■'),
      none: []
    };
    for (const [style, expected] of Object.entries(modes)) {
      await selectStyle(style);
      assert.deepEqual(await numbers.allTextContents(), expected, style);
    }
    assert.deepEqual(await names.allTextContents(), ['4. 메인', '4-8. 자식', '9) 손자', '두 번째', '세 번째']);
    assert.equal((await ds.findOne('work_logs', log => log.id === saved.id)).todo[0].task, '4. 메인');

    // Changing sibling order also changes every descendant's number.
    await selectStyle('decimal');
    await page.locator('#sidebar-close').click();
    await todos.locator('.todo-drag-handle').first().press('Alt+ArrowDown');
    await page.waitForFunction(() => document.querySelector('[data-worklog-field="todo"] .todo-text-btn').textContent === '두 번째');
    assert.deepEqual(await numbers.allTextContents(), ['1.', '2.', '2.1.', '2.1.1.', '3.']);

    // Adding tasks reuses the same renderer for the new parent and child.
    await field('todo').getByRole('button', {name:'TODO 항목 추가', exact:true}).click();
    const add = page.locator('.section-entry-dialog');
    await add.locator('textarea').fill('새 업무\n\t새 하위');
    await add.getByRole('button', {name:'등록', exact:true}).click();
    await add.waitFor({state:'hidden'});
    assert.deepEqual(await numbers.allTextContents(), ['1.', '2.', '2.1.', '2.1.1.', '3.', '4.', '4.1.']);

    // Changing a root item's depth gives it a number under the new parent.
    await page.locator('.card-menu-trigger').click();
    await page.getByRole('menuitem', {name:'수정', exact:true}).click();
    const editor = page.locator('#worklog-form #todo');
    await editor.evaluate(input => {
      const line = input.value.indexOf('세 번째');
      input.focus();
      input.setSelectionRange(line, line);
    });
    await editor.press('Tab');
    assert.match(await editor.inputValue(), /\n\t세 번째\n/);
    await page.locator('#worklog-save-btn').click();
    await page.locator('#worklog-modal').waitFor({state:'hidden'});
    await todos.waitFor();
    assert.deepEqual(await numbers.allTextContents(), ['1.', '2.', '2.1.', '2.1.1.', '2.2.', '3.', '3.1.']);

    await todos.locator('.todo-menu-trigger').first().click();
    await page.locator('#todo-item-menu').getByRole('menuitem', {name:'삭제', exact:true}).click();
    const deletion = page.locator('.todo-delete-dialog');
    await deletion.getByRole('button', {name:'삭제', exact:true}).click();
    await deletion.waitFor({state:'hidden'});
    assert.deepEqual(await numbers.allTextContents(), ['1.', '1.1.', '1.1.1.', '1.2.', '2.', '2.1.']);

    await page.setViewportSize({width:390, height:844});
    await selectStyle('roman');
    await page.locator('#sidebar-close').click();
    assert.deepEqual(await numbers.allTextContents(), ['I.', 'I.', 'I.', 'II.', 'II.', 'I.']);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await settings();
    const bounds = await dialog.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
    await selector.selectOption('square');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await page.reload();
    await todos.waitFor();
    assert.equal(await numbers.first().textContent(), 'I.');

    await page.locator('#sidebar-open').click();
    await page.locator('#account-settings-open').click();
    await page.getByRole('menuitem', {name:'로그아웃', exact:true}).click();
    await login(secondUser.username);
    assert.deepEqual(await numbers.allTextContents(), []);
    assert.deepEqual(errors, []);
    console.log('PASS: numbering modes, legacy display, reorder, add, indent, delete, mobile, reload and account isolation.');
  } finally {
    await browser?.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await fs.rm(tmp, {recursive:true, force:true});
  }
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
