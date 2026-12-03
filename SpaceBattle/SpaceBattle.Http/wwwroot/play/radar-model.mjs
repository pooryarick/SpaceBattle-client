const limits = { min: 0.18, max: 110 };
const limitZoom = value => Math.min(limits.max, Math.max(limits.min, value));

export class RadarCamera {
    constructor() { this.x = 0; this.y = 0; this.scale = 12; }

    screen(x, y, width, height) {
        return [(x - this.x) * this.scale + width / 2, -(y - this.y) * this.scale + height / 2];
    }

    world(x, y, width, height) {
        return [(x - width / 2) / this.scale + this.x, -(y - height / 2) / this.scale + this.y];
    }

    pan(dx, dy) { this.x -= dx / this.scale; this.y += dy / this.scale; }

    zoom(multiplier, x, y, width, height) {
        const before = this.world(x, y, width, height);
        this.scale = limitZoom(this.scale * multiplier);
        const after = this.world(x, y, width, height);
        this.x += before[0] - after[0];
        this.y += before[1] - after[1];
    }

    fit(items, width, height) {
        const field = items.filter(item => item.position && !item.destroyed && item.kind !== 'Projectile');
        if (!field.length || width <= 0 || height <= 0) return;
        let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
        for (const { position: [x, y] } of field) {
            left = Math.min(left, x); right = Math.max(right, x);
            bottom = Math.min(bottom, y); top = Math.max(top, y);
        }
        this.x = (left + right) / 2;
        this.y = (bottom + top) / 2;
        this.scale = limitZoom(Math.min(width / Math.max(26, right - left + 12),
            height / Math.max(18, top - bottom + 12), 29));
    }
}

export function normalizeFrame(snapshot) {
    const ids = new Set();
    const items = [];
    for (const item of Array.isArray(snapshot?.items) ? snapshot.items : []) {
        if (typeof item?.id !== 'string' || !item.id || typeof item.kind !== 'string' || ids.has(item.id)) continue;
        ids.add(item.id);
        const coordinates = Array.isArray(item.position) ? item.position.slice(0, 2) : [];
        items.push({
            id: item.id, kind: item.kind, owner: typeof item.owner === 'string' ? item.owner : null,
            position: coordinates.length === 2 && coordinates.every(Number.isFinite) ? coordinates : null,
            direction: Number.isFinite(item.direction) ? item.direction : null, destroyed: item.destroyed === true
        });
    }
    return { items, archived: snapshot?.archived === true, progress: snapshot?.progress ?? null };
}

export function displayedPosition(item, previous, fraction) {
    if (!item.position || !previous?.position) return item.position;
    return item.position.map((position, axis) => previous.position[axis] + (position - previous.position[axis]) * fraction);
}

export function closestItem(items, pointer, toScreen, radius = 17) {
    let chosen = null;
    let best = radius ** 2;
    for (const item of items) {
        if (!item.position || item.destroyed || item.kind === 'Projectile') continue;
        const point = toScreen(...item.position);
        const distance = (point[0] - pointer[0]) ** 2 + (point[1] - pointer[1]) ** 2;
        if (distance <= best) { best = distance; chosen = item; }
    }
    return chosen;
}
