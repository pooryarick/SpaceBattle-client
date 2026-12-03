const get = id => document.getElementById(id);
const set = (id, value) => { if (get(id).textContent !== value) get(id).textContent = value; };
const countFormat = new Intl.NumberFormat('ru-RU');
const decimalFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const axisFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const minuteClock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const secondClock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dashboardClocks = { secondClock, minuteClock };
const count = n => n == null ? '—' : countFormat.format(n);
const decimal = n => n == null ? '—' : decimalFormat.format(n);
const dashboardTooltipValue = decimal;
const ms = n => n == null ? '—' : `${decimal(n)} мс`;
const pct = n => n == null ? '—' : `${decimal(n)} %`;
const mib = n => n / (1024 ** 2);
const sum = (items, field) => items.reduce((total, item) => total + item[field], 0);
const colors = { mint: '#58e2b7', blue: '#7faeff', violet: '#ac9afb', amber: '#f1bc72', red: '#fa8fa4' };
const stateNames = {
    Created: 'Запуск', Running: 'Работает', Moving: 'Переносится',
    Moved: 'Перенесена', Stopping: 'Останавливается', Stopped: 'Остановлен', Faulted: 'Сбой'
};
const httpFields = ['completed', 'success', 'clientErrors', 'serverErrors', 'unavailable', 'cancelled', 'totalMs'];
const state = { minutes: 5, paused: false, frozenAt: null, points: [], view: [], data: null, resource: 'cpu', engine: 'wait' };

function mergeHttp(intervals, limits) {
    const totals = { completed: 0, success: 0, clientErrors: 0, serverErrors: 0, unavailable: 0, cancelled: 0, totalMs: 0 };
    const histogram = Array(limits.length + 1).fill(0);
    let maxMs = 0;
    for (const interval of intervals) {
        if (!interval) continue;
        for (const field of httpFields) totals[field] += interval[field];
        interval.histogram.forEach((value, i) => { histogram[i] += value; });
        maxMs = Math.max(maxMs, interval.maxMs);
    }
    function percentile(p) {
        if (!totals.completed) return null;
        const target = Math.ceil(p * totals.completed);
        let seen = 0;
        for (const [i, frequency] of histogram.entries()) {
            seen += frequency;
            if (seen >= target) return Math.min(maxMs, limits[i] ?? maxMs);
        }
        return maxMs;
    }
    return {
        ...totals, maxMs: totals.completed ? maxMs : null,
        meanMs: totals.completed ? totals.totalMs / totals.completed : null,
        p50: percentile(.50), p95: percentile(.95), p99: percentile(.99)
    };
}

function setupCanvas(canvas) {
    const { width, height } = canvas.getBoundingClientRect();
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const pixels = [Math.round(width * scale), Math.round(height * scale)];
    if (canvas.width !== pixels[0] || canvas.height !== pixels[1]) [canvas.width, canvas.height] = pixels;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
}

function trace(ctx, points, value, x, y, color, maxGap, width = 1.65) {
    ctx.beginPath();
    let previous = null;
    for (const point of points) {
        const current = value(point);
        if (current == null) { previous = null; continue; }
        const hasNext = previous && point.at - previous.at <= maxGap;
        if (hasNext) ctx.lineTo(x(point), y(current));
        else {
            ctx.moveTo(x(point) - .6, y(current));
            ctx.lineTo(x(point) + .6, y(current));
            ctx.moveTo(x(point), y(current));
        }
        previous = point;
    }
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.stroke();
}

function niceMax(value) {
    const base = 10 ** Math.floor(Math.log10(value));
    return ([1, 2, 2.5, 5, 10].find(step => step * base >= value) ?? 10) * base;
}

