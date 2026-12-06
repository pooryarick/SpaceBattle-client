import { gamePath } from './api.mjs';
import { getBattle, observeBattle, publishBattle } from './battle-state.mjs';
import { observationDelay, battleOutcome } from './observation.mjs';
import { normalizeFrame } from './radar-model.mjs';
import { callGame, getSession, observeSession } from './session.mjs';
import { byId, unlockBattle } from './shell.mjs';

const join = document.createElement('button');
join.type = 'button';
join.id = 'open-live';
join.className = 'primary';
join.textContent = 'Вернуться к партии';
join.hidden = true;
byId('battle-toolbar').prepend(join);
const status = byId('battle-status');
const delay = byId('battle-delay');
const outcome = byId('battle-result');
let read;
let timer;
let lastSample = 0;
let failures = 0;
let battleVisible = location.hash === '#battle';

function writeStatus(next) {
    if (status.textContent !== next) status.textContent = next;
}

function cancelRead() {
    clearTimeout(timer);
    read?.abort();
    read = null;
}

function stop() {
    cancelRead();
    lastSample = failures = 0;
    delay.textContent = '';
}

function enter() {
    const session = getSession();
    if (!session) return;
    stop();
    const current = getBattle();
    const frame = current.mode === 'live' && current.game === session.game ? current.frame : null;
    publishBattle({ mode: 'live', game: session.game, player: session.player, frame, blend: 0 });
    writeStatus('Загружаю состояние партии…');
    fetchFrame();
}

async function fetchFrame() {
    const session = getSession();
    if (!session || getBattle().mode !== 'live') return;
    const started = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort('timeout'), 6000);
    read = controller;
    let missing = false;
    let retryAfter = null;
    try {
        const { data } = await callGame(gamePath(session.game) + '/state', { signal: controller.signal });
        if (read !== controller || session !== getSession()) return;
        const snapshot = normalizeFrame(data);
        const previous = getBattle().frame;
        const finalView = snapshot.archived && !snapshot.items.length && previous?.items.length;
        const frame = finalView
            ? { ...snapshot, items: previous.items.filter(item => item.kind !== 'Projectile') }
            : snapshot;
        const now = performance.now();
        const blend = lastSample ? Math.min(360, Math.max(75, (now - lastSample) * .8)) : 0;
        lastSample = now;
        failures = 0;
        delay.textContent = Math.round(now - started) + ' мс';
        publishBattle({ mode: 'live', game: session.game, player: session.player, frame, blend });
        if (frame.archived || frame.progress?.isFinished) unlockBattle(true);
        writeStatus(finalView ? 'Бой завершён. На карте последний снимок перед завершением.'
            : frame.archived ? 'Бой в архиве.' : frame.progress?.isFinished ? 'Бой завершён.'
            : frame.progress?.hasStarted ? 'Бой идёт' : 'Партия готовится');
    } catch (error) {
        if (read !== controller || session !== getSession()) return;
        missing = error.status === 404;
        retryAfter = error.retryAfter;
        failures = missing ? 0 : failures + 1;
        writeStatus(missing ? 'Партия ещё не запущена. Проверьте лобби.'
            : controller.signal.reason === 'timeout' ? 'Сервер долго не отвечал. Повторяю запрос…'
                : `${error.status === 503 ? error.message : 'Связь прервана.'} Повторяю запрос…`);
        if (missing) publishBattle({ mode: 'live', game: session.game, player: session.player, frame: null, blend: 0 });
    } finally {
        clearTimeout(timeout);
        if (read === controller) {
            read = null;
            if (getBattle().mode === 'live' && session === getSession() && !getBattle().frame?.progress?.isFinished)
                timer = setTimeout(fetchFrame, observationDelay({ failures, retryAfter, inactive: document.hidden || !battleVisible, missing }));
        }
    }
}

join.addEventListener('click', enter);
observeBattle(view => {
    join.hidden = view.mode !== 'replay';
    byId('battle-to-replays').hidden = view.mode !== 'live' || !(view.frame?.archived || view.frame?.progress?.isFinished);
    const result = battleOutcome(view.frame, view.player);
    outcome.textContent = result ?? '';
    outcome.hidden = !result;
    if (view.mode !== 'live') {
        stop();
        if (view.mode === 'replay') { writeStatus('Просмотр записи боя.'); return; }
        writeStatus('Нет соединения с партией.');
    }
});
observeSession(() => {
    stop();
    if (getBattle().mode !== 'idle') publishBattle({ mode: 'idle', game: null, player: null, frame: null, blend: 0 });
});
document.addEventListener('play:navigation', event => {
    battleVisible = event.detail === 'battle';
    if (battleVisible && getBattle().mode === 'idle') enter();
});
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && getBattle().mode === 'live' && !getBattle().frame?.progress?.isFinished) enter();
});
