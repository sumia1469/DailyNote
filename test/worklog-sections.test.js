const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const sections=require('../public/worklog-sections'),copy=require('../public/worklog-copy');
const source=fs.readFileSync('public/script.js','utf8'),context={};vm.createContext(context);vm.runInContext(source.slice(source.indexOf('function linesToArray('),source.indexOf('// 오늘 날짜')),context);
const parse=text=>JSON.parse(JSON.stringify(context.linesToArray(text))),serialize=context.arrayToLines;
test('legacy text becomes items; stale metadata never overrides changed text',()=>{
 const legacy={memo:'부모\n\t자식',remarks:'첫 줄\n두 번째 줄',nextDayPlan:['계획']};assert.equal(sections.read(legacy,'memo',parse,serialize)[0].children[0].task,'자식');assert.equal(sections.read(legacy,'remarks',parse,serialize).length,2);assert.equal(sections.read(legacy,'nextDayPlan',parse,serialize)[0].task,'계획');
 const items=[{task:'이전',checked:true,children:[]}];assert.equal(sections.read({memo:'최신',memoItems:items},'memo',parse,serialize)[0].task,'최신');assert.equal(sections.read({memo:'이전',memoItems:items},'memo',parse,serialize)[0].checked,true);
});
test('plain text and item metadata round trip preserves checks, references and children',()=>{
 const items=[{task:'메모 @[링크](files:1)\n둘째 문장',checked:true,children:[{task:'자식',checked:false,children:[]}]}];const patch=sections.patch('memo',items,serialize);const read=sections.read(patch,'memo',parse,serialize);assert.deepEqual(read,items);const duplicated=copy.makeCopy({...patch,todo:[],remarks:''},'2026-10-01');assert.deepEqual(duplicated.memoItems,items);duplicated.memoItems[0].task='복제';assert.equal(items[0].task,'메모 @[링크](files:1)\n둘째 문장');
});

test('derive hierarchical item numbers from the current sibling positions', () => {
 assert.equal(sections.itemNumber([1]), '');
 sections.setNumberingStyle('decimal');
 assert.equal(sections.itemNumber([1]), '1.');
 assert.equal(sections.itemNumber([2, 1]), '2.1.');
 assert.equal(sections.itemNumber([2, 1, 3]), '2.1.3.');
 assert.equal(sections.itemNumber([11, 2, 1, 4]), '11.2.1.4.');
});

test('hide legacy list markers without losing meaningful numeric text', () => {
 for (const marker of ['1.', '1-1.', '1-1', '1)', '2.3.1.']) {
  const task = marker + ' 새 업무\n달력에 등록';
  assert.equal(sections.taskText(task), '새 업무\n달력에 등록');
  assert.deepEqual(sections.normalize([task]), [{task, checked:false, children:[]}]);
 }
 for (const text of ['1.2 릴리스 검증', '1-2번 서버', '3건 검토', '2026-12-11', '12.']) {
  assert.equal(sections.taskText(text), text);
 }
});

test('format alternate number styles and roll over alphabets', () => {
 const path = [2, 3, 4];
 const expected = {
  greek:'δ.',greekUpper:'Δ.',romanLower:'iv.',paren:'4)',mixed: '4)', arabic: '4.', hangul: '라.', jamo: 'ㄹ.',
  upper: 'D.', lower: 'd.', roman: 'IV.', dot: '•',
  circle: '○', square: '■', none: ''
 };
 for (const [style, marker] of Object.entries(expected)) {
  assert.equal(sections.itemNumber(path, style), marker);
 }
 assert.equal(sections.itemNumber([2, 3], 'mixed'), '2-3.');
 assert.equal(sections.itemNumber([27], 'upper'), 'AA.');
 assert.equal(sections.itemNumber([15], 'hangul'), '가가.');
 assert.equal(sections.itemNumber([15], 'jamo'), 'ㄱㄱ.');
 assert.equal(sections.itemNumber([49], 'roman'), 'XLIX.');
 assert.equal(sections.setNumberingStyle('invalid'), 'none');
});
