import { gamePath } from './api.mjs';
import { startingRules, proposalFleets, proposalMeteors } from './lobby-rules.mjs';
import { readLobby } from './lobby-status.mjs';
import { callGame, chooseGame, enterCreatedGame, getSession, observeSession } from './session.mjs';
import { byId, showPage } from './shell.mjs';

const form = byId('lobby-form');
const output = byId('lobby-message');
const path = session => gamePath(session.game) + '/rules';
let current = null;
let lobbyStatus = 'unknown';
let visible = location.hash === '#lobby';
let busy = false;
let canCreateGame = false;
let pending;
let timer;

function feedback(text, error = false) {
    output.textContent = text;
    output.dataset.error = String(error);
}

function render() {
    const session = getSession();
    const archived = lobbyStatus === 'archived';
    byId('lobby-meta').textContent = session ? `Партия ${session.game} · ${session.player}` : 'Войдите, чтобы подключиться к партии.';
    byId('lobby-login').hidden = Boolean(session);
    byId('lobby-switch-game').hidden = !session;
    const newGame = byId('lobby-new-game');
    newGame.hidden = !canCreateGame;
    newGame.disabled = busy;
    byId('lobby-propose').disabled = !session || lobbyStatus === 'unknown' || archived || busy || Boolean(current?.hasStarted);
    const confirmed = current?.confirmedBy ?? [];
    const fleets = proposalFleets(current);
    const players = fleets.length ? fleets : confirmed.map(player => [player, []]);
    const ready = confirmed.length >= (fleets.length || 2);
    byId('revision').textContent = current ? `Версия ${current.revision}` : '';
    byId('proposal-detail').textContent = archived ? 'Партия завершена. Итог сохранён.' : current?.hasStarted ? 'Бой начался.' : current
        ? `Подтверждений ${confirmed.length} из ${fleets.length || 2}`
        : lobbyStatus === 'room' ? 'Лобби создано. Предложите состав флота.' : 'В этой партии пока нет предложения.';
    byId('proposal-meteors').hidden = !current;
    byId('proposal-meteors').textContent = proposalMeteors(current) ? 'Метеориты включены' : 'Метеориты отключены';
    byId('lobby-confirm').disabled = !current || busy || current.hasStarted || confirmed.includes(session?.player);
    byId('lobby-start').disabled = !current || busy || current.hasStarted || !ready;
    const enter = byId('lobby-enter');
    enter.hidden = !archived && !current?.hasStarted;
    enter.textContent = archived ? 'Посмотреть итог' : 'Перейти к бою';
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
    if (!session || !visible || lobbyStatus === 'archived' || (busy && !manual)) return;
    const handle = new AbortController();
    pending = handle;
    try {
        const { status, proposal } = await readLobby(callGame, session.game, {
            signal: handle.signal, inspectBattle: manual || lobbyStatus !== 'missing'
        });
        if (pending !== handle || getSession() !== session) return;
        current = proposal;
        lobbyStatus = status;
        if (status === 'archived') feedback('Для новой игры выберите другой ID партии, доступный обоим пилотам.');
    } catch (error) {
        if (pending !== handle || handle.signal.aborted || getSession() !== session) return;
        if (!output.textContent) feedback(error.message, true);
    } finally {
        if (pending === handle) {
            pending = null;
            render();
            if (visible && getSession() === session && lobbyStatus !== 'archived') timer = setTimeout(refresh, 1400);
        }
    }
}

async function update(operation, success, { newGame = false } = {}) {
    const session = getSession();
    const available = newGame ? canCreateGame : lobbyStatus === 'room' || lobbyStatus === 'missing';
    if (!session || busy || !available) return;
    busy = true;
    pending?.abort();
    pending = null;
    feedback('Сохраняю…');
    render();
    try {
        const next = await operation(session);
        if (getSession() === (next ?? session)) feedback(success);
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
    const meteors = form.elements.meteors.checked;
    update(async session => {
        const rules = startingRules(session.player, opponent, preset, meteors);
        if (lobbyStatus === 'missing') {
            await callGame(path(session) + '/lobby', { method: 'POST', data: [session.player, opponent] });
            if (getSession() !== session) return;
            lobbyStatus = 'room';
        }
        await callGame(path(session), { method: 'PUT', data: rules });
    }, 'Флот предложен. Оба пилота должны подтвердить эту версию.');
});

byId('lobby-new-game').addEventListener('click', () => {
    const opponent = form.elements.opponent.value.trim();
    if (!opponent || opponent === getSession()?.player) {
        feedback('Укажите ID второго пилота.', true);
        form.elements.opponent.focus();
        return;
    }

    update(async session => {
        const { data } = await callGame('/local/games', { method: 'POST', data: { opponent } });
        if (getSession() !== session) return;
        const next = enterCreatedGame(data.gameId, data.accessToken);
        form.elements.opponent.value = opponent;
        return next;
    }, 'Партия создана. Отправьте приглашение второму пилоту и предложите флот.', { newGame: true });
});

byId('lobby-confirm').addEventListener('click', () => {
    const revision = current?.revision;
    if (revision == null) return;
    update(async session => {
        await callGame(`${path(session)}/${revision}/confirm`, { method: 'POST' });
    }, 'Вы подтвердили условия боя.');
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
byId('lobby-switch-game').addEventListener('click', chooseGame);

async function checkNewGames(session) {
    try { await callGame('/local/games'); }
    catch { return; }
    if (getSession() !== session) return;
    canCreateGame = true;
    render();
}

observeSession(session => {
    current = null;
    lobbyStatus = 'unknown';
    canCreateGame = false;
    form.reset();
    feedback('');
    render();
    refresh();
    if (session) checkNewGames(session);
});
document.addEventListener('play:navigation', event => {
    visible = event.detail === 'lobby';
    refresh();
});
