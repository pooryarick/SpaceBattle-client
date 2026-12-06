import { getBattle, observeBattle, publishBattle } from './battle-state.mjs';
import { gamePath } from './api.mjs';
import { importReplay, replayDelay, replayLimit, replayTime, ReplayCapture, serverReplay } from './replay-model.mjs';
import { battlePlaybackError } from './observation.mjs';
import { callGame, getSession, observeSession } from './session.mjs';
import { byId, showPage } from './shell.mjs';

const button = document.createElement('button');
button.type = 'button';
button.id = 'record-match';
button.textContent = 'Записать бой';
button.disabled = true;
byId('battle-toolbar').append(button);
const note = byId('replay-note');
const seek = byId('replay-seek');
const play = byId('replay-play');
const previous = byId('replay-previous');
const next = byId('replay-next');
const load = byId('replay-server');
let capture = null, replay = null, timer, index = 0, running = false;

function updateReplayInfo() {
    const count = replay?.frames.length ?? 0;
    byId('replay-open').disabled = byId('replay-export').disabled = !count;
    byId('replay-summary').textContent = count
        ? `${replay.game} · ${replay.frames[0].step ? 'Шаги сервера' : 'Снимки браузера'} · ${count} кадр. · ${replayTime(replay.frames.at(-1).at)}`
        : 'Записи ещё нет. Начните её на карте во время боя.';
}

function updateRecordButton(view) {
    button.disabled = !capture && (view.mode !== 'live' || !view.frame?.items.length || view.frame.progress?.isFinished);
    button.textContent = capture ? 'Остановить запись' : 'Записать бой';
    button.setAttribute('aria-pressed', String(Boolean(capture)));
}

function finish(message) {
    if (capture?.replay.frames.length) replay = capture.replay;
    capture = null;
    note.textContent = message;
    updateReplayInfo();
    updateRecordButton(getBattle());
}

button.addEventListener('click', () => {
    const view = getBattle();
    if (capture) { finish('Запись завершена.'); return; }
    if (view.mode !== 'live' || !view.frame?.items.length) return;
    capture = new ReplayCapture(view.game, view.player);
    if (!capture.capture(view.frame)) { finish('Размер боя превышает лимит записи.'); return; }
    updateRecordButton(view);
});
observeBattle(view => {
    if (capture) {
        if (view.mode !== 'live' || view.game !== capture.replay.game || view.player !== capture.replay.player)
            finish('Запись сохранена при выходе из боя.');
        else if (!capture.capture(view.frame)) finish('Достигнут лимит кадров или размера записи.');
        else if (view.frame?.progress?.isFinished) finish('Запись завершённого боя готова.');
    }
    byId('replay-transport').hidden = view.mode !== 'replay';
    if (view.mode !== 'replay') pause();
    updateRecordButton(view);
});

function showFrame(position, blend = 0) {
    index = Math.max(0, Math.min(position, replay.frames.length - 1));
    seek.value = String(index);
    const { frame, at, step } = replay.frames[index];
    previous.disabled = index === 0;
    next.disabled = index === replay.frames.length - 1;
    byId('replay-time').textContent = step
        ? `Шаг ${step} / ${replay.frames.at(-1).step}`
        : `Кадр ${index + 1} / ${replay.frames.length} · ${replayTime(at)}`;
    publishBattle({ mode: 'replay', game: replay.game, player: replay.player, frame, blend,
        frameSource: step ? 'server' : 'browser' });
}

function pause() {
    running = false;
    clearTimeout(timer);
    play.textContent = 'Воспроизвести';
}

function advance() {
    clearTimeout(timer);
    if (!running || index >= replay.frames.length - 1) { pause(); return; }
    const delay = replayDelay(replay.frames[index], replay.frames[index + 1], Number(byId('replay-speed').value));
    timer = setTimeout(() => {
        showFrame(index + 1, replay.frames[index + 1].step ? 0 : Math.min(delay, 340));
        advance();
    }, delay);
}

function open() {
    if (!replay) return;
    pause();
    if (capture) finish('Запись сохранена перед просмотром.');
    seek.max = String(replay.frames.length - 1);
    showFrame(0);
    showPage('battle');
}
byId('replay-open').addEventListener('click', open);
observeSession(session => { load.disabled = !session; });
load.addEventListener('click', async () => {
    const session = getSession();
    if (!session) return;
    load.disabled = true;
    try {
        const { data } = await callGame(gamePath(session.game) + '/replay');
        if (session !== getSession()) return;
        if (!data?.frames?.length) throw new Error('В записи пока нет кадров.');
        if (capture) finish('Текущая запись завершена.');
        replay = serverReplay(session.game, session.player, data.frames);
        updateReplayInfo();
        note.textContent = data.truncated ? 'Доступны последние шаги партии.' : '';
        open();
    } catch (error) {
        if (session !== getSession()) return;
        note.textContent = battlePlaybackError(error, 'Серверная запись для этой партии недоступна.');
        if (error.status === 404 && replay?.game === session.game) open();
    } finally {
        if (session === getSession()) load.disabled = false;
    }
});
play.addEventListener('click', () => {
    if (running) { pause(); return; }
    if (index === replay.frames.length - 1) showFrame(0);
    running = true;
    play.textContent = 'Пауза';
    advance();
});
seek.addEventListener('input', () => { pause(); showFrame(Number(seek.value)); });
previous.addEventListener('click', () => { pause(); showFrame(index - 1); });
next.addEventListener('click', () => { pause(); showFrame(index + 1); });
byId('replay-speed').addEventListener('change', () => { if (running) advance(); });
document.addEventListener('play:navigation', event => { if (event.detail !== 'battle' && running) pause(); });

byId('replay-import').addEventListener('change', async event => {
    const input = event.target;
    const file = input.files[0];
    if (!file) return;
    try {
        if (file.size > replayLimit) throw new Error('Максимальный размер записи 6 МиБ.');
        if (capture) finish('Текущая запись завершена.');
        replay = importReplay(await file.text());
        updateReplayInfo();
        note.textContent = 'Запись открыта.';
    } catch (error) {
        note.textContent = error.message;
    } finally {
        input.value = '';
    }
});

byId('replay-export').addEventListener('click', () => {
    if (!replay) return;
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([JSON.stringify(replay)], { type: 'application/json' }));
    link.href = url;
    link.download = 'spacebattle-replay.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});
