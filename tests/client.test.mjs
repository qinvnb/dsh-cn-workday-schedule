import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

// Run the actual settings slot with controlled host notifications, timers and responses.
function harness() {
  const requests = [];
  const timers = new Set();
  let module, section, notify, current;
  const react = {
    memo: fn => fn,
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) {
      const instance = current;
      const index = instance.cursor++;
      const { values } = instance;
      if (!(index in values)) values[index] = initial;
      return [values[index], next => {
        values[index] = typeof next === 'function' ? next(values[index]) : next;
      }];
    },
    useRef: initial => react.useState({ current: initial })[0],
    useCallback: (fn, deps) => react.useMemo(() => fn, deps),
    useMemo(fn, deps) {
      const index = current.cursor++;
      const previous = current.values[index];
      if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
        current.values[index] = { value: fn(), deps };
      }
      return current.values[index].value;
    },
    useEffect(fn, deps) {
      const effects = current.effects;
      const index = current.cursor++;
      const old = effects[index];
      if (!old || deps.some((v, i) => v !== old.deps[i])) {
        current.pending.push(() => {
          old?.cleanup?.();
          effects[index] = { deps, cleanup: fn() };
        });
      }
    },
  };
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { module = value; } } },
    AbortController, URLSearchParams,
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    fetch(url, { signal }) {
      const { promise, resolve } = Promise.withResolvers();
      requests.push({ url, signal, reply: data => resolve({ ok: true, json: async () => data }) });
      return promise;
    },
  });
  module.factory(() => react).apply({
    slots: {
      inject: (_, cb) => cb(),
      register: (entry, component) => { if (entry.name === 'settings.section') section = component; },
    },
    inject: (_, cb) => cb({ remote: { $on: (_, fn) => { notify = fn; } } }),
  });
  function mount(node) {
    const instance = { values: [], effects: [], pending: [], render, unmount };
    function render(props = node.props) {
      current = instance;
      instance.cursor = 0;
      instance.tree = node.type(props);
      for (const run of instance.pending.splice(0)) run();
      current = null;
      return instance.tree;
    }
    function unmount() { instance.effects.forEach(entry => entry.cleanup?.()); }
    render();
    return instance;
  }
  function flush() {
    for (const fn of [...timers]) { timers.delete(fn); fn(); }
  }
  return { panel: mount(section()), mount, notify, requests, flush };
}

function findAll(node, match) {
  if (!node?.children) return [];
  return [...(match(node) ? [node] : []), ...node.children.flatMap(child => findAll(child, match))];
}

const status = date => ({
  tasks: Array.from({ length: 80 }, (_, i) => ({
    id: String(i), status: 'active', scheduledAt: '2026-12-04T11:00:00Z',
    binding: { mode: 'workweek_last_day', time: '19:00', timeZone: 'Asia/Shanghai', enabled: true },
    upcoming: [{ date, time: '19:00', weekdayZh: '周五' }],
  })),
});

test('bound cards reuse status, cancel obsolete drafts and show refreshed dates', async () => {
  const { panel, mount, requests, flush } = harness();
  requests[0].reply(status('2026-12-04'));
  await tick();
  const nodes = findAll(panel.render(), n => n.props.task);
  assert.equal(nodes.length, 80);
  const cards = nodes.map(mount);
  flush();
  assert.equal(requests.length, 1);
  const card = cards[0];
  const changeTime = value => {
    findAll(card.tree, n => n.props.type === 'time')[0].props.onChange({ target: { value } });
    card.render();
  };
  changeTime('14:00');
  changeTime('15:00');
  flush();
  assert.equal(requests.length, 2);
  assert.match(requests[1].url, /preview.*time=15%3A00/);
  changeTime('16:00');
  assert.equal(requests[1].signal.aborted, true);
  flush();
  requests[2].reply({ occurrences: [{ date: '2026-12-04', time: '16:00' }] });
  requests[1].reply({ occurrences: [{ date: '2026-12-04', time: '15:00' }] });
  await tick();
  assert.equal(findAll(card.render(), n => n.children.includes('2026-12-04 16:00')).length, 1);
  changeTime('19:00');
  const updated = card.render({ ...nodes[0].props, task: status('2026-12-11').tasks[0] });
  assert.equal(findAll(updated, n => n.children.includes('2026-12-11 19:00')).length, 1);
  flush();
  assert.equal(requests.length, 3);
  cards.forEach(c => c.unmount());
  panel.unmount();
});

