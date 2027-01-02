import { gamePath } from './api.mjs';
import { startingRules, proposalFleets, proposalMeteors } from './lobby-rules.mjs';
import { readLobby } from './lobby-status.mjs';
import { lobbyStep } from './lobby-step.mjs';
import { createRulesEditor } from './rules-editor.mjs';
import { proposalDraft } from './rules-draft.mjs';
import { callGame, chooseGame, enterCreatedGame, getSession, observeSession } from './session.mjs';
import { announce, byId } from './shell.mjs';

const form = byId('lobby-form');
const output = byId('lobby-message');
const abortButton = byId('lobby-abort');
const createPanel = byId('lobby-create');
const createForm = byId('lobby-create-form');
const createButton = byId('lobby-new-game');
const createSubmit = byId('lobby-create-submit');
const createCancel = byId('lobby-create-cancel');
const createFeedback = byId('lobby-create-feedback');
const path = session => gamePath(session.game) + '/rules';
const directions = {
    loading: 'Загружаем состояние лобби…',
    propose: 'Загрузите программу и предложите правила боя.',
    confirm: 'Проверьте состав флота и подтвердите предложенные правила.',
    wait: 'Вы подтвердили правила. Ждём второго игрока.',
    start: 'Оба игрока согласились. Бой можно начать, когда загружены обе программы.',
    battle: 'Сервер проводит бой. Запись станет доступна после завершения.',
    finished: 'Бой завершён. Можно посмотреть запись.'
};
let current = null;
let lobbyStatus = 'unknown';
let visible = location.hash === '#lobby';
let busy = false;
let abortRequested = false;
let canCreateGame = false;
let pending;
let timer;
const editor = createRulesEditor({ request: callGame, template: rulesFromForm });

function rulesFromForm(preset = form.elements.preset.value, meteors = form.elements.meteors.checked) {
    return startingRules(getSession()?.player, form.elements.opponent.value.trim(),
        preset, meteors);
}

function feedback(text, error = false, target = output) {
    target.textContent = text;
    target.dataset.error = String(error);
}

function openCreate(open) {
    createPanel.hidden = !open;
    createButton.setAttribute('aria-expanded', String(open));
    if (!open) {
        createForm.reset();
        feedback('', false, createFeedback);
    }
}

