import { LineChart, colors, series, renderRows } from './app.js';
import { loadSamples, loadDiagnostics, loadComparison } from './lab-charts.mjs';

const get = id => document.getElementById(id);
const set = (id, value) => { if (get(id).textContent !== value) get(id).textContent = value; };
const form = get('lab-form');
const root = new URL('lab/runs', import.meta.url);
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const precision = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const clock = new Intl.DateTimeFormat('ru-RU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const count = value => value == null ? '—' : number.format(value);
const ms = value => value == null ? '—' : precision.format(value) + ' мс';
const percentage = value => value == null ? '—' : count(value) + ' %';
const names = { inbox: 'Входящая очередь', messages: 'Игровые сообщения', collisions: 'Столкновения' };
const profiles = { steady: 'Ровный', ramp: 'Разгон', burst: 'Всплески' };
const queues = { priority: 'Приоритеты', fifo: 'FIFO' };
const statuses = { running: 'Идёт нагрузка', draining: 'Завершается очередь', stopping: 'Остановка', complete: 'Готово', stopped: 'Остановлен', failed: 'Ошибка' };
const decisions = { passed: 'В бюджете', exceeded: 'Превышен бюджет', stopped: 'Остановлен', failed: 'Ошибка' };
const tone = { passed: 'good', exceeded: 'hot', stopped: 'idle', failed: 'bad', running: 'good', draining: 'hot', stopping: 'hot' };
const presets = {
    smoke: { workload: 'inbox', profile: 'steady', queue: 'fifo', durationSeconds: 5, rate: 300, workers: 2, capacity: 64, workMicroseconds: 0, waitBudgetMs: 10, rejectionBudgetPct: 0 },
    ramp: { workload: 'messages', profile: 'ramp', queue: 'priority', durationSeconds: 19, rate: 2000, workers: 1, capacity: 72, workMicroseconds: 700, waitBudgetMs: 35, rejectionBudgetPct: 1 },
    burst: { workload: 'collisions', profile: 'burst', queue: 'priority', durationSeconds: 15, rate: 1900, workers: 1, capacity: 32, workMicroseconds: 1000, waitBudgetMs: 25, rejectionBudgetPct: 1 }
};
const numbers = ['durationSeconds', 'rate', 'workers', 'capacity', 'workMicroseconds', 'waitBudgetMs', 'rejectionBudgetPct'];
const elapsedClock = { format: value => number.format(value / 1000) + ' с' };
const clocks = { secondClock: elapsedClock, minuteClock: elapsedClock };
const configs = {
    rate: { clocks, unit: ' / с', floor: 1, emptyText: 'Нет операций за интервал', series: [
        series('Подано', colors.blue, p => p.counts.offered / p.seconds),
        series('Выполнено', colors.mint, p => p.counts.completed / p.seconds),
        series('Отказы', colors.red, p => p.counts.rejected / p.seconds)
    ] },
    latency: { clocks, unit: ' мс', floor: .025, emptyText: 'Ещё нет завершённых операций', series: [
        series('Ожидание p50', colors.blue, p => p.counts.wait.p50),
        series('Ожидание p95', colors.mint, p => p.counts.wait.p95),
        series('Ожидание p99', colors.violet, p => p.counts.wait.p99),
        series('Работа p95', colors.amber, p => p.counts.work.p95),
        series('Помеченные p95', colors.red, p => p.counts.priorityWait.p95)
    ] },
    depth: { clocks, unit: '', floor: 1, emptyText: 'Нет замеров очереди', series: [
        series('В системе', colors.blue, p => p.depth),
        series('Пик интервала', colors.amber, p => p.counts.peakDepth),
        series('Общий лимит', colors.violet, p => p.capacity)
    ] }
};
const charts = Object.fromEntries(Object.keys(configs).map(name =>
    [name, new LineChart('lab-' + name + '-chart', 'lab-' + name + '-legend')]));
const diagnostics = loadDiagnostics(clocks, precision.format, colors, series).flatMap(group =>
    group.charts.map(config => mountDiagnostic(group.id, config)));
let chartDetail;
let history = [], detail = null, selected = null, baseline = readBaseline();
let timer, requestNumber = 0, busy = false;

function mountDiagnostic(group, config) {
    const card = get('lab-chart-card').content.cloneNode(true);
    const title = card.querySelector('h4');
    title.id = 'lab-' + config.id + '-heading';
    title.textContent = config.title;
    card.querySelector('article').setAttribute('aria-labelledby', title.id);
    card.querySelector('.panel-head p').textContent = config.description;
    const legend = card.querySelector('.legend');
    legend.id = 'lab-' + config.id + '-legend';
    legend.setAttribute('aria-label', 'Ряды графика «' + config.title + '»');
    const frame = card.querySelector('.chart');
    frame.id = 'lab-' + config.id + '-chart';
    frame.querySelector('canvas').setAttribute('aria-label', 'График «' + config.title + '»');
    get('lab-' + group + '-charts').append(card);
    return { chart: new LineChart(frame.id, legend.id), config };
}

function readBaseline() {
    try { return localStorage.getItem('spacebattle-load-baseline'); } catch { return null; }
}

function pin(id) {
    baseline = id;
    try {
        if (id) localStorage.setItem('spacebattle-load-baseline', id);
        else localStorage.removeItem('spacebattle-load-baseline');
    } catch { /* Comparison remains available until reload. */ }
    render();
}

const active = () => history.find(run => !run.verdict) ?? null;

async function request(path = '', options = {}) {
    const response = await fetch(root.href + path, { cache: 'no-store', signal: AbortSignal.timeout(6000), ...options });
    if (response.status === 404 && !path) throw new Error('Включите модуль Dashboard API на сервере.');
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        const validation = data?.errors ? Object.values(data.errors).flat().join(' ') : null;
        throw new Error(data?.error ?? validation ?? 'Ответ лаборатории HTTP ' + response.status);
    }
    return data;
}

