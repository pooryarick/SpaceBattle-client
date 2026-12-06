import test from 'node:test';
import assert from 'node:assert/strict';
import { importReplay, replayDelay, replayTime, ReplayCapture, serverReplay } from '../SpaceBattle.Http/wwwroot/play/replay-model.mjs';

test('capture samples frames and retains the game-over frame', () => {
    const record = new ReplayCapture('match', 'p1', 40);
    const frame = { items: [], progress: { hasStarted: true, isFinished: false } };
    assert.equal(record.capture(frame, 40), true);
    assert.equal(record.capture(frame, 100), true);
    assert.equal(record.capture({ ...frame, progress: { hasStarted: true, isFinished: true, winner: 'p1' } }, 110), true);
    const opened = importReplay(JSON.stringify(record.replay));
    assert.deepEqual(opened.frames.map(value => value.at), [0, 70]);
    assert.equal(opened.frames[1].frame.progress.winner, 'p1');
    assert.equal(replayTime(65_000), '1:05');
});

test('malformed files and non-monotonic clocks are rejected', () => {
    assert.throws(() => importReplay('{"version":1}'));
    assert.throws(() => importReplay(JSON.stringify({ game: 'g', version: 1, frames: [
        { at: 4, frame: { items: [] } }, { at: 3, frame: { items: [] } }
    ] })));
});

test('subsecond battles have distinguishable replay timestamps', () => {
    assert.equal(replayTime(0), '0:00,0');
    assert.equal(replayTime(470), '0:00,4');
    assert.equal(replayTime(1240), '0:01,2');
});

test('server frames retain their step numbers and play independently of server wall-clock gaps', () => {
    const frame = { items: [] };
    const { frames: [first, next] } = serverReplay('duel', 'p1', [
        { step: 7, at: 15, frame }, { step: 8, at: 15_000, frame }
    ]);
    assert.equal(first.step, 7);
    assert.equal(next.step, 8);
    assert.equal(replayDelay(first, next, 2), 60);
});
