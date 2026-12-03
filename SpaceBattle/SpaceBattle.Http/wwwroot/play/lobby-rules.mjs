export const fleetPresets = Object.freeze({
    duel: Object.freeze(['fighter']),
    escort: Object.freeze(['fighter', 'fighter', 'tanker']),
    squadron: Object.freeze(['fighter', 'fighter', 'fighter'])
});

export function startingRules(player, rival, preset) {
    if (!player || !rival || player === rival) throw new Error('Укажите ID другого пилота.');
    const fleet = Object.hasOwn(fleetPresets, preset) ? fleetPresets[preset] : null;
    if (!fleet) throw new Error('Выберите доступный режим.');
    return { parameters: { 'Fleet.Starting': { fleets: { [player]: [...fleet], [rival]: [...fleet] } } } };
}

export function proposalFleets(proposal) {
    return Object.entries(proposal?.rules?.parameters?.['Fleet.Starting']?.fleets ?? {});
}