function error(message) {
    get('lab-error').hidden = !message;
    set('lab-error', message);
}

function fill(scenario) {
    for (const [name, value] of Object.entries(scenario)) {
        if (form.elements[name]) form.elements[name].value = value;
    }
}

function summaryBadge(run) {
    const badge = document.createElement('span');
    badge.className = 'lab-badge';
    badge.dataset.tone = tone[run.verdict ?? run.status] ?? 'idle';
    badge.textContent = decisions[run.verdict] ?? statuses[run.status];
    return badge;
}

function showHistory() {
    const previous = document.activeElement?.dataset?.labRun;
    renderRows('lab-history', history.map(run => {
        const view = document.createElement('button');
        view.type = 'button';
        view.className = 'button lab-history-button';
        view.textContent = run.id === selected ? 'Открыт' : 'Открыть';
        view.dataset.labRun = run.id;
        view.setAttribute('aria-pressed', String(run.id === selected));
        view.setAttribute('aria-label', 'Графики прогона от ' + clock.format(new Date(run.startedAt)));
        view.addEventListener('click', () => { selected = run.id; refresh(); });
        return [clock.format(new Date(run.startedAt)), names[run.scenario.workload],
            profiles[run.scenario.profile] + ' · ' + queues[run.scenario.queue],
            count(run.totals.completed), ms(run.totals.wait.p95), percentage(run.totals.rejectionPct), summaryBadge(run), view];
    }), 8, 'Прогонов пока нет');
    if (previous) [...get('lab-history').querySelectorAll('button')].find(button => button.dataset.labRun === previous)?.focus({ preventScroll: true });
}