test('missing saved previews can be retried and closing the card cancels pending work', async () => {
  const { panel, mount, requests, flush } = harness();
  const task = status('2026-12-04').tasks[0];
  requests[0].reply({ tasks: [{ ...task, upcoming: [] }] });
  await tick();
  const card = mount(findAll(panel.render(), n => n.props.task)[0]);
  flush();
  requests[1].reply({ ok: false, error: 'offline' });
  await tick();
  const alert = findAll(card.render(), n => n.props.role === 'alert')[0];
  findAll(alert, n => n.type === 'button')[0].props.onClick();
  card.render();
  flush();
  assert.equal(requests.length, 3);
  card.unmount();
  assert.equal(requests[2].signal.aborted, true);
  panel.unmount();
});

test('schedule change bursts coalesce, stale status is ignored, and unmount cancels pending work', async () => {
  const { panel, requests, notify, flush } = harness();
  for (let i = 0; i < 50; i++) notify();
  flush();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].signal.aborted, true);
  requests[1].reply(status('2026-12-11'));
  requests[0].reply({ tasks: [] });
  await tick();
  assert.equal(findAll(panel.render(), n => n.props.task).length, 80);
  notify();
  panel.unmount();
  flush();
  assert.equal(requests.length, 2);
});

const panelStatus = (version = 'v1') => {
  const { tasks } = status('2026-12-04');
  return {
    previewVersion: version,
    previews: [tasks[0].upcoming],
    tasks: tasks.map(({ upcoming, ...task }) => ({ ...task, previewIndex: 0 })),
  };
};

test('a pending calendar shows the current panel immediately and refreshes once without polling', async () => {
  const { panel, requests, notify, flush } = harness();
  const first = { ...panelStatus(), calendarPending: true };
  const visible = () => findAll(panel.render(), n => n.props.task)[0].props.task.upcoming[0].date;
  requests[0].reply(first);
  await tick();
  assert.equal(visible(), '2026-12-04');
  assert.equal(requests.length, 2);
  assert.match(requests[1].url, /view=panel&waitForCalendar=1$/);
  const refreshed = { ...panelStatus('v2'), calendarPending: true };
  refreshed.previews[0][0].date = '2026-12-03';
  requests[1].reply(refreshed);
  await tick();
  assert.equal(visible(), '2026-12-03');
  flush();
  assert.equal(requests.length, 2);
  notify(); flush();
  requests[2].reply(first);
  await tick();
  panel.unmount();
  assert.equal(requests[3].signal.aborted, true);
});

