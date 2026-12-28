export const byId = id => document.getElementById(id);

let signedIn = false;
let replayOpen = false;
let visiblePage;

export function announce(message) {
    byId('announcements').textContent = message;
}

export function resetNavigation(active) {
    signedIn = active;
    showFromLocation();
}

export function setReplayOpen(open) {
    replayOpen = open;
    if (!open) showFromLocation();
}

export function showPage(page, { replace = false } = {}) {
    const hash = '#' + accessiblePage(page);
    if (location.hash === hash) return;
    if (replace) {
        history.replaceState(null, '', hash);
        showFromLocation();
    } else {
        location.hash = hash;
    }
}

function accessiblePage(requested) {
    if (requested === 'battle') return replayOpen ? 'battle' : 'replays';
    if (requested === 'replays' || requested === 'login') return requested;
    if (signedIn && ['bots', 'lobby'].includes(requested)) return requested;
    return signedIn ? 'lobby' : 'login';
}

function showFromLocation() {
    const requested = location.hash.slice(1);
    const page = accessiblePage(requested === 'main' ? visiblePage : requested);
    if (requested && requested !== 'main' && requested !== page)
        history.replaceState(null, '', '#' + page);
    for (const section of document.querySelectorAll('[data-page]')) section.hidden = section.id !== page;
    for (const tab of document.querySelectorAll('[data-tab]')) {
        tab.hidden = accessiblePage(tab.dataset.tab) !== tab.dataset.tab;
        if (tab.dataset.tab === (page === 'battle' ? 'replays' : page)) tab.setAttribute('aria-current', 'page');
        else tab.removeAttribute('aria-current');
    }
    if (visiblePage === page) return;
    const heading = visiblePage && requested !== 'main' && byId(page)?.querySelector('h1');
    if (heading) {
        heading.tabIndex = -1;
        heading.focus();
    }
    visiblePage = page;
    document.dispatchEvent(new CustomEvent('play:navigation', { detail: page }));
}

window.addEventListener('hashchange', showFromLocation);
showFromLocation();