let historyKey = '';
function comparisonChart({ label, unit }, values) {
    const chart = document.createElement('figure');
    chart.className = 'lab-compare-chart';
    const caption = document.createElement('figcaption');
    caption.textContent = label;
    chart.append(caption);
    const maximum = Math.max(...values.map(value => value ?? 0)) || 1;
    const comparedRuns = ['База', 'Выбранный'];
    values.forEach((value, index) => {
        const row = document.createElement('div');
        row.className = 'lab-compare-bar';
        const runLabel = document.createElement('span');
        runLabel.textContent = comparedRuns[index];
        const track = document.createElement('span');
        track.className = 'lab-compare-track';
        track.setAttribute('aria-hidden', 'true');
        const fill = document.createElement('span');
        fill.className = 'lab-compare-fill';
        fill.style.width = 100 * (value ?? 0) / maximum + '%';
        track.append(fill);
        const reading = document.createElement('span');
        reading.textContent = value == null ? '—' : precision.format(value) + unit;
        row.append(runLabel, track, reading);
        chart.append(row);
    });
    return chart;
}

function compareWith(run) {
    const base = history.find(candidate => candidate.id === baseline);
    get('lab-compare').hidden = !run || !base;
    if (!run || !base) return;
    const differing = ['workload', 'profile', 'queue', ...numbers].some(field => base.scenario[field] !== run.scenario[field]);
    set('lab-compare-note', 'База от ' + clock.format(new Date(base.startedAt)) +
        (differing ? ' · Настройки прогонов различаются' : ' · Настройки совпадают'));
    const delta = (left, right, unit = '') => left == null || right == null ? '—'
        : (right - left > 0 ? '+' : '') + precision.format(right - left) + unit;
    const comparison = loadComparison.map(metric => ({ metric, values: [metric.value(base), metric.value(run)] }));
    get('lab-compare-charts').replaceChildren(...comparison.map(({ metric, values }) => comparisonChart(metric, values)));
    renderRows('lab-compare-rows', comparison.map(({ metric, values: [left, right] }) => {
        const format = value => value == null ? '—' : precision.format(value) + metric.unit;
        return [metric.label, format(left), format(right), delta(left, right, metric.changeUnit ?? metric.unit)];
    }), 4, '');
}

function render() {
    const run = detail?.run ?? history.find(candidate => candidate.id === selected);
    const now = active();
    const flag = get('lab-status');
    flag.dataset.tone = tone[now?.status] ?? 'idle';
    set('lab-status', now ? statuses[now.status] : 'Готова к запуску');
    get('lab-start').disabled = Boolean(now || busy);
    get('lab-stop').disabled = busy || !now || now.status === 'stopping';
    get('lab-repeat').disabled = !run || Boolean(now || busy);
    get('lab-csv').disabled = !detail?.points.length;
    get('lab-baseline').disabled = run?.status !== 'complete';
    get('lab-baseline').setAttribute('aria-pressed', String(Boolean(run && run.id === baseline)));
    set('lab-baseline', run?.id === baseline && run ? 'База сравнения' : 'В базу');
    const scenario = run?.scenario;
    const totals = run?.totals;
    const progress = get('lab-progress');
    progress.max = scenario?.durationSeconds ?? 1;
    progress.value = run ? Math.min(run.elapsedSeconds, progress.max) : 0;
    set('lab-time', run ? count(run.elapsedSeconds) + ' / ' + scenario.durationSeconds + ' с' : '—');
    set('lab-run-title', run ? names[scenario.workload] : 'Текущий прогон');
    set('lab-run-subtitle', run
        ? `${profiles[scenario.profile]} · ${queues[scenario.queue]} · ${scenario.workers} пот. · ${count(scenario.rate)} команд/с пик`
        : 'Выберите сценарий и запустите нагрузку');
    set('lab-completed', count(totals?.completed));
    set('lab-p95', ms(totals?.wait.p95));
    set('lab-rejected', percentage(totals?.rejectionPct));
    set('lab-peak', count(totals?.peakDepth));
    set('lab-verdict', run
        ? [decisions[run.verdict] ?? statuses[run.status], `p95 ≤ ${ms(scenario.waitBudgetMs)}`,
            `отказы ≤ ${percentage(scenario.rejectionBudgetPct)}`,
            run.firstRejectionSeconds == null ? null : 'Первый отказ ≈ ' + elapsedClock.format(run.firstRejectionSeconds * 1000),
            totals.failed ? 'Ошибок ' + count(totals.failed) : null].filter(Boolean).join(' · ')
        : 'Здесь появится результат проверки бюджетов.');
    if (chartDetail !== detail) {
        chartDetail = detail;
        const samples = detail ? loadSamples(detail.points, detail.run.scenario) : [];
        const domain = [0, Math.max(1000, (detail?.run.scenario.durationSeconds ?? 0) * 1000, samples.at(-1)?.at ?? 0)];
        for (const [name, chart] of Object.entries(charts)) chart.update(samples, domain, configs[name]);
        for (const { chart, config } of diagnostics) chart.update(samples, domain, config);
    }
    const key = JSON.stringify([selected, history]);
    if (key !== historyKey) {
        historyKey = key;
        showHistory();
    }
    compareWith(run);
}

