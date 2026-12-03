import test from 'node:test';
import assert from 'node:assert/strict';
import { TrainingRange } from '../SpaceBattle.Http/wwwroot/play/training-model.mjs';
import { mayCommand } from '../SpaceBattle.Http/wwwroot/play/order-model.mjs';
import { trainingPilot } from '../SpaceBattle.Http/wwwroot/play/training-field.mjs';

test('training orders move the selected unit and detect projectile intersections', () => {
    const range = new TrainingRange();
    const view = { mode: 'training', player: trainingPilot, frame: range.snapshot() };
    assert.equal(mayCommand(view, 'Orion-01'), null);
    assert.equal(mayCommand(view, 'Vega-02').id, 'Vega-02');
    const untouched = range.snapshot();
    range.command('Vega-02', 'Movement');
    assert.equal(range.snapshot().items.find(unit => unit.id === 'Vega-02').position[0], -13);
    assert.equal(untouched.items.find(unit => unit.id === 'Vega-02').position[0], -14);
    range.command('Vega-02', 'Shooting');
    for (let tick = 0; tick < 12; tick++) range.step();
    assert.equal(range.remaining, 1);
});

test('continuous movement stops when fuel runs out', () => {
    const range = new TrainingRange();
    range.command('Vega-01', 'StartMovement');
    for (let tick = 0; tick < 18; tick++) range.step();
    assert.equal(range.energy.get('Vega-01').fuel, 0);
    assert.equal(range.step(), false);
});
