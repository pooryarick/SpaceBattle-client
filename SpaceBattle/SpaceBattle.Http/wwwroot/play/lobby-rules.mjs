export const fleetPresets = Object.freeze({
    duel: Object.freeze(['fighter']),
    escort: Object.freeze(['fighter', 'fighter', 'tanker']),
    squadron: Object.freeze(['fighter', 'fighter', 'fighter'])
});

export function startingRules(player, rival, preset, meteors = false) {
    if (!player || !rival || player === rival) throw new Error('Укажите ID другого пилота.');
    const fleet = Object.hasOwn(fleetPresets, preset) ? fleetPresets[preset] : null;
    if (!fleet) throw new Error('Выберите доступный режим.');
    const parameters = {
        'Programs.Automatic': true,
        'Fleet.Starting': { fleets: { [player]: [...fleet], [rival]: [...fleet] } },
        'objects.Projectile': { speed: 1 }
    };
    if (meteors) parameters['Battle.Meteors'] = { intervalSeconds: 4, speed: 5, maxActive: 6 };
    return { parameters };
}

export function proposalFleets(proposal) {
    return Object.entries(proposal?.rules?.parameters?.['Fleet.Starting']?.fleets ?? {});
}

export function proposalMeteors(proposal) {
    return proposal?.rules?.parameters?.['Battle.Meteors'] != null;
}
