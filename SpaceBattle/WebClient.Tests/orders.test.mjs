import test from 'node:test';
import assert from 'node:assert/strict';
import { mayCommand, orderPayload, terminalReceipt } from '../SpaceBattle.Http/wwwroot/play/order-model.mjs';

test('only the live, own and surviving unit can be commanded', () => {
    const ship = { id: 'a', owner: 'a', kind: 'Ship', destroyed: false };
    const base = { mode: 'live', player: 'a', frame: { progress: { hasStarted: true }, items: [ship] } };
    assert.equal(mayCommand(base, 'a'), ship);
    assert.equal(mayCommand({ ...base, player: 'enemy' }, 'a'), null);
    assert.equal(mayCommand({ ...base, mode: 'replay' }, 'a'), null);
    assert.equal(mayCommand({ ...base, frame: { ...base.frame, progress: { hasStarted: true, isFinished: true } } }, 'a'), null);
});

test('refuelling uses the server role name and queued receipts stay pending', () => {
    assert.deepEqual(orderPayload('g', 'tanker', 'Refuel', 'ship').args, { id: 'tanker', action: 'Refuel', roles: { Target: 'ship' } });
    assert.throws(() => orderPayload('g', 'tanker', 'Refuel', 'tanker'));
    assert.throws(() => orderPayload('g', 'tanker', 'constructor'));
    assert.equal(terminalReceipt('Queued'), false);
    assert.equal(terminalReceipt('Executed'), true);
});
