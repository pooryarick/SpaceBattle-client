import { trainingFrame, trainingPilot } from './training-field.mjs';

const directions = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function hitSegment(start, end, point) {
    const dx = end[0] - start[0], dy = end[1] - start[1];
    const t = Math.min(1, Math.max(0, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / (dx * dx + dy * dy)));
    return distance([start[0] + t * dx, start[1] + t * dy], point) <= 1.35;
}

export class TrainingRange {
    constructor() {
        this.items = trainingFrame().items.filter(item => item.kind !== 'Projectile');
        this.energy = new Map(this.items.filter(item => item.owner === trainingPilot)
            .map(item => [item.id, { fuel: 15, ammo: item.kind === 'Ship' ? 4 : 0, reserve: item.kind === 'Tanker' ? 20 : 0 }]));
        this.moving = new Set();
        this.shots = [];
        this.nextShot = 0;
    }

    get remaining() { return this.items.filter(unit => unit.kind === 'Ship' && unit.owner !== trainingPilot && !unit.destroyed).length; }

    snapshot() {
        return { archived: false, progress: { hasStarted: true, isFinished: !this.remaining, winner: this.remaining ? null : trainingPilot },
            items: [...this.items, ...this.shots].map(item => ({ ...item, position: [...item.position] })) };
    }

    move(unit, supplies) {
        if (supplies.fuel <= 0) return false;
        const step = directions[unit.direction];
        const next = [unit.position[0] + step[0], unit.position[1] + step[1]];
        if (next.some(axis => Math.abs(axis) > 55)) return false;
        unit.position = next;
        supplies.fuel--;
        return true;
    }

    command(unitId, action, targetId) {
        if (!this.remaining) return 'Все цели поражены.';
        const unit = this.items.find(item => item.id === unitId && !item.destroyed);
        const supplies = this.energy.get(unitId);
        if (!unit || !supplies) return 'Выберите свой корабль.';
        if (action === 'Rotation') { unit.direction = (unit.direction + 1) % 8; return 'Курс изменён.'; }
        if (action === 'Movement') return this.move(unit, supplies) ? 'Шаг выполнен.' : 'Корабль не может двигаться дальше.';
        if (action === 'StartMovement') { this.moving.add(unit); return 'Движение включено.'; }
        if (action === 'StopMovement') { this.moving.delete(unit); return 'Корабль остановлен.'; }
        if (action === 'Shooting' && supplies.ammo > 0) {
            supplies.ammo--;
            this.shots.push({ id: 'training-shot-' + ++this.nextShot, kind: 'Projectile', owner: trainingPilot,
                position: [...unit.position], direction: unit.direction, destroyed: false, life: 15 });
            return 'Снаряд выпущен.';
        }
        if (action === 'Refuel' && unit.kind === 'Tanker') {
            const target = this.items.find(item => item.id === targetId && item.kind === 'Ship' && !item.destroyed);
            const receiving = this.energy.get(targetId);
            if (!target || !receiving || distance(unit.position, target.position) > 7) return 'Подведите заправщик ближе к союзнику.';
            const fuel = Math.min(15 - receiving.fuel, supplies.reserve);
            if (!fuel) return 'Бак полон или резерв заправщика пуст.';
            receiving.fuel += fuel;
            supplies.reserve -= fuel;
            return `Передано топлива · ${fuel}`;
        }
        return 'Приказ недоступен для этого корабля.';
    }

    step() {
        if ((!this.moving.size && !this.shots.length) || !this.remaining) return false;
        for (const unit of this.moving) {
            if (!this.move(unit, this.energy.get(unit.id))) this.moving.delete(unit);
        }
        this.shots = this.shots.filter(shot => {
            const drift = directions[shot.direction].map(axis => axis * 3);
            const end = [shot.position[0] + drift[0], shot.position[1] + drift[1]];
            const target = this.items.find(unit => unit.kind === 'Ship' && unit.owner !== trainingPilot && !unit.destroyed
                && hitSegment(shot.position, end, unit.position));
            if (target) { target.destroyed = true; return false; }
            shot.position = end;
            return --shot.life > 0;
        });
        return true;
    }
}
