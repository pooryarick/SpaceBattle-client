export function invitation(address, game) {
    const url = new URL(address);
    url.search = '';
    url.searchParams.set('game', game);
    url.hash = 'login';
    return url.href;
}

export function fleetSummary(items, player) {
    const ships = items.filter(item => ['Ship', 'Tanker'].includes(item.kind) && !item.destroyed);
    const own = ships.filter(item => item.owner === player).length;
    return { own, rival: ships.length - own };
}

export function targetLabel(item) {
    if (!item) return '—';
    const position = item.position?.join(', ');
    const heading = item.direction == null ? null : item.direction * 45 + '°';
    return [item.id, position ? `(${position})` : null, heading].filter(Boolean).join(' · ');
}
