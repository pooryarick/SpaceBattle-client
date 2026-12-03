import { trainingFrame, trainingPilot } from './training-field.mjs';
import { firstContact } from './training-collisions.mjs';

const directions = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const projectileStep = 1.5;
const projectileRange = 45;
const cannotMove = 'Корабль не может двигаться дальше.';

export class TrainingRange {
    constructor() {
        this.items = trainingFrame().items;
        this.energy = new Map(this.items.filter(item => item.owner === trainingPilot)
            .map(item => [item.id, { fuel: 15, ammo: item.kind === 'Ship' ? 4 : 0, reserve: item.kind === 'Tanker' ? 20 : 0 }]));
        this.moving = new Set();
        this.shots = [];
        this.nextShot = 0;
        this.movementNotice = '';
    }

    get remaining() { return this.items.filter(unit => unit.kind === 'Ship' && unit.owner !== trainingPilot && !unit.destroyed).length; }

    snapshot() {
        return { archived: false, progress: { hasStarted: true, isFinished: !this.remaining, winner: this.remaining ? null : trainingPilot },
            items: [...this.items, ...this.shots].map(item => ({ ...item, position: [...item.position] })) };
    }

    move(unit, supplies) {
        if (supplies.fuel <= 0) return cannotMove;
        const step = directions[unit.direction];
        const next = [unit.position[0] + step[0], unit.position[1] + step[1]];
        if (next.some(axis => Math.abs(axis) > 55)) return cannotMove;
        const obstacles = this.items.filter(item => item !== unit && !item.destroyed);
        const obstacle = firstContact(unit.position, next, obstacles, .5);
        if (obstacle) return `Движение остановлено · столкновение с ${obstacle.id}.`;
        unit.position = next;
        supplies.fuel--;
        return null;
    }

    command(unitId, action, targetId) {
        if (!this.remaining) return 'Все цели поражены.';
        const unit = this.items.find(item => item.id === unitId && !item.destroyed);
        const supplies = this.energy.get(unitId);
        if (!unit || !supplies) return 'Выберите свой корабль.';
        if (action === 'Rotation') { unit.direction = (unit.direction + 1) % 8; return 'Курс изменён.'; }
        if (action === 'Movement') return this.move(unit, supplies) ?? 'Шаг выполнен.';
        if (action === 'StartMovement') { this.moving.add(unit); return 'Движение включено.'; }
        if (action === 'StopMovement') { this.moving.delete(unit); return 'Корабль остановлен.'; }
        if (action === 'Shooting' && supplies.ammo > 0) {
            supplies.ammo--;
            this.shots.push({ id: 'training-shot-' + ++this.nextShot, kind: 'Projectile', owner: trainingPilot,
                position: [...unit.position], direction: unit.direction, destroyed: false, life: projectileRange / projectileStep });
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
        this.movementNotice = '';
        if ((!this.moving.size && !this.shots.length) || !this.remaining) return false;
        for (const unit of this.moving) {
            const notice = this.move(unit, this.energy.get(unit.id));
            if (notice) {
                this.moving.delete(unit);
                this.movementNotice = notice;
            }
        }
        const targets = this.items.filter(unit => unit.kind === 'Ship' && unit.owner !== trainingPilot);
        this.shots = this.shots.filter(shot => {
            const drift = directions[shot.direction].map(axis => axis * projectileStep);
            const end = [shot.position[0] + drift[0], shot.position[1] + drift[1]];
            const target = firstContact(shot.position, end, targets.filter(unit => !unit.destroyed), 1.35);
            if (target) { target.destroyed = true; return false; }
            shot.position = end;
            return --shot.life > 0;
        });
        return true;
    }
}
