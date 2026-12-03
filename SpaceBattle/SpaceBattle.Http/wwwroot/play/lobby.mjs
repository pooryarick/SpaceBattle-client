import { gamePath } from './api.mjs';
import { startingRules, proposalFleets } from './lobby-rules.mjs';
import { callGame, getSession, observeSession } from './session.mjs';
import { byId, showPage } from './shell.mjs';

const form = byId('lobby-form');
const output = byId('lobby-message');
const path = session => gamePath(session.game) + '/rules';
let current = null;
let lobbyExists = false;
let visible = location.hash === '#lobby';
let busy = false;
let known = false;
let pending;
let timer;

function feedback(text, error = false) {
    output.textContent = text;
    output.dataset.error = String(error);
}

function render() {
    const session = getSession();
    byId('lobby-meta').textContent = session ? `Партия ${session.game} · ${session.player}` : 'Войдите, чтобы подключиться к партии.';
    byId('lobby-login').hidden = Boolean(session);
    byId('lobby-propose').disabled = !session || !known || busy || Boolean(current?.hasStarted);
    const confirmed = current?.confirmedBy ?? [];
    const fleets = proposalFleets(current);
    const players = fleets.length ? fleets : confirmed.map(player => [player, []]);
    const ready = confirmed.length >= (fleets.length || 2);
    byId('revision').textContent = current ? `Версия ${current.revision}` : '';
    byId('proposal-detail').textContent = current?.hasStarted ? 'Бой начался.' : current
        ? `Подтверждений ${confirmed.length} из ${fleets.length || 2}`
        : lobbyExists ? 'Лобби создано. Предложите состав флота.' : 'В этой партии пока нет предложения.';
    byId('lobby-confirm').disabled = !current || busy || current.hasStarted || confirmed.includes(session?.player);
    byId('lobby-start').disabled = !current || busy || current.hasStarted || !ready;
    byId('lobby-enter').hidden = !current?.hasStarted;
    byId('participants').replaceChildren(...players.map(([player, ships]) => {
        const row = document.createElement('li');
        const name = document.createElement('strong');
        name.textContent = `${player}${ships.length ? ' · ' + ships.length + ' кор.' : ''}`;
        const status = document.createElement('span');
        status.textContent = confirmed.includes(player) ? 'Подтвердил' : 'Ожидание';
        row.append(name, status);
        return row;
    }));
    const rival = fleets.find(([player]) => player !== session?.player)?.[0];
    if (rival && !form.elements.opponent.value) form.elements.opponent.value = rival;
}

async function refresh(manual = false) {
    clearTimeout(timer);
    pending?.abort();
    const session = getSession();
    if (!session || !visible || (busy && !manual)) return;
    const handle = new AbortController();
    pending = handle;
    try {
        const { data } = await callGame(path(session), { signal: handle.signal });
        if (pending !== handle || getSession() !== session) return;
        current = data;
        lobbyExists = true;
        known = true;
    } catch (error) {
        if (pending !== handle || handle.signal.aborted || getSession() !== session) return;
        if (error.status === 404) {
            current = null;
            lobbyExists = false;
            known = true;
        } else if (!output.textContent) feedback(error.message, true);
    } finally {
        if (pending === handle) {
            pending = null;
            render();
            if (visible && getSession() === session) timer = setTimeout(refresh, 1400);
        }
    }
}

async function update(operation, success) {
    const session = getSession();
    if (!session || busy) return;
    busy = true;
    pending?.abort();
    pending = null;
    feedback('Сохраняю…');
    render();
    try {
        await operation(session);
        if (getSession() === session) feedback(success);
    } catch (error) {
        if (getSession() === session) feedback(error.message, true);
    } finally {
        busy = false;
        await refresh(true);
        render();
    }
}

form.addEventListener('submit', event => {
    event.preventDefault();
    const opponent = form.elements.opponent.value.trim();
    const preset = form.elements.preset.value;
    update(async session => {
        const rules = startingRules(session.player, opponent, preset);
        if (!lobbyExists) {
            await callGame(path(session) + '/lobby', { method: 'POST', data: [session.player, opponent] });
            if (getSession() !== session) return;
            lobbyExists = true;
        }
        await callGame(path(session), { method: 'PUT', data: rules });
    }, 'Флот предложен. Оба пилота должны подтвердить эту версию.');
});

byId('lobby-confirm').addEventListener('click', () => {
    const revision = current?.revision;
    if (revision == null) return;
    update(session => callGame(`${path(session)}/${revision}/confirm`, { method: 'POST' }), 'Вы подтвердили условия боя.');
});

byId('lobby-start').addEventListener('click', () => {
    const revision = current?.revision;
    if (revision == null) return;
    update(async session => {
        await callGame(`${path(session)}/${revision}/start`, { method: 'POST' });
        if (getSession() === session) byId('open-live')?.click();
        showPage('battle');
    }, 'Бой начался.');
});

byId('lobby-enter').addEventListener('click', () => byId('open-live')?.click());

observeSession(() => {
    current = null;
    lobbyExists = known = false;
    form.reset();
    feedback('');
    render();
    refresh();
});
document.addEventListener('play:navigation', event => {
    visible = event.detail === 'lobby';
    refresh();
});
