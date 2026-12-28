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
