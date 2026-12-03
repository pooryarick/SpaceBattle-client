const shotDuration = 650;
const impactDuration = 750;

export class BattleEffects {
    #effects = [];

    reset() { this.#effects = []; }

    confirmedShot(order, view, now) {
        if (view.mode === 'live' && view.game === order.game && view.player === order.player
            && order.action === 'Shooting' && order.status === 'Executed' && order.origin?.position) {
            this.#add('shot', order.origin, now, shotDuration);
        }
    }

    observe(previous, next, now) {
        const remaining = new Set(next.map(item => item.id));
        const prior = new Map(previous.map(item => [item.id, item]));
        for (const item of previous) {
            if (item.kind === 'Projectile' && item.position && !remaining.has(item.id))
                this.#add('trace', item, now, shotDuration);
        }
        for (const item of next) {
            if (item.destroyed && item.position && prior.get(item.id)?.destroyed === false
                && (item.kind === 'Ship' || item.kind === 'Tanker')) {
                this.#add('impact', item, now, impactDuration);
            }
        }
    }

    active(now) {
        this.#effects = this.#effects.filter(effect => now < effect.start + effect.duration);
        return this.#effects.map(effect => ({ ...effect, fraction: Math.max(0, (now - effect.start) / effect.duration) }));
    }

    #add(kind, item, start, duration) {
        this.#effects.push({ kind, position: item.position, direction: item.direction, start, duration });
    }
}
