import { fleetPresets, meteorDefaults, meteorPackage, proposalMeteors } from './lobby-rules.mjs';
import { selectPackage } from './rules-draft.mjs';

const fleetKey = 'Fleet.Starting';
const meteorKey = 'Battle.Meteors';

const groups = [
    { container: 'ship-options', fields: [['Ship.Speed', 'Скорость корабля за шаг', [0, 1, 2, 3, 5]]] },
    {
        container: 'projectile-options', toggle: 'projectile-override', key: 'Shooting.Projectile',
        defaults: { speed: 2, damage: 1 },
        fields: [['speed', 'Скорость снаряда за шаг', [0, 1, 2, 4, 8]], ['damage', 'Урон снаряда', [0, 1, 2, 3, 5]]]
    },
    {
        container: 'limit-options', toggle: 'limit-override', key: 'Battle.Limits',
        defaults: { battleRounds: 600, projectileRounds: 30 },
        fields: [['battleRounds', 'Лимит раундов боя', [30, 60, 120, 300, 600]],
            ['projectileRounds', 'Время жизни снаряда, раунды', [5, 10, 15, 30, 60]]]
    },
    {
        container: 'meteor-options', key: meteorKey, defaults: meteorDefaults,
        fields: [['speed', 'Скорость метеоритов за раунд', [1, 2, 5, 10]],
            ['intervalRounds', 'Интервал появления, раунды', [1, 2, 4, 8]],
            ['maxActive', 'Одновременных метеоритов', [1, 2, 4, 6]]]
    }
];

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function setParameter(rules, key, value) {
    const parameters = { ...rules.parameters };
    if (value === undefined) delete parameters[key];
    else parameters[key] = value;
    return { ...rules, parameters };
}

export function setMeteors(rules, enabled) {
    const updated = enabled || rules.plugins ? selectPackage(rules, meteorPackage, enabled) : rules;
    const settings = enabled ? rules.parameters?.[meteorKey] ?? { ...meteorDefaults } : undefined;
    return setParameter(updated, meteorKey, settings);
}

function selectedFleet(rules) {
    const fleets = rules.parameters?.[fleetKey]?.fleets;
    const entries = Object.values(fleets ?? {});
    return Object.entries(fleetPresets).find(([, fleet]) => entries.length === 2 && entries.every(ships =>
        Array.isArray(ships) && ships.length === fleet.length && ships.every((ship, index) => ship === fleet[index])
    ))?.[0] ?? 'custom';
}

function setFleet(rules, preset, template) {
    const current = rules.parameters?.[fleetKey];
    const players = Object.keys(current?.fleets ?? {});
    const fleets = players.length
        ? Object.fromEntries(players.map(player => [player, [...fleetPresets[preset]]]))
        : template(preset, false).parameters[fleetKey].fleets;
    return setParameter(rules, fleetKey, { ...current, fleets });
}

export function createRuleOptions({ root, template, change }) {
    const byId = name => root.getElementById('lobby-' + name);
    const fleet = byId('fleet-preset');
    const meteors = byId('meteors');
    const meteorOptions = byId('meteor-options');
    let active = false;
    let simple;

    fleet.addEventListener('change', () => {
        if (active && Object.hasOwn(fleetPresets, fleet.value)) change(rules => setFleet(rules, fleet.value, template));
    });
    meteors.addEventListener('change', () => {
        if (active) change(rules => setMeteors(rules, meteors.checked));
    });

    function option(value, text) {
        const element = root.createElement('option');
        element.value = value;
        element.textContent = text;
        return element;
    }

    const controls = groups.map(group => {
        const toggle = group.toggle && byId(group.toggle);
        toggle?.addEventListener('change', () => change(rules =>
            setParameter(rules, group.key, toggle.checked ? { ...group.defaults } : undefined)));
        const fields = group.fields.map(([key, title, choices]) => {
            const label = root.createElement('label');
            label.textContent = title;
            const select = root.createElement('select');
            select.id = 'lobby-option-' + (group.key ?? key) + '-' + key;
            const unset = option('', group.key ? 'По умолчанию' : 'Из настроек корабля');
            unset.disabled = Boolean(group.key);
            const custom = option('custom', 'Задано в JSON');
            custom.disabled = true;
            select.append(unset, ...choices.map(value => option(String(value), String(value))), custom);
            select.addEventListener('change', () => change(rules => {
                if (!group.key) return setParameter(rules, key, select.value === '' ? undefined : Number(select.value));
                const current = rules.parameters?.[group.key];
                return setParameter(rules, group.key, {
                    ...group.defaults, ...(isObject(current) ? current : {}), [key]: Number(select.value)
                });
            }));
            label.append(select);
            return { key, choices, select, custom, label };
        });
        byId(group.container).replaceChildren(...fields.map(field => field.label));
        return { ...group, toggle, fields };
    });

    return {
        reset() { active = false; simple = undefined; },
        template() { return template(simple?.preset, simple?.meteors); },
        render({ editing, enabled, rules, meteorAvailable }) {
            if (editing && !active) simple = { preset: fleet.value, meteors: meteors.checked };
            if (!editing && active) {
                fleet.value = simple.preset;
                meteors.checked = simple.meteors;
            }
            active = editing;
            fleet.disabled = meteors.disabled = !enabled || (active && !rules);
            if (active && rules) {
                fleet.value = selectedFleet(rules);
                meteors.checked = proposalMeteors({ rules });
                meteors.disabled ||= !meteorAvailable && !meteors.checked;
            }
            meteorOptions.hidden = !meteors.checked;
            for (const { key, toggle, fields } of controls) {
                const parameters = rules?.parameters ?? {};
                const present = Object.hasOwn(parameters, key);
                const usable = enabled && Boolean(rules) && (key !== meteorKey || meteors.checked);
                if (toggle) {
                    toggle.checked = present;
                    toggle.disabled = !usable;
                }
                for (const { key: field, choices, select, custom } of fields) {
                    const value = (key ? parameters[key] : parameters)?.[field];
                    select.disabled = !usable || (Boolean(toggle) && !present);
                    select.value = value === undefined ? '' : choices.includes(value) ? String(value) : 'custom';
                    custom.textContent = Number.isFinite(value) ? `Задано в JSON (${value})` : 'Задано в JSON';
                }
            }
        }
    };
}
