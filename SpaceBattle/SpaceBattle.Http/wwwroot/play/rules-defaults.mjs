import { gamePath } from './api.mjs';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export async function expandRules(rules, { request, game, revision, catalog, packages, signal }) {
    const plugins = rules.plugins ?? [];
    // An extension schema can expand sections into parameters. Only the server knows those mappings.
    if (rules.sections || (rules.schemaVersion != null && rules.schemaVersion !== 1) ||
        (!rules.plugins && Object.keys(rules).some(key => Array.isArray(rules[key]) && key !== 'availableActions'))) {
        return { rules, missing: [], customFormat: true };
    }

    async function readPackage(name) {
        if (packages.has(name)) return packages.get(name);
        if (!catalog.includes(name)) throw new Error('Плагин не найден в каталоге.');
        const { data } = await request('/rule-library/plugins/' + encodeURIComponent(name), { signal });
        if (data?.name !== name || !Array.isArray(data.actions) || !Array.isArray(data.rules))
            throw new Error('Сервер вернул неполное описание плагина.');
        if (!signal.aborted) packages.set(name, data);
        return data;
    }

    async function readPreview() {
        if (revision == null) return null;
        const { data } = await request(`${gamePath(game)}/rules/${revision}/preview`, { signal });
        if (data?.revision !== revision || !isObject(data.actions) || !isObject(data.parameters))
            throw new Error('Сервер вернул неполный предварительный просмотр.');
        return data;
    }

    const [previewResult, ...details] = await Promise.allSettled([readPreview(), ...plugins.map(readPackage)]);
    const preview = previewResult.status === 'fulfilled' ? previewResult.value : null;
    const actions = new Map();
    const parameters = new Map();
    const missing = [];
    for (const [index, result] of details.entries()) {
        if (result.status === 'rejected') {
            missing.push(plugins[index]);
            continue;
        }
        for (const action of result.value.actions) actions.set(action.name, action.defaultSteps);
        for (const rule of result.value.rules)
            if (Object.hasOwn(rule, 'defaults')) parameters.set(rule.name, rule.defaults);
    }

    const availableActions = rules.availableActions ??
        (preview ? Object.keys(preview.actions) : missing.length ? undefined : [...actions.keys()]);
    return {
        rules: {
            ...rules,
            plugins,
            actions: { ...Object.fromEntries(actions), ...preview?.actions, ...rules.actions },
            parameters: { ...Object.fromEntries(parameters), ...preview?.parameters, ...rules.parameters },
            ...(availableActions === undefined ? {} : { availableActions })
        },
        missing,
        previewUnavailable: previewResult.status === 'rejected',
        usedPreview: Boolean(preview)
    };
}