function render() {
    const session = getSession();
    const step = lobbyStep(lobbyStatus, current, session?.player);
    const finished = step === 'finished';
    const started = finished || step === 'battle';
    const instruction = byId('lobby-next');
    const direction = directions[step];
    if (instruction.textContent !== direction) instruction.textContent = direction;
    byId('lobby-meta').textContent = session ? `Партия ${session.game} · пилот ${session.player}` : '';
    byId('lobby-switch-game').textContent = session?.matched ? 'К подбору соперника' : 'Сменить партию';
    createButton.hidden = !canCreateGame;
    createButton.disabled = createSubmit.disabled = createCancel.disabled = busy;
    byId('lobby-program').hidden = started;
    abortButton.hidden = !session || step !== 'battle';
    abortButton.disabled = abortButton.hidden || busy || abortRequested;
    byId('lobby-replay').hidden = !finished;
    byId('lobby-setup').hidden = started;
    const propose = byId('lobby-propose');
    propose.hidden = started;
    propose.disabled = !session || step === 'loading' || started || busy;
    propose.classList.toggle('primary', step === 'propose');
    propose.textContent = current ? 'Предложить новые условия' : 'Предложить правила';
    const confirmed = current?.confirmedBy ?? [];
    const fleets = proposalFleets(current);
    const players = fleets.length ? fleets : confirmed.map(player => [player, []]);
    editor.setContext({ session, current, busy: busy || started });
    byId('lobby-agreement').hidden = !current || started;
    const proposal = byId('proposal-rules');
    proposal.hidden = !current;
    if (!current) proposal.open = false;
    const preview = byId('proposal-json');
    const json = current ? JSON.stringify(proposalDraft(current.rules), null, 2) : '';
    if (preview.textContent !== json) preview.textContent = json;
    byId('revision').textContent = current ? `Версия ${current.revision}` : '';
    byId('proposal-detail').textContent = current && !started ? `Подтверждений ${confirmed.length} из ${fleets.length || 2}` : '';
    byId('proposal-meteors').hidden = !current;
    byId('proposal-meteors').textContent = proposalMeteors(current) ? 'Метеориты включены' : 'Метеориты отключены';
    const confirm = byId('lobby-confirm');
    confirm.hidden = step !== 'confirm';
    confirm.disabled = busy || confirm.hidden;
    const start = byId('lobby-start');
    start.hidden = step !== 'start';
    start.disabled = busy || start.hidden;
    byId('participants').replaceChildren(...players.map(([player, ships]) => {
        const row = document.createElement('li');
        const name = document.createElement('strong');
        name.textContent = `${player}${player === session?.player ? ' (вы)' : ''}${ships.length ? ' · ' + ships.length + ' кор.' : ''}`;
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
    if (!session || !visible || lobbyStatus === 'finished' || (busy && !manual)) return;
    const handle = new AbortController();
    pending = handle;
    try {
        const { status, proposal } = await readLobby(callGame, session.game, {
            signal: handle.signal, inspectBattle: manual || lobbyStatus !== 'missing'
        });
        if (pending !== handle || getSession() !== session) return;
        current = proposal;
        lobbyStatus = status;
    } catch (error) {
        if (pending !== handle || handle.signal.aborted || getSession() !== session) return;
        if (!output.textContent) feedback(error.message, true);
    } finally {
        if (pending === handle) {
            pending = null;
            render();
            if (visible && getSession() === session && lobbyStatus !== 'finished') timer = setTimeout(refresh, 1400);
        }
    }
}

async function update(operation, success = '', {
    newGame = false, allowed = ['room', 'missing'], progress = 'Сохраняем…'
} = {}) {
    const session = getSession();
    const available = newGame ? canCreateGame : allowed.includes(lobbyStatus);
    if (!session || busy || !available) return;
    busy = true;
    pending?.abort();
    pending = null;
    const target = newGame ? createFeedback : output;
    feedback(newGame ? 'Создаём партию…' : progress, false, target);
    render();
    try {
        const next = await operation(session);
        if (getSession() === (next ?? session)) {
            if (newGame) announce(success);
            else feedback(success);
        }
    } catch (error) {
        if (getSession() === session) feedback(error.message, true, target);
    } finally {
        busy = false;
        await refresh(true);
        render();
    }
}

form.addEventListener('submit', event => {
    event.preventDefault();
    const opponent = form.elements.opponent.value.trim();
    update(async session => {
        if ((!editor.active || lobbyStatus === 'missing') && (!opponent || opponent === session.player)) {
            form.elements.opponent.focus();
            throw new Error('Укажите ID другого пилота.');
        }
        const rules = editor.active ? await editor.prepareProposal() : await editor.completeTemplate(rulesFromForm());
        if (getSession() !== session) return;
        if (lobbyStatus === 'missing') {
            await callGame(path(session) + '/lobby', { method: 'POST', data: [session.player, opponent] });
            if (getSession() !== session) return;
            lobbyStatus = 'room';
        }
        const { data } = await callGame(path(session), { method: 'PUT', data: rules });
        if (getSession() === session && editor.active) editor.expectPublished(data?.revision);
    });
});

createButton.addEventListener('click', () => {
    if (!createPanel.hidden) {
        openCreate(false);
        return;
    }
    openCreate(true);
    createForm.elements.opponent.focus();
});

createCancel.addEventListener('click', () => {
    openCreate(false);
    createButton.focus();
});

createForm.addEventListener('submit', event => {
    event.preventDefault();
    const opponent = createForm.elements.opponent.value.trim();
    if (!opponent || opponent === getSession()?.player) {
        feedback('Укажите ID другого пилота.', true, createFeedback);
        createForm.elements.opponent.focus();
        return;
    }

    update(async session => {
        const { data } = await callGame('/local/games', { method: 'POST', data: { opponent } });
        if (getSession() !== session) return;
        return enterCreatedGame(data.gameId, data.accessToken, opponent);
    }, 'Партия создана. Отправьте сопернику ссылку из раздела «Приглашение».', { newGame: true });
});

byId('lobby-confirm').addEventListener('click', () => {
    const revision = current?.revision;
    if (revision == null) return;
    update(async session => {
        await callGame(`${path(session)}/${revision}/confirm`, { method: 'POST' });
    });
});

byId('lobby-start').addEventListener('click', () => {
    const revision = current?.revision;
    if (revision == null) return;
    if (current.rules?.parameters?.['Programs.Automatic'] !== true) {
        feedback('Предложите новые условия для боя программ и подтвердите их обеими сторонами.', true);
        return;
    }
    update(async session => {
        await callGame(`${path(session)}/${revision}/start`, { method: 'POST' });
        if (getSession() !== session) return;
        lobbyStatus = 'running';
    });
});

abortButton.addEventListener('click', () => {
    if (abortButton.disabled || !window.confirm('Прервать текущий бой для обоих игроков?')) return;
    update(async session => {
        await callGame(gamePath(session.game) + '/abort', { method: 'POST' });
        if (getSession() === session) abortRequested = true;
    }, 'Запрос на прерывание боя отправлен.', {
        allowed: ['running'], progress: 'Отправляем запрос на прерывание…'
    });
});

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
    abortRequested = false;
    canCreateGame = false;
    openCreate(false);
    form.reset();
    form.elements.opponent.value = session?.invitedOpponent ?? '';
    form.elements.opponent.readOnly = Boolean(session?.matched);
    feedback('');
    render();
    refresh();
    if (session && !session.matched) checkNewGames(session);
});
document.addEventListener('play:navigation', event => {
    visible = event.detail === 'lobby';
    refresh();
});
