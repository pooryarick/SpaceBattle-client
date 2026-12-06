import { normalizeFrame } from './radar-model.mjs';

export const replayLimit = 6 * 1024 * 1024;
const maxFrames = 1200;
const maxItems = 450;
const encoder = new TextEncoder();

function cleanFrame(frame) {
    if (!Array.isArray(frame?.items) || frame.items.length > maxItems) throw new Error('В кадре слишком много объектов или неверная структура.');
    const clean = normalizeFrame(frame);
    if (clean.progress) clean.progress = {
        failed: clean.progress.failed === true,
        hasStarted: clean.progress.hasStarted === true,
        isFinished: clean.progress.isFinished === true,
        winner: typeof clean.progress.winner === 'string' ? clean.progress.winner : null
    };
    return clean;
}

export class ReplayCapture {
    constructor(game, player, started = Date.now()) {
        this.replay = { version: 1, game, player, frames: [] };
        this.started = started;
        this.bytes = 1024;
    }

    capture(frame, now = Date.now()) {
        const at = Math.min(86_400_000, Math.max(0, now - this.started));
        const frames = this.replay.frames;
        if (!frame || (frames.length && at - frames.at(-1).at < 650 && !frame.progress?.isFinished)) return true;
        if (frames.length >= maxFrames || frame.items.length > maxItems) return false;
        if (frames.length && at <= frames.at(-1).at) return true;
        const entry = { at, frame: cleanFrame(frame) };
        const size = encoder.encode(JSON.stringify(entry)).length + 1;
        if (this.bytes + size > replayLimit) return false;
        frames.push(entry);
        this.bytes += size;
        return true;
    }
}

export function importReplay(text) {
    if (encoder.encode(text).length > replayLimit) throw new Error('Максимальный размер записи 6 МиБ.');
    let replay;
    try { replay = JSON.parse(text); }
    catch { throw new Error('Файл записи содержит повреждённый JSON.'); }
    if (replay?.version !== 1 || typeof replay.game !== 'string' || !replay.game || replay.game.length > 150
        || (replay.player != null && (typeof replay.player !== 'string' || replay.player.length > 150))
        || !Array.isArray(replay.frames) || !replay.frames.length || replay.frames.length > maxFrames)
        throw new Error('Формат записи не поддерживается.');
    let last = -1;
    const frames = replay.frames.map(entry => {
        if (!Number.isSafeInteger(entry?.at) || entry.at <= last || entry.at > 86_400_000)
            throw new Error('Неверный порядок кадров.');
        last = entry.at;
        const step = Number.isSafeInteger(entry.step) && entry.step > 0 ? entry.step : undefined;
        return { at: entry.at, ...(step === undefined ? {} : { step }), frame: cleanFrame(entry.frame) };
    });
    return { version: 1, game: replay.game, player: replay.player ?? null, frames };
}

export function serverReplay(game, player, frames) {
    return importReplay(JSON.stringify({ version: 1, game, player, frames }));
}

export function replayDelay(current, next, speed) {
    const gap = next.step ? 120 : next.at - current.at;
    return Math.min(3000, Math.max(30, gap / speed));
}

export function replayTime(at) {
    const seconds = Math.floor(at / 1000);
    if (at < 10_000) return `0:${String(seconds).padStart(2, '0')},${Math.floor(at % 1000 / 100)}`;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
