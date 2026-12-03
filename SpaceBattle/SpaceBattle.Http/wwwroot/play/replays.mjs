import { getBattle, observeBattle, publishBattle } from './battle-state.mjs';
import { importReplay, replayLimit, replayTime, ReplayCapture } from './replay-model.mjs';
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
let capture = null, replay = null, timer, index = 0, running = false;

function updateReplayInfo() {
    const count = replay?.frames.length ?? 0;
    byId('replay-open').disabled = byId('replay-export').disabled = !count;
    byId('replay-summary').textContent = count
        ? `${replay.game} · ${count} кадр. · ${replayTime(replay.frames.at(-1).at)}`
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
    const { frame, at } = replay.frames[index];
    byId('replay-time').textContent = `${replayTime(at)} / ${replayTime(replay.frames.at(-1).at)}`;
    publishBattle({ mode: 'replay', game: replay.game, player: replay.player, frame, blend });
}

function pause() {
    running = false;
    clearTimeout(timer);
    play.textContent = 'Воспроизвести';
}

function advance() {
    clearTimeout(timer);
    if (!running || index >= replay.frames.length - 1) { pause(); return; }
    const step = replay.frames[index + 1].at - replay.frames[index].at;
    const delay = Math.min(3000, Math.max(30, step / Number(byId('replay-speed').value)));
    timer = setTimeout(() => {
        showFrame(index + 1, Math.min(delay, 340));
        advance();
    }, delay);
}

byId('replay-open').addEventListener('click', () => {
    if (!replay) return;
    pause();
    if (capture) finish('Запись сохранена перед просмотром.');
    seek.max = String(replay.frames.length - 1);
    showFrame(0);
    showPage('battle');
});
play.addEventListener('click', () => {
    if (running) { pause(); return; }
    if (index === replay.frames.length - 1) showFrame(0);
    running = true;
    play.textContent = 'Пауза';
    advance();
});
seek.addEventListener('input', () => { showFrame(Number(seek.value)); if (running) advance(); });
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
