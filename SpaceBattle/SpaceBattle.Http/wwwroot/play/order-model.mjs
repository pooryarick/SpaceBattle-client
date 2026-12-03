export const orderNames = Object.freeze({
    Movement: 'Шаг', Rotation: 'Поворот', StartMovement: 'Начать движение',
    StopMovement: 'Остановиться', Shooting: 'Выстрел', Refuel: 'Заправка'
});
export const receiptLabels = Object.freeze({
    Sending: 'Отправляется', Queued: 'В очереди', Running: 'Выполняется', Executed: 'Выполнен',
    Rejected: 'Отклонён', Failed: 'Ошибка', Accepted: 'Принят сервером', Expired: 'Квитанция недоступна'
});

export const terminalReceipt = state => ['Executed', 'Rejected', 'Failed', 'Accepted', 'Expired'].includes(state);

export function mayCommand(view, id) {
    if (view.mode === 'training' && !view.frame?.progress?.isFinished)
        return view.frame?.items.find(item => item.id === id && ['Ship', 'Tanker'].includes(item.kind)
            && item.owner === view.player && !item.destroyed) ?? null;
    if (view.mode !== 'live' || !view.frame?.progress?.hasStarted || view.frame.progress.isFinished) return null;
    return view.frame.items.find(item => item.id === id && ['Ship', 'Tanker'].includes(item.kind)
        && item.owner === view.player && !item.destroyed) ?? null;
}

export function orderPayload(game, unit, action, target) {
    if (!game || !unit || !Object.hasOwn(orderNames, action)) throw new Error('Неверный приказ.');
    const args = { id: unit, action };
    if (action === 'Refuel') {
        if (!target || target === unit) throw new Error('Выберите другой корабль для заправки.');
        args.roles = { Target: target };
    }
    return { gameId: game, command: 'FleetOrder', args };
}
