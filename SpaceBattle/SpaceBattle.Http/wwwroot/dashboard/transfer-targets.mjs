export function transferTargets(destinations, targets, scope) {
    if (scope === 'all') return destinations;
    const addresses = new Map(targets.map(target => [target.name, target.isLoopback]));
    const loopback = scope === 'local';
    return destinations.filter(name => addresses.get(name) === loopback);
}