test('compact status reuses unchanged cards while schedule, annotation and workweek changes stay visible', async () => {
  const { panel, mount, requests, flush, notify } = harness();
  const nodes = () => findAll(panel.render(), n => n.props.task);
  const refresh = async data => {
    notify(); flush();
    requests.at(-1).reply(data);
    await tick();
    return nodes();
  };
  assert.match(requests[0].url, /\/status\?view=panel$/);
  requests[0].reply(panelStatus());
  await tick();
  const first = nodes();
  assert.equal(first.length, 80);
  assert.equal(first[0].props.task.upcoming, first[1].props.task.upcoming);
  const card = mount(first[0]);
  assert.ok(findAll(card.tree, n => n.children.includes('2026-12-04 19:00')).length);
  const same = await refresh(panelStatus('v2'));
  assert.ok(same.every((node, i) => node === first[i]), 'no new elements for unchanged rows');
  const changed = panelStatus('v2');
  changed.tasks[0].title = 'updated';
  changed.tasks[1].lastSync = { action: 'skipped', reason: 'paused' };
  changed.tasks[2].binding.timeZone = 'UTC';
  changed.tasks[3].scheduledAt = '2026-12-11T11:00:00Z';
  changed.tasks[4].previewIndex = 1;
  changed.previews.push([{ ...changed.previews[0][0], annotation: 'makeup', workweek: { start: '2026-11-30', end: '2026-12-04' } }]);
  const rows = await refresh(changed);
  assert.equal(rows.filter((node, i) => node.props.task !== first[i].props.task).length, 5);
  const annotated = mount(rows[4]);
  assert.ok(findAll(annotated.tree, n => n.children.includes('makeup')).length);
  const next = structuredClone(changed);
  next.previews[1][0].workweek.end = '2026-12-05';
  const updated = await refresh(next);
  assert.notEqual(updated[4].props.task, rows[4].props.task);
  assert.ok(findAll(annotated.render(updated[4].props), n => n.children.includes('工作周 2026-11-30 ~ 2026-12-05')).length);
  flush();
  assert.equal(requests.length, 4, 'saved previews never need a separate request');
  card.unmount(); annotated.unmount(); panel.unmount();
});

test('identical drafts share one request, refresh on a new calendar or clock version, and detach independently', async () => {
  const { panel, mount, requests, flush, notify } = harness();
  const missing = version => ({ ...panelStatus(version), previews: [[]] });
  requests[0].reply(missing('v1'));
  await tick();
  const cards = findAll(panel.render(), n => n.props.task).map(mount);
  flush();
  assert.equal(requests.length, 2);
  assert.match(requests[1].url, /\/preview\?.*&view=panel$/);
  const time = findAll(cards[0].tree, n => n.props.type === 'time')[0];
  time.props.onChange({ target: { value: '16:00' } });
  cards[0].render(); flush();
  assert.equal(requests[1].signal.aborted, false);
  assert.match(requests[2].url, /time=16%3A00/);
  cards[0].unmount();
  assert.equal(requests[2].signal.aborted, true);
  requests[1].reply({ occurrences: [{ date: '2026-12-04', time: '19:00' }] });
  await tick();
  assert.ok(findAll(cards[1].render(), n => n.children.includes('2026-12-04 19:00')).length);
  const refresh = async version => {
    notify(); flush();
    requests.at(-1).reply(missing(version));
    await tick(); panel.render(); flush();
  };
  await refresh('v1');
  assert.equal(requests.length, 4, 'unchanged notification adds only one status request');
  await refresh('v2');
  assert.equal(requests.length, 6, 'calendar or clock change refreshes all identical drafts together');
  await refresh('v3');
  assert.equal(requests[5].signal.aborted, true);
  requests[7].reply({ occurrences: [{ date: '2026-12-18', time: '19:00' }] });
  requests[5].reply({ occurrences: [{ date: '2026-12-11', time: '19:00' }] });
  await tick();
  assert.ok(findAll(cards[1].render(), n => n.children.includes('2026-12-18 19:00')).length);
  await refresh('v4');
  for (const card of cards.slice(1, -1)) card.unmount();
  assert.equal(requests.at(-1).signal.aborted, false);
  cards.at(-1).unmount();
  assert.equal(requests.at(-1).signal.aborted, true);
  panel.unmount();
});

test('one task owns the busy indicator and a write finishing after unmount starts no read', async () => {
  const { panel, requests, flush } = harness();
  requests[0].reply(panelStatus());
  await tick();
  const rows = () => findAll(panel.render(), n => n.props.task);
  const { onBind, task } = rows()[0].props;
  const action = onBind(task.id, task.binding);
  const pending = rows();
  assert.equal(findAll(panel.tree, n => n.type === 'fieldset')[0].props.disabled, true);
  assert.equal(pending[0].props.pendingAction, 'bind:0');
  assert.ok(pending.slice(1).every(node => node.props.pendingAction === null));
  panel.unmount();
  requests[1].reply({ sync: { action: 'aligned' } });
  await action; flush();
  assert.equal(requests.length, 2);
});
