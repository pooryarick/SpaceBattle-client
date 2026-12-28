import { publishBattle } from './battle-state.mjs';
import { gamePath } from './api.mjs';
import { importReplay, replayDelay, replayLimit, replayTime, serverReplay } from './replay-model.mjs';
import { battleOutcome, battlePlaybackError } from './observation.mjs';
import { callGame, getSession, observeSession } from './session.mjs';
import { byId, setReplayOpen, showPage } from './shell.mjs';

const note = byId('replay-note');
const seek = byId('replay-seek');
const play = byId('replay-play');
const previous = byId('replay-previous');
const next = byId('replay-next');
const load = byId('replay-server');
const fileInput = byId('replay-import');
let replay = null;
let loading = null;
let sourceSession = null;
let timer;
let index = 0;
let running = false;

function feedback(text, error = false) {
    note.textContent = text;
    note.dataset.error = String(error);
}

function renderLibrary() {
    const session = getSession();
    byId('replay-online').hidden = !session;
    byId('replay-game').textContent = session ? `Партия ${session.game}` : '';
    load.disabled = fileInput.disabled = Boolean(loading);
    load.textContent = loading?.controller ? 'Загружаем запись…' : 'Загрузить запись';
    byId('replay-open').disabled = byId('replay-export').disabled = Boolean(loading);
    byId('replay-loaded').hidden = !replay;
    byId('replay-summary').textContent = replay
        ? `${replay.game} · ${replay.frames.length} кадр. · ${replayTime(replay.frames.at(-1).at)}` : '';
}

function showFrame(position, blend = 0) {
    index = Math.max(0, Math.min(position, replay.frames.length - 1));
    seek.value = String(index);
    const { frame, at, step } = replay.frames[index];
    previous.disabled = index === 0;
    next.disabled = index === replay.frames.length - 1;
    byId('replay-time').textContent = step
        ? `Шаг ${step} / ${replay.frames.at(-1).step}`
        : `Кадр ${index + 1} / ${replay.frames.length} · ${replayTime(at)}`;
    const result = battleOutcome(frame, replay.player);
    byId('battle-result').textContent = result ?? '';
    byId('battle-result').hidden = !result;
    publishBattle({ mode: 'replay', game: replay.game, player: replay.player, frame, blend });
}

function pause() {
    running = false;
    clearTimeout(timer);
    play.textContent = 'Воспроизвести';
}

function replaceReplay(nextReplay, session = null) {
    pause();
    replay = nextReplay;
    sourceSession = session;
    setReplayOpen(false);
    publishBattle({ mode: 'idle', game: null, player: null, frame: null, blend: 0 });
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
    seek.max = String(replay.frames.length - 1);
    play.disabled = replay.frames.length < 2;
    const firstStep = replay.frames[0].step;
    byId('battle-status').textContent = firstStep > 1 ? 'Доступны последние шаги партии.'
        : firstStep ? 'Пошаговая запись сервера.' : 'Запись из снимков браузера.';
    showFrame(0);
    byId('replay-transport').hidden = false;
    setReplayOpen(true);
    showPage('battle');
}
byId('replay-open').addEventListener('click', open);

observeSession(session => {
    if (loading?.controller) {
        loading.controller.abort();
        loading = null;
    }
    if (sourceSession && sourceSession !== session) {
        replaceReplay(null);
    }
    feedback('');
    renderLibrary();
});

async function loadServerReplay() {
    const session = getSession();
    if (!session || loading) return;
    const job = { controller: new AbortController() };
    const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(12_000)]);
    loading = job;
    renderLibrary();
    feedback('Проверяем, завершилась ли партия…');
    let finished = false;
    try {
        const path = gamePath(session.game);
        const { data: result } = await callGame(path + '/result', { signal });
        if (session !== getSession()) return;
        if (!result?.isFinished) throw new Error('Партия ещё не завершена. Запись можно открыть после боя.');
        finished = true;
        feedback('Загружаем запись…');
        const { data } = await callGame(path + '/replay', { signal });
        if (session !== getSession()) return;
        if (!data?.frames?.length) throw new Error('В записи нет кадров.');
        const viewingLibrary = location.hash === '#replays';
        replaceReplay(serverReplay(session.game, session.player, data.frames), session);
        feedback(data.truncated ? 'Доступны последние шаги партии.' : '');
        if (viewingLibrary) open();
    } catch (error) {
        if (session !== getSession() || job.controller.signal.aborted) return;
        const unavailable = finished ? 'На сервере нет записи этой партии. Сохранённый JSON можно открыть из файла.'
            : 'Результат партии пока недоступен. Проверьте её статус в лобби.';
        feedback(signal.aborted ? 'Сервер не ответил вовремя. Повторите попытку.'
            : battlePlaybackError(error, unavailable), true);
    } finally {
        if (loading === job) {
            loading = null;
            renderLibrary();
        }
    }
}

load.addEventListener('click', loadServerReplay);
byId('lobby-replay').addEventListener('click', () => {
    showPage('replays');
    loadServerReplay();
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

fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file || loading) return;
    loading = {};
    renderLibrary();
    feedback('');
    try {
        if (file.size > replayLimit) throw new Error('Максимальный размер записи 6 МиБ.');
        replaceReplay(importReplay(await file.text()));
        if (location.hash === '#replays') open();
    } catch (error) {
        feedback(error.message, true);
    } finally {
        fileInput.value = '';
        loading = null;
        renderLibrary();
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
