(function (root) {
  const isNode = typeof module === 'object' && module.exports;
  const calendar = isNode ? require('./calendar-core') : root.CalendarCore;
  const references = isNode ? require('./reference-core') : root.ReferenceCore;
  const sections = isNode ? require('./worklog-sections') : root.WorklogSections;
  const { addDays, dateKey, monthMove, validDate, weekday } = calendar;

  function getPeriod(type, selection) {
    const weekly = type === 'week';
    const date = weekly ? selection : selection + '-01';
    if (!['week', 'month'].includes(type) || !validDate(date) || date < '0001-01-01' || date >= '9999-01-01') return null;
    const start = weekly ? addDays(date, -((weekday(date) + 6) % 7)) : date;
    const end = weekly ? addDays(start, 7) : monthMove(start, 1);
    return { start, end, label: weekly ? '주간' : '월간' };
  }

  function taskRows(value, path = []) {
    const items = typeof value === 'string' ? value.split('\n') : value;
    if (!Array.isArray(items)) return [];
    return items.flatMap(item => {
      if (!item) return [];
      const original = typeof item === 'string' ? item : item.task;
      const text = sections.taskText(String(original || '')).trim();
      const taskPath = text ? [...path, text] : path;
      const children = taskRows(item.children, taskPath);
      if (!text) return children;
      return [{
        sourceId: item.sourceId,
        pathKey: JSON.stringify(taskPath),
        label: taskPath.map(references.plain).join(' › '),
        checked: Boolean(item.checked)
      }, ...children];
    });
  }

  function addTasks(destination, value, date, occurrences) {
    for (const task of taskRows(value)) {
      const position = (occurrences.get(task.pathKey) || 0) + 1;
      if (!task.sourceId) occurrences.set(task.pathKey, position);
      const key = task.sourceId ? 'source:' + task.sourceId : task.pathKey + ':' + position;
      destination.set(key, { ...task, date });
    }
  }

  function buildReport(worklogs, period) {
    const inPeriod = worklogs.filter(log => validDate(log?.workDate) && log.workDate >= period.start && log.workDate < period.end);
    const logs = inPeriod.sort((a, b) => a.workDate.localeCompare(b.workDate) || Number(a.id || 0) - Number(b.id || 0));
    const tasks = new Map();
    const remarks = [];
    const plans = new Map();
    const lastRecordedDate = logs.at(-1)?.workDate;
    const planOccurrences = new Map();
    const taskOccurrences = new Map();
    let previousDate;

    for (const log of logs) {
      const date = log.workDate;
      if (date !== previousDate) taskOccurrences.clear();
      previousDate = date;
      addTasks(tasks, log.todo, date, taskOccurrences);
      const note = references.plain(String(log.remarks || '')).trim();
      if (note) remarks.push(`- ${date.slice(5)} ${note.replace(/\n/g, '\n  ')}`);

      if (date === lastRecordedDate) {
        addTasks(plans, log.nextDayPlan, addDays(date, 1), planOccurrences);
      }
    }

    const taskLine = ({ label, date }) => `- ${label.replace(/\n/g, '\n  ')} (${date.slice(5)} 기록)`;
    const recorded = [...tasks.values()].sort((a, b) => a.date.localeCompare(b.date));
    const completed = recorded.filter(task => task.checked).map(taskLine);
    const unfinished = recorded.filter(task => !task.checked).map(taskLine);
    const pendingPlans = [...plans.values()].filter(plan => !plan.checked).map(plan => {
      const dateLabel = plan.date >= period.end ? `${plan.date.slice(5)} 예정` : `${lastRecordedDate.slice(5)} 일지의 익일 계획`;
      return `- ${plan.label.replace(/\n/g, '\n  ')} (${dateLabel})`;
    });
    const output = [`${period.label} 업무보고`, `기간 ${period.start} ~ ${addDays(period.end, -1)}`];
    for (const [title, lines] of [
      ['완료 업무', completed],
      ['미완료 업무', unfinished],
      ['이슈·비고', remarks],
      ['후속 계획', pendingPlans]
    ]) {
      output.push('', title, ...(lines.length ? lines : ['- 없음']));
    }
    return output.join('\n');
  }

  if (isNode) {
    module.exports = { getPeriod, buildReport };
    return;
  }

  const dialog = document.getElementById('worklog-report-dialog');
  const find = id => document.getElementById('worklog-report-' + id);
  const type = find('type');
  const date = find('date');
  const month = find('month');
  const range = find('range');
  const preview = find('preview');
  const copy = find('copy');
  const retry = find('retry');
  const status = find('status');
  const drafts = new Map();
  let requestId = 0;
  let activeKey = '';
  let worklogs = null;
  let copying = false;

  function render() {
    const weekly = type.value === 'week';
    find('date-field').hidden = !weekly;
    find('month-field').hidden = weekly;
    const period = getPeriod(type.value, weekly ? date.value : month.value);
    const key = period ? type.value + period.start : '';
    activeKey = key;
    range.textContent = period ? `${period.start} ~ ${addDays(period.end, -1)}` : '유효한 기간을 선택하세요.';
    preview.value = period && worklogs ? drafts.get(key) ?? buildReport(worklogs, period) : '';
    preview.disabled = !period || !worklogs;
    copy.disabled = preview.disabled || !preview.value.trim() || copying;
  }

  async function load() {
    const request = ++requestId;
    retry.hidden = true;
    status.textContent = '일일업무를 불러오는 중입니다.';
    try {
      const response = await root.authFetch('/api/worklogs');
      if (!response.ok) throw new Error('Worklog request failed');
      const records = await response.json();
      if (!dialog.open || request !== requestId) return;
      if (!Array.isArray(records)) throw new Error('Invalid worklogs');
      worklogs = records;
      status.textContent = '';
      render();
    } catch {
      if (!dialog.open || request !== requestId) return;
      status.textContent = '업무일지를 불러오지 못했습니다.';
      retry.hidden = false;
    }
  }

  function clear() {
    requestId++;
    worklogs = null;
    drafts.clear();
    copying = false;
    preview.value = '';
  }

  root.WorklogReport = {
    close() {
      clear();
      if (dialog.open) dialog.close();
    }
  };
  find('open').addEventListener('click', () => {
    const today = dateKey();
    type.value = 'week';
    date.value = today;
    month.value = today.slice(0, 7);
    render();
    dialog.showModal();
    load();
  });
  find('close').addEventListener('click', root.WorklogReport.close);
  dialog.addEventListener('close', () => {
    if (!dialog.open) clear();
  });
  retry.addEventListener('click', load);
  for (const input of [type, date, month]) {
    input.addEventListener('change', () => {
      if (worklogs) status.textContent = '';
      render();
    });
  }
  preview.addEventListener('input', () => {
    drafts.set(activeKey, preview.value);
    copy.disabled = !preview.value.trim() || copying;
    status.textContent = '';
  });
  copy.addEventListener('click', async () => {
    const request = requestId;
    const key = activeKey;
    copying = true;
    copy.disabled = true;
    const text = preview.value;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      if (dialog.open && request === requestId && key === activeKey && preview.value === text) status.textContent = '보고서를 복사했습니다.';
    } catch {
      if (!dialog.open || request !== requestId || key !== activeKey || preview.value !== text) return;
      preview.focus();
      preview.select();
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch {
        // Keep the text selected for manual copying.
      }
      status.textContent = copied ? '보고서를 복사했습니다.' : '선택된 본문을 직접 복사해 주세요.';
    } finally {
      if (dialog.open && request === requestId) {
        copying = false;
        copy.disabled = preview.disabled || !preview.value.trim();
      }
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
