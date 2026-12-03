const observers = new Set();
const selectionObservers = new Set();
let view = { mode: 'idle', game: null, player: null, frame: null, blend: 0 };
let selected = null;

export const getBattle = () => view;
export const getSelection = () => selected;

export function observeBattle(observer) {
    observers.add(observer);
    observer(view);
    return () => observers.delete(observer);
}

export function observeSelection(observer) {
    selectionObservers.add(observer);
    observer(selected);
    return () => selectionObservers.delete(observer);
}

export function selectUnit(id) {
    const next = view.frame?.items.find(item => item.id === id && !item.destroyed)?.id ?? null;
    if (selected === next) return;
    selected = next;
    for (const observer of selectionObservers) observer(selected);
}

export function publishBattle(next) {
    const same = view.mode === next.mode && view.game === next.game && view.player === next.player;
    view = next;
    selectUnit(same ? selected : null);
    for (const observer of observers) observer(view);
}
