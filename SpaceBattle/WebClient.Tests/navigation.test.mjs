import test from 'node:test';
import assert from 'node:assert/strict';

test('the battle is the landing page after adding other sections', async () => {
    const pages = [{ id: 'replays' }, { id: 'bots' }, { id: 'lobby' }, { id: 'battle' }];
    globalThis.location = { hash: '' };
    globalThis.window = new EventTarget();
    globalThis.document = {
        querySelectorAll: selector => selector === '[data-page]' ? pages : [],
        dispatchEvent: () => true
    };
    await import('../SpaceBattle.Http/wwwroot/play/shell.mjs');
    assert.equal(pages.find(page => !page.hidden).id, 'battle');
    for (const hash of ['#lobby', '#main', '#bots']) {
        location.hash = hash;
        window.dispatchEvent(new Event('hashchange'));
        assert.equal(pages.find(page => !page.hidden).id, hash === '#main' ? 'battle' : hash.slice(1));
    }
});
