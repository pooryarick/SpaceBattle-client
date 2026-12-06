export function observationDelay({ failures, retryAfter, inactive, missing }) {
    if (Number.isFinite(retryAfter) && retryAfter > 0)
        return Math.min(30_000, Math.max(350, retryAfter * 1000));
    if (failures > 0) return Math.min(10_000, 650 * 2 ** Math.min(failures - 1, 5));
    return inactive ? 2200 : missing ? 1350 : 420;
}

export function battleOutcome(frame, pilot) {
    if (!frame?.progress?.isFinished) return null;
    if (frame.progress.failed) return 'Бой прерван сервером';
    const winner = frame.progress.winner;
    if (!winner) return 'Ничья';
    return winner === pilot ? 'Победа' : `Победитель · ${winner}`;
}

export function battlePlaybackError(error, unavailable) {
    if (error.status !== 404) return error.message;
    if (['Страница не найдена.', 'Маршрут не найден.'].includes(error.message))
        return 'Клиентский прокси не пропускает этот запрос. Перезапустите node server.mjs.';
    return unavailable;
}
