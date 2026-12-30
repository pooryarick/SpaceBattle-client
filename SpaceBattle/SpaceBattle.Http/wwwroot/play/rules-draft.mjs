export const standardPackages = Object.freeze([
    'battle-v1', 'battle-presentation-v1', 'movement-v1', 'single-step-v1',
    'rotation-v1', 'shooting-v1', 'refuel-v1', 'damage-v1', 'collisions-v1',
    'battle-limits-v1', 'starting-fleet-v1', 'automatic-program-battle-v1'
]);

const ruleFields = ['schemaVersion', 'sections', 'actions', 'parameters', 'plugins', 'availableActions'];
const playbackPackage = 'battle-replay-v1';
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function requireNames(value, field) {
    if (!Array.isArray(value) || value.some(name => typeof name !== 'string' || !name.trim()))
        throw new Error(`«${field}» должен быть массивом непустых строк.`);
}

export function parseRulesDraft(text) {
    let rules;
    try { rules = JSON.parse(text); }
    catch { throw new Error('Проверьте синтаксис JSON.'); }
    if (!isObject(rules)) throw new Error('Правила должны быть объектом JSON.');
    if (Number.isInteger(rules.schemaVersion) && rules.schemaVersion !== 1) return rules;
    if (!Object.hasOwn(rules, 'plugins') && !Object.hasOwn(rules, 'availableActions') &&
        !isObject(rules.actions) && !isObject(rules.parameters) &&
        Object.keys(rules).length && Object.values(rules).every(Array.isArray)) {
        validateActions(rules);
        return rules;
    }
    if (rules.availableActions === null) delete rules.availableActions;
    const unknown = Object.keys(rules).find(key => !ruleFields.includes(key));
    if (unknown) throw new Error(`Неизвестное поле правил «${unknown}».`);

    for (const field of ['actions', 'parameters', 'sections'])
        if (Object.hasOwn(rules, field) && !isObject(rules[field]))
            throw new Error(`«${field}» должен быть объектом JSON.`);
    validateActions(rules.actions ?? {});
    for (const field of ['plugins', 'availableActions']) {
        if (!Object.hasOwn(rules, field)) continue;
        requireNames(rules[field], field);
        if (new Set(rules[field]).size !== rules[field].length) throw new Error(`Уберите повторения из «${field}».`);
    }
    return rules;
}

function validateActions(actions) {
    for (const [action, steps] of Object.entries(actions)) {
        requireNames(steps, action);
        if (!action.trim() || !steps.length) throw new Error('Для каждого действия нужны имя и хотя бы один шаг.');
    }
}

export function proposalDraft(rules) {
    return Object.fromEntries(ruleFields.filter(key => rules?.[key] != null).map(key => [key, rules[key]]));
}

export function selectPackage(rules, name, selected) {
    const plugins = rules.plugins ?? [];
    const next = selected ? [...new Set([...plugins, name])] : plugins.filter(plugin => plugin !== name);
    return { ...rules, plugins: next };
}

export function withBattlePlayback(rules, catalog) {
    const plugins = rules.plugins ?? [];
    if (!catalog.includes(playbackPackage) || plugins.includes(playbackPackage)
        || !plugins.includes('battle-v1') || !plugins.includes('battle-presentation-v1'))
        return rules;
    return selectPackage(rules, playbackPackage, true);
}

export function standardRules(rules, catalog) {
    const missing = standardPackages.filter(name => !catalog.includes(name));
    if (missing.length) throw new Error(`На сервере нет штатных пакетов: ${missing.join(', ')}.`);
    const packages = standardPackages.concat(rules.parameters?.['Battle.Meteors'] && catalog.includes('meteors-v1') ? ['meteors-v1'] : []);
    const plugins = [...new Set([...packages, ...(rules.plugins ?? [])])];
    return withBattlePlayback({
        ...rules, plugins,
        parameters: { ...rules.parameters, 'Programs.Automatic': true }
    }, catalog);
}