class LineChart {
    constructor(id, legendId) {
        this.element = get(id);
        this.canvas = this.element.querySelector('canvas');
        this.canvas.tabIndex = 0;
        this.canvas.title = 'Используйте стрелки ← и → для просмотра замеров';
        this.legend = get(legendId);
        this.empty = this.element.querySelector('.chart-empty');
        this.tip = this.element.querySelector('.chart-tip');
        this.points = [];
        this.hidden = new Set();
        this.selected = null;
        this.canvas.addEventListener('pointermove', event => {
            if (!this.scale || !this.points.length) return;
            const nearest = this.points.reduce((best, point, i) =>
                Math.abs(this.scale(point) - event.offsetX) < Math.abs(this.scale(this.points[best]) - event.offsetX) ? i : best, 0);
            if (nearest !== this.selected) { this.selected = nearest; this.draw(); }
        });
        this.canvas.addEventListener('pointerleave', () => this.clearSelection());
        this.canvas.addEventListener('blur', () => this.clearSelection());
        this.canvas.addEventListener('keydown', event => {
            if (event.key === 'Escape') this.clearSelection();
            if (!this.points.length || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            const delta = event.key === 'ArrowLeft' ? -1 : 1;
            this.selected = this.selected == null ? this.points.length - 1
                : Math.min(this.points.length - 1, Math.max(0, this.selected + delta));
            this.draw();
            this.canvas.setAttribute('aria-label', `${this.label}. ${this.tip.innerText.replaceAll('\n', ', ')}`);
        });
        this.label = this.canvas.getAttribute('aria-label');
        new ResizeObserver(() => this.draw()).observe(this.element);
    }

    clearSelection() {
        this.selected = null;
        this.canvas.setAttribute('aria-label', this.label);
        this.draw();
    }

    update(points, domain, config) {
        const selectedAt = this.points[this.selected]?.at;
        this.points = points;
        const index = points.findIndex(point => point.at === selectedAt);
        this.selected = index < 0 ? null : index;
        this.domain = domain;
        if (this.config !== config) {
            this.config = config;
            this.legend.replaceChildren(...config.series.map(series => {
                const button = document.createElement('button');
                button.type = 'button';
                const swatch = document.createElement('span');
                swatch.className = 'legend-swatch';
                swatch.style.color = series.color;
                button.append(swatch, series.label);
                button.setAttribute('aria-pressed', String(!this.hidden.has(series)));
                button.addEventListener('click', () => {
                    if (!this.hidden.delete(series)) this.hidden.add(series);
                    button.setAttribute('aria-pressed', String(!this.hidden.has(series)));
                    this.draw();
                });
                return button;
            }));
        }
        this.draw();
    }

    draw() {
        if (!this.config) return;
        const { ctx, width, height } = setupCanvas(this.canvas);
        if (width < 80 || height < 70) return;
        const { series, floor, unit, emptyText } = this.config;
        const active = series.filter(item => !this.hidden.has(item));
        let maximum = floor;
        let hasValues = false;
        for (const item of active) for (const point of this.points) {
            const value = item.value(point);
            if (value == null) continue;
            hasValues = true;
            maximum = Math.max(maximum, value);
        }
        const limit = niceMax(maximum);
        const left = width < 400 ? 42 : 47;
        const right = width - 15;
        const top = 13;
        const bottom = height - 26;
        const [start, end] = this.domain;
        const plotWidth = right - left;
        const x = point => left + (point.at - start) / (end - start) * plotWidth;
        const y = value => bottom - value / limit * (bottom - top);
        this.scale = x;
        ctx.lineWidth = 1;
        ctx.font = '10px Consolas, monospace';
        ctx.fillStyle = '#8998b3';
        ctx.strokeStyle = '#273044';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (let i = 0; i <= 4; i++) {
            const value = limit * i / 4;
            const position = Math.round(y(value)) + .5;
            ctx.beginPath();
            ctx.moveTo(left, position);
            ctx.lineTo(right, position);
            ctx.stroke();
            ctx.fillText(axisFormat.format(value), left - 7, position);
        }
        ctx.textBaseline = 'top';
        const divisions = width < 370 ? 3 : 5;
        const { secondClock, minuteClock } = this.config.clocks ?? dashboardClocks;
        const clock = end - start < 150_000 ? secondClock : minuteClock;
        for (let i = 0; i <= divisions; i++) {
            ctx.textAlign = i === 0 ? 'left' : i === divisions ? 'right' : 'center';
            ctx.fillText(clock.format(start + (end - start) * i / divisions), left + plotWidth * i / divisions, bottom + 8);
        }
        this.empty.hidden = hasValues;
        this.empty.textContent = !active.length ? 'Включите ряд в легенде'
            : this.points.length ? emptyText : 'Ожидание данных';
        this.tip.hidden = true;
        if (!hasValues) return;
        active.forEach(item => trace(ctx, this.points, item.value, x, y, item.color, (state.data?.stepSeconds ?? 2) * 3000));
        const point = this.points[this.selected];
        if (!point) return;
        const position = Math.round(x(point)) + .5;
        ctx.strokeStyle = '#66748f';
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(position, top);
        ctx.lineTo(position, bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        const time = document.createElement('time');
        time.textContent = secondClock.format(point.at);
        const { tooltipValue: decimal = dashboardTooltipValue } = this.config;
        this.tip.replaceChildren(time, ...active.map(item => {
            const row = document.createElement('span');
            const value = item.value(point);
            row.style.color = item.color;
            row.textContent = `${item.label} · ${value == null ? '—' : decimal(value) + unit}`;
            return row;
        }));
        this.tip.hidden = false;
        this.tip.style.left = `${Math.min(Math.max(4, position + 8), width - this.tip.offsetWidth - 4)}px`;
    }
}

const series = (label, color, value) => ({ label, color, value });
const chartConfigs = {
    latency: { unit: ' мс', floor: .1, emptyText: 'За этот период HTTP-ответов нет', series: [
        series('p50', colors.mint, p => p.total.p50), series('p95', colors.blue, p => p.total.p95),
        series('p99', colors.violet, p => p.total.p99)
    ] },
    traffic: { unit: ' / с', floor: 1, emptyText: 'Нет данных', series: [
        series('Всего', colors.mint, p => p.rps), series('4xx', colors.amber, p => p.total.clientErrors / p.seconds),
        series('5xx', colors.red, p => p.total.serverErrors / p.seconds)
    ] },
    cpu: { unit: ' %', floor: 1, emptyText: 'Нет данных', series: [
        series('CPU процесса', colors.blue, p => p.cpuPct), series('Занятость потоков', colors.mint, p => p.workerBusyPct)
    ] },
    memory: { unit: ' МиБ', floor: 4, emptyText: 'Нет данных', series: [
        series('RSS', colors.violet, p => mib(p.rssBytes)), series('Куча .NET', colors.mint, p => mib(p.managedBytes)),
        series('Частная', colors.blue, p => mib(p.privateBytes))
    ] },
    wait: { unit: ' мс', floor: .1, emptyText: 'Команды ещё не выполнялись', series: [
        series('Среднее ожидание', colors.amber, p => p.waitMs), series('Средний квант', colors.blue, p => p.quantumMs)
    ] },
    queue: { unit: '', floor: 4, emptyText: 'Нет данных', series: [
        series('Во входящих очередях', colors.violet, p => p.queueDepth), series('Активные HTTP', colors.mint, p => p.inFlight)
    ] }
};
const charts = Object.fromEntries(['latency', 'resource', 'traffic', 'engine'].map(
    name => [name, new LineChart(`${name}-chart`, `${name}-legend`)]
));

function renderSparks() {
    const points = state.view.slice(-60);
    const specs = [
        ['traffic', p => p.rps, colors.mint, 1], ['latency', p => p.total.p95, colors.blue, .1],
        ['cpu', p => p.cpuPct, colors.blue, .1], ['memory', p => mib(p.rssBytes), colors.violet, 1],
        ['overload', p => p.total.unavailable, colors.amber, 1]
    ];
    for (const [id, value, color, floor] of specs) {
        const { ctx, width, height } = setupCanvas(get(`spark-${id}`));
        if (!points.length) continue;
        const maximum = Math.max(floor, ...points.map(p => value(p) ?? 0));
        const elapsed = Math.max(1, points.at(-1).at - points[0].at);
        trace(ctx, points, value, p => 1 + (p.at - points[0].at) / elapsed * (width - 2),
            n => height - 2 - n / maximum * (height - 5), color, (state.data?.stepSeconds ?? 2) * 3000, 1.3);
    }
}

function renderRows(id, data, headers, empty) {
    const body = get(id);
    if (!data.length) {
        const tr = document.createElement('tr');
        const td = tr.insertCell();
        td.colSpan = headers;
        td.className = 'table-empty';
        td.textContent = empty;
        body.replaceChildren(tr);
        return;
    }
    body.replaceChildren(...data.map(row => {
        const tr = document.createElement('tr');
        row.forEach(value => tr.insertCell().append(value));
        return tr;
    }));
}

function marked(text, className) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
}

function statusWord(state) {
    const node = marked(stateNames[state] ?? state, 'table-state');
    node.dataset.state = state;
    return node;
}

function renderRuntime(data, latest) {
    const runtime = data?.runtime;
    set('server-state', runtime ? `Сервер · ${stateNames[runtime.state] ?? runtime.state}` : 'Ожидание данных движка');
    if (data && latest) {
        const seconds = Math.max(0, Math.floor((latest.at - data.startedAt) / 1000));
        set('server-uptime', `Аптайм ${Math.floor(seconds / 3600)} ч ${Math.floor(seconds / 60) % 60} мин`);
        set('sample-rate', `Замер каждые ${data.stepSeconds} с`);
        const mode = data.queueMode === 'priority' ? 'Приоритетная' : 'FIFO';
        set('engine-config', `${mode} очередь · лимит ${count(data.inboxCapacity)} · квант ${ms(data.quantumBudgetMs)}`);
    } else {
        set('server-uptime', '');
        set('sample-rate', '');
        set('engine-config', '—');
    }
    renderRows('worker-rows', (runtime?.workers ?? []).map(worker => [
        worker.threadId ? `${worker.id} · #${worker.threadId}` : worker.id, statusWord(worker.state), count(worker.games),
        worker.queueDepth == null ? '—' : `${count(worker.queueDepth)} / ${count(data.inboxCapacity)}`, pct(worker.busyPct),
        count(worker.inboxCommands), count(worker.scheduledCommands), marked(count(worker.rejected), worker.rejected ? 'warn' : '')
    ]), 8, runtime ? 'Нет игровых потоков' : 'Ожидание данных');
    renderRows('game-rows', (runtime?.games ?? []).map(game => [
        game.id, statusWord(game.state), game.worker ?? '—', count(game.queueDepth), count(game.commands),
        count(game.quanta), marked(count(game.overruns), game.overruns ? 'warn' : ''), ms(game.quantumMs), ms(game.waitMs)
    ]), 9, runtime ? 'Нет загруженных игр' : 'Ожидание данных');
}

function render() {
    const data = state.data;
    const endAt = state.frozenAt ?? state.points.at(-1)?.at ?? Date.now();
    const cutoff = endAt - state.minutes * 60_000;
    const points = state.points.filter(point => point.at >= cutoff && point.at <= endAt);
    state.view = points;
    const latest = points.at(-1);
    const startAt = Math.max(cutoff, Math.min(points[0]?.at ?? cutoff, data?.startedAt ?? cutoff));
    const domain = [Math.min(startAt, endAt - 10_000), endAt];
    charts.latency.update(points, domain, chartConfigs.latency);
    charts.resource.update(points, domain, chartConfigs[state.resource]);
    charts.traffic.update(points, domain, chartConfigs.traffic);
    charts.engine.update(points, domain, chartConfigs[state.engine]);
    renderSparks();
    get('export').disabled = !latest;
    renderRuntime(state.paused ? state.frozenData ?? data : data, latest);
    set('sample-time', latest ? `Последний замер ${secondClock.format(latest.at)}` : 'Последний замер —');
    if (!latest) {
        for (const id of ['traffic', 'latency', 'cpu', 'memory', 'overload', 'gc', 'gc-pause', 'pool-threads',
            'pool-queue', 'game-commands', 'game-quanta', 'game-overruns', 'runtime-errors']) set(id, '—');
        set('traffic-detail', 'запросов / с');
        set('latency-detail', 'за выбранный период');
        set('cpu-detail', 'доля доступных CPU');
        set('memory-detail', 'резидентная память');
        set('overload-detail', 'за выбранный период');
        renderRows('route-rows', [], 13, 'Ожидание данных');
        return;
    }

    const seconds = sum(points, 'seconds');
    const total = mergeHttp(points.flatMap(point => point.http), data.bucketLimitsMs);
    set('traffic', decimal(latest.rps));
    set('traffic-detail', `${count(latest.inFlight)} в работе · ${count(total.completed + total.cancelled)} за период`);
    set('latency', ms(total.p95));
    set('latency-detail', `p99 ${ms(total.p99)} · ${count(total.completed)} ответов`);
    set('cpu', pct(latest.cpuPct));
    set('cpu-detail', `${count(data.logicalProcessors)} логич. CPU`);
    set('memory', `${decimal(mib(latest.rssBytes))} МиБ`);
    set('memory-detail', `Куча .NET ${decimal(mib(latest.managedBytes))} МиБ`);
    set('overload', count(total.unavailable));
    set('overload-detail', `${count(total.serverErrors)} ответов 5xx`);
    set('gc', ['gc0', 'gc1', 'gc2'].map(field => count(sum(points, field))).join(' / '));
    set('gc-pause', ms(sum(points, 'gcPauseMs')));
    set('pool-threads', count(latest.poolThreads));
    set('pool-queue', count(latest.poolQueue));
    set('game-commands', count(sum(points, 'gameCommands')));
    set('game-quanta', count(sum(points, 'quanta')));
    set('game-overruns', count(sum(points, 'overruns')));
    set('runtime-errors', count(sum(points, 'runtimeErrors')));
    renderRows('route-rows', data.routes.map((label, index) => {
        const route = mergeHttp(points.map(point => point.http[index]), data.bucketLimitsMs);
        const [method, path] = label.split(' ');
        const routeLabel = document.createElement('span');
        routeLabel.append(marked(method, 'verb'), path);
        return [
            routeLabel, count(route.completed), decimal((route.completed + route.cancelled) / seconds),
            count(route.success), count(route.clientErrors), marked(count(route.serverErrors), route.serverErrors ? 'bad' : ''),
            marked(count(route.unavailable), route.unavailable ? 'warn' : ''), count(route.cancelled),
            ms(route.meanMs), ms(route.p50), ms(route.p95), ms(route.p99), ms(route.maxMs)
        ];
    }), 13, 'Нет маршрутов');
}

function connection(status, label, message = '') {
    get('connection').dataset.state = status;
    set('connection-label', label);
    get('notice').hidden = !message;
    set('notice', message);
}

let timer;
let pending;
async function refresh(reload = false) {
    clearTimeout(timer);
    pending?.abort();
    const request = new AbortController();
    pending = request;
    const timeout = setTimeout(() => request.abort('timeout'), 8_000);
    const query = new URLSearchParams({ minutes: String(state.minutes) });
    if (state.paused && state.frozenAt != null) query.set('until', String(state.frozenAt));
    if (!reload && state.data) {
        query.set('epoch', state.data.epoch);
        query.set('after', String(state.points.at(-1)?.sequence ?? 0));
    }
    try {
        const response = await fetch(`./api?${query}`, { cache: 'no-store', signal: request.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const { points, ...data } = await response.json();
        if (pending !== request) return;
        const restarted = state.data && state.data.epoch !== data.epoch;
        if (restarted && state.paused && state.frozenAt != null) {
            state.frozenAt = null;
            refresh(true);
            return;
        }
        const result = points.map(point => {
            const total = mergeHttp(point.http, data.bucketLimitsMs);
            return { ...point, total, rps: (total.completed + total.cancelled) / point.seconds };
        });
        if (state.paused && reload && !restarted) {
            const combined = new Map(state.points.concat(result).map(point => [point.sequence, point]));
            state.points = [...combined.values()].sort((a, b) => a.sequence - b.sequence).slice(-1800);
        } else {
            state.points = (reload || restarted ? result : state.points.concat(result)).slice(-1800);
        }
        state.data = data;
        if (state.paused && state.frozenAt == null) {
            state.frozenAt = state.points.at(-1)?.at ?? null;
            state.frozenData = data;
        }
        connection(state.paused ? 'paused' : state.points.length ? 'live' : 'loading',
            state.paused ? 'Пауза' : state.points.length ? 'В эфире' : 'Первый замер');
        render();
    } catch (error) {
        if (pending !== request || request.signal.aborted && request.signal.reason !== 'timeout') return;
        const detail = request.signal.reason === 'timeout' ? 'Истекло время ожидания.' : error.message;
        connection('error', 'Нет данных', `Не удалось получить свежие метрики. ${detail}`);
    } finally {
        clearTimeout(timeout);
        if (pending === request) {
            pending = null;
            if (!state.paused) timer = setTimeout(refresh, (state.data?.stepSeconds ?? 2) * 1000);
        }
    }
}

get('pause').addEventListener('click', () => {
    state.paused = !state.paused;
    get('pause').setAttribute('aria-pressed', String(state.paused));
    set('pause', state.paused ? 'Продолжить' : 'Пауза');
    if (state.paused) {
        clearTimeout(timer);
        pending?.abort();
        pending = null;
        state.frozenAt = state.points.at(-1)?.at ?? null;
        state.frozenData = state.data;
        connection('paused', 'Пауза');
    } else {
        state.frozenAt = state.frozenData = null;
        refresh();
    }
});
document.querySelectorAll('input[name="minutes"]').forEach(input => input.addEventListener('change', () => {
    state.minutes = Number(input.value);
    render();
    refresh(true);
}));

function selectMode(first, second, key, firstValue, secondValue) {
    for (const [id, value] of [[first, firstValue], [second, secondValue]]) {
        get(id).addEventListener('click', () => {
            state[key] = value;
            get(first).setAttribute('aria-pressed', String(value === firstValue));
            get(second).setAttribute('aria-pressed', String(value === secondValue));
            set('engine-chart-unit', state.engine === 'wait' ? 'Ожидание команды и время кванта · мс' : 'Глубина очереди и активные запросы');
            render();
        });
    }
}
selectMode('show-cpu', 'show-memory', 'resource', 'cpu', 'memory');
selectMode('show-wait', 'show-queue', 'engine', 'wait', 'queue');

get('export').addEventListener('click', () => {
    const columns = {
        timestamp_utc: p => new Date(p.at).toISOString(), sample_seconds: p => p.seconds, http_rps: p => p.rps,
        http_completed: p => p.total.completed, http_2xx: p => p.total.success, http_4xx: p => p.total.clientErrors,
        http_5xx: p => p.total.serverErrors, http_503: p => p.total.unavailable, http_cancelled: p => p.total.cancelled,
        http_in_flight: p => p.inFlight, http_mean_ms: p => p.total.meanMs, http_p50_ms: p => p.total.p50,
        http_p95_ms: p => p.total.p95, http_p99_ms: p => p.total.p99, http_max_ms: p => p.total.maxMs,
        cpu_pct: p => p.cpuPct, rss_bytes: p => p.rssBytes, managed_bytes: p => p.managedBytes, private_bytes: p => p.privateBytes,
        gc_gen0: p => p.gc0, gc_gen1: p => p.gc1, gc_gen2: p => p.gc2, gc_pause_ms: p => p.gcPauseMs,
        pool_threads: p => p.poolThreads, pool_queue: p => p.poolQueue, worker_busy_pct: p => p.workerBusyPct,
        worker_inbox_depth: p => p.queueDepth, game_commands: p => p.gameCommands, game_quanta: p => p.quanta,
        game_overruns: p => p.overruns, quantum_mean_ms: p => p.quantumMs, queue_wait_mean_ms: p => p.waitMs,
        timed_game_messages: p => p.timedMessages, runtime_errors: p => p.runtimeErrors
    };
    const values = Object.values(columns);
    const rows = [Object.keys(columns).join(','), ...state.view.map(point => values.map(read => read(point) ?? '').join(','))];
    const url = URL.createObjectURL(new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `spacebattle-${new Date(state.view.at(-1).at).toISOString().replace(/[:.]/g, '-')}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});

function syncNavigation() {
    const links = [...document.querySelectorAll('nav a')];
    const active = links.findLast(link => document.querySelector(link.hash).getBoundingClientRect().top <= 120) ?? links[0];
    links.forEach(link => link === active ? link.setAttribute('aria-current', 'location') : link.removeAttribute('aria-current'));
}
window.addEventListener('scroll', syncNavigation, { passive: true });
window.addEventListener('resize', renderSparks, { passive: true });
syncNavigation();
render();
refresh();

export { LineChart, colors, series, renderRows };