async function refresh() {
    clearTimeout(timer);
    const current = ++requestNumber;
    try {
        const runs = await request();
        if (current !== requestNumber) return;
        history = runs;
        const row = history.find(run => run.id === selected) ?? history[0];
        selected = row?.id ?? null;
        if (!row) detail = null;
        else if (detail?.run.id !== row.id || detail.run.status !== row.status || detail.run.elapsedSeconds !== row.elapsedSeconds) {
            const next = await request('/' + row.id);
            if (current !== requestNumber) return;
            detail = next;
        }
        render();
    } catch (failure) {
        if (current === requestNumber) {
            get('lab-start').disabled = true;
            get('lab-status').dataset.tone = 'bad';
            set('lab-status', failure.message);
        }
    } finally {
        if (current === requestNumber) timer = setTimeout(refresh, active() ? 850 : 4500);
    }
}

async function command(path, payload) {
    if (busy) return;
    busy = true;
    requestNumber++;
    clearTimeout(timer);
    error('');
    render();
    try {
        const run = await request(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-SpaceBattle-Lab': '1' },
            body: payload ? JSON.stringify(payload) : undefined
        });
        selected = run.id;
        detail = null;
    } catch (failure) {
        error(failure.message);
    } finally {
        busy = false;
        await refresh();
    }
}

form.addEventListener('submit', event => {
    event.preventDefault();
    if (active() || get('lab-start').disabled) return;
    const payload = Object.fromEntries(new FormData(form));
    for (const field of numbers) payload[field] = Number(payload[field]);
    command('', payload);
});
for (const button of document.querySelectorAll('[data-lab-preset]'))
    button.addEventListener('click', () => fill(presets[button.dataset.labPreset]));
get('lab-stop').addEventListener('click', () => { if (active()) command('/' + active().id + '/stop'); });
get('lab-repeat').addEventListener('click', () => {
    if (!detail || active()) return;
    fill(detail.run.scenario);
    form.requestSubmit();
});
get('lab-baseline').addEventListener('click', () => pin(baseline === selected ? null : selected));
get('lab-unpin').addEventListener('click', () => pin(null));
get('lab-csv').addEventListener('click', () => {
    if (!detail?.points.length) return;
    const { run, points } = detail;
    const lines = ['run,elapsed_seconds,interval_seconds,draining,offered,accepted,completed,rejected,failed,depth,peak_depth,wait_p50_ms,wait_p95_ms,wait_p99_ms,work_p95_ms,marked_wait_p95_ms'];
    for (const p of points) {
        const c = p.counts;
        lines.push([run.id, p.elapsedSeconds, p.seconds, p.draining, c.offered, c.accepted, c.completed, c.rejected, c.failed,
            p.depth, c.peakDepth, c.wait.p50, c.wait.p95, c.wait.p99, c.work.p95, c.priorityWait.p95].join(','));
    }
    const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'spacebattle-load-' + run.id.slice(0, 8) + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});
render();
refresh();
