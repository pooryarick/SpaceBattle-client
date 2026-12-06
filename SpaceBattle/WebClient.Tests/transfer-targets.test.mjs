import test from 'node:test';
import assert from 'node:assert/strict';
import { transferTargets } from '../SpaceBattle.Http/wwwroot/dashboard/transfer-targets.mjs';

test('network and local targets are filtered by the server metadata without losing unclassified routes', () => {
    const destinations = ['laptop', 'backup', 'custom'];
    const targets = [
        { name: 'laptop', isLoopback: false },
        { name: 'backup', isLoopback: true },
        { name: 'custom', isLoopback: null },
        { name: 'retired', isLoopback: false }
    ];
    assert.deepEqual(transferTargets(destinations, targets, 'network'), ['laptop']);
    assert.deepEqual(transferTargets(destinations, targets, 'local'), ['backup']);
    assert.deepEqual(transferTargets(destinations, targets, 'all'), destinations);
    assert.deepEqual(transferTargets(destinations, [], 'network'), []);
});
