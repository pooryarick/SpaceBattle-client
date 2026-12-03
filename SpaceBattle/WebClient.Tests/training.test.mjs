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
    range.step();
    assert.deepEqual(range.snapshot().items.find(item => item.kind === 'Projectile').position, [-11.5, 5]);
    for (let tick = 1; tick < 12; tick++) range.step();
    assert.equal(range.remaining, 2);
    for (let tick = 12; tick < 21; tick++) range.step();
    assert.equal(range.remaining, 1);
});

test('continuous training movement stops at an occupied position without spending fuel on the blocked step', () => {
    const range = new TrainingRange();
    range.items.find(item => item.id === 'M-17').position = [-16, -3];
    range.command('Vega-01', 'StartMovement');
    assert.equal(range.step(), true);
    assert.equal(range.step(), true);
    assert.deepEqual(range.snapshot().items.find(item => item.id === 'Vega-01').position, [-17, -3]);
    assert.match(range.movementNotice, /M-17/);
    assert.equal(range.energy.get('Vega-01').fuel, 14);
    assert.equal(range.step(), false);
});

test('a tanker can transfer fuel to a nearby ship, and a manual step into an allied ship is blocked', () => {
    const range = new TrainingRange();
    const fighter = range.items.find(item => item.id === 'Vega-02');
    fighter.position = [-19, 5];
    assert.match(range.command('Atlas-03', 'Movement'), /Vega-02/);
    range.command('Vega-02', 'Movement');
    assert.equal(range.energy.get('Vega-02').fuel, 14);
    assert.match(range.command('Atlas-03', 'Refuel', 'Vega-02'), /1/);
    assert.equal(range.energy.get('Vega-02').fuel, 15);
});

test('when two targets intersect the same shot segment, the nearer target takes the hit', () => {
    const range = new TrainingRange();
    const far = range.items.find(item => item.id === 'Orion-01');
    const near = range.items.find(item => item.id === 'Orion-02');
    far.position = [-11.5, 5];
    near.position = [-12.5, 5];
    range.command('Vega-02', 'Shooting');
    range.step();
    assert.equal(near.destroyed, true);
    assert.equal(far.destroyed, false);
});

test('continuous movement stops when fuel runs out', () => {
    const range = new TrainingRange();
    range.command('Vega-01', 'StartMovement');
    for (let tick = 0; tick < 18; tick++) range.step();
    assert.equal(range.energy.get('Vega-01').fuel, 0);
    assert.equal(range.step(), false);
});
