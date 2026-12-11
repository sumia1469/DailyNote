const test = require('node:test');
const assert = require('node:assert/strict');
const { getPeriod, buildReport } = require('../public/worklog-report');

test('reports use Monday-to-Sunday weeks and actual calendar months', () => {
  assert.deepEqual(getPeriod('week', '2027-01-03'), {
    start: '2026-12-28', end: '2027-01-04', label: '주간'
  });
  assert.deepEqual(getPeriod('month', '2028-02'), {
    start: '2028-02-01', end: '2028-03-01', label: '월간'
  });
  assert.equal(getPeriod('week', '2026-02-29'), null);
  assert.equal(getPeriod('month', '2026-13'), null);
  assert.equal(getPeriod('month', ''), null);
});

test('reports fold repeated tasks, respect hierarchy and filter by work date', () => {
  const rows = [
    { id: 6, workDate: '2026-12-14', todo: ['다음 주 기록'] },
    { id: 5, workDate: '2026-12-13', todo: [{ task: '2. 수정', checked: true }], nextDayPlan: [
      '후속 업무', { task: '종료한 계획', checked: true }
    ] },
    { id: 3, workDate: '2026-12-11', remarks: '확인 필요\n원인 조사', todo: [
      { task: '3. 검증', children: [{ task: '1) 수정' }] },
      { task: '새 이름', checked: true, sourceId: 'calendar:1' }
    ] },
    { id: 1, workDate: '2026-12-07', todo: ['1. 수정', { task: '이전 이름', sourceId: 'calendar:1' }] },
    { id: 2, workDate: '2026-12-06', todo: ['지난 주 기록'] }
  ];
  const original = JSON.stringify(rows);
  const report = buildReport(rows, getPeriod('week', '2026-12-08'));
  assert.match(report, /기간 2026-12-07 ~ 2026-12-13/);
  assert.match(report, /완료 업무\n- 새 이름 \(12-11 기록\)\n- 수정 \(12-13 기록\)/);
  assert.match(report, /미완료 업무\n- 검증.*\n- 검증 › 수정/);
  assert.match(report, /이슈·비고\n- 12-11 확인 필요\n  원인 조사/);
  assert.match(report, /후속 계획\n- 후속 업무 \(12-14 예정\)/);
  assert.doesNotMatch(report, /이전 이름|지난 주 기록|다음 주 기록|종료한 계획/);
  assert.equal(JSON.stringify(rows), original);
});

test('monthly reports format empty periods and label plans from an earlier recording day', () => {
  const period = getPeriod('month', '2026-12');
  assert.match(buildReport([], period), /미완료 업무\n- 없음/);
  const report = buildReport([{ workDate: '2026-12-30', nextDayPlan: '확인 요청' }], period);
  assert.match(report, /후속 계획\n- 확인 요청 \(12-30 일지의 익일 계획\)/);
});


test('separate same-day tasks with the same text survive consolidation', () => {
  const records = [
    { id: 1, workDate: '2026-12-07', todo: ['검토', '검토'] },
    { id: 2, workDate: '2026-12-08', todo: [{ task: '검토', checked: true }] }
  ];
  const report = buildReport(records, getPeriod('week', '2026-12-08'));
  assert.match(report, /완료 업무\n- 검토 \(12-08 기록\)/);
  assert.match(report, /미완료 업무\n- 검토 \(12-07 기록\)/);
});
