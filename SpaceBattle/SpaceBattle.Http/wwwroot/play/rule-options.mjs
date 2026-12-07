import { fleetPresets, meteorPackage, proposalMeteors } from './lobby-rules.mjs';
import { isObject, ownValue, selectPackage, setRuleValue } from './rules-draft.mjs';

const fleetKey = 'Fleet.Starting';

function selectedFleet(rules) {
    const fleets = rules.parameters?.[fleetKey]?.fleets;
    const entries = Object.values(fleets ?? {});
    return Object.entries(fleetPresets).find(([, fleet]) => entries.length === 2 && entries.every(ships =>
        Array.isArray(ships) && ships.length === fleet.length && ships.every((ship, index) => ship === fleet[index])
    ))?.[0] ?? 'custom';
}

function setFleet(rules, preset, template) {
    const players = Object.keys(rules.parameters?.[fleetKey]?.fleets ?? {});
    const fleets = players.length
        ? Object.fromEntries(players.map(player => [player, [...fleetPresets[preset]]]))
        : template(preset, false).parameters[fleetKey].fleets;
    return setRuleValue(rules, [fleetKey, 'fleets'], fleets);
}

export function createRuleOptions({ root, template, change }) {
    const byId = name => root.getElementById('lobby-' + name);
    const fleet = byId('fleet-preset');
    const meteors = byId('meteors');
    const fields = createSchemaFields(root, byId('rule-fields'), change);
    let active = false;
    let simple;

    fleet.addEventListener('change', () => {
        if (active && !fleet.disabled && Object.hasOwn(fleetPresets, fleet.value))
            change(rules => setFleet(rules, fleet.value, template));
    });
    meteors.addEventListener('change', () => {
        if (active && !meteors.disabled) change(rules => selectPackage(rules, meteorPackage, meteors.checked));
    });

    return {
        reset() { active = false; simple = undefined; fields.render([], undefined, false); },
        template() { return template(simple?.preset, simple?.meteors); },
        render({ editing, enabled, rules, metadata, meteorAvailable }) {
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
            fields.render(metadata, rules?.parameters, active && enabled && Boolean(rules));
        }
    };
}

function createSchemaFields(root, container, change) {
    let previous;
    let controls = [];
    const write = (path, value) => change(rules => setRuleValue(rules, path, value));

    function element(tag, text) {
        const node = root.createElement(tag);
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function option(value, text) {
        const node = element('option', text);
        node.value = value;
        return node;
    }

    function field(path, schema) {
        const name = path.at(-1);
        const title = (schema.label || name) + (schema.unit ? ` (${schema.unit})` : '');
        const object = schema.type === 'object' && isObject(schema.fields);
        const node = element(object ? 'fieldset' : 'div');
        node.className = object ? 'rule-option-group' : 'rule-option';
        const summary = element(object ? 'legend' : 'label', title);
        const hint = element('small');
        const clear = element('button', 'Сбросить');
        clear.type = 'button';
        clear.setAttribute('aria-label', `Сбросить поле «${title}»`);
        clear.addEventListener('click', () => { if (!clear.disabled && !clear.hidden) write(path, undefined); });

        if (object) {
            const rows = element('div');
            rows.className = 'rule-option-grid';
            const children = Object.entries(schema.fields).filter(([, child]) => isObject(child))
                .map(([key, child]) => namedField([...path, key], child));
            rows.append(...children.map(child => child.node));
            node.append(summary, hint, rows, clear);
            return { node, render(value, fallback, enabled) {
                const foreign = value !== undefined && !isObject(value);
                hint.textContent = foreign ? `Значение в JSON (${value === null ? 'null' : 'другой тип'})` : schema.description ?? '';
                clear.hidden = value === undefined;
                clear.disabled = !enabled;
                for (const child of children) child.render(ownValue(value, child.name),
                    value === undefined ? ownValue(fallback, child.name) : undefined, enabled && !foreign);
            } };
        }

        const choices = schema.type === 'boolean' ? [{ value: true, label: 'Да' }, { value: false, label: 'Нет' }]
            : schema.type === 'enum' && Array.isArray(schema.choices) ? schema.choices.filter(choice => typeof choice?.value === 'string') : null;
        const numeric = schema.type === 'integer';
        if (!numeric && schema.type !== 'string' && !choices) {
            node.append(element('span', title), element('small', 'Изменяется в JSON'));
            return { node, render() {} };
        }

        const input = element(choices ? 'select' : 'input');
        input.id = 'rule-value-' + encodeURIComponent(JSON.stringify(path));
        input.dataset.rulePath = JSON.stringify(path);
        input.title = path.join(' → ');
        if (numeric) {
            input.type = 'number';
            input.step = '1';
            if (Number.isInteger(schema.minimum)) input.min = String(schema.minimum);
            if (Number.isInteger(schema.maximum)) input.max = String(schema.maximum);
        } else if (!choices) input.type = 'text';
        const unset = choices && option('', '');
        if (choices) input.append(unset, ...choices.map((choice, index) => option(String(index), choice.label ?? choice.value)));
        input.addEventListener(choices ? 'change' : 'input', () => {
            if (input.disabled) return;
            if (choices) write(path, input.value === '' ? undefined : choices[Number(input.value)].value);
            else if (!numeric) write(path, input.value);
            else if (!input.validity?.badInput) write(path, input.value === '' ? undefined : Number(input.value));
        });
        summary.append(input);
        node.append(summary, hint, clear);
        return { node, render(value, fallback, enabled) {
            const defaultValue = fallback === undefined ? schema.defaultValue : fallback;
            const choiceIndex = choices?.findIndex(choice => choice.value === value);
            const displayable = choices ? choiceIndex >= 0 : typeof value === (numeric ? 'number' : 'string');
            const defaultChoice = choices?.find(choice => choice.value === defaultValue);
            if (choices) unset.textContent = value !== undefined && !displayable ? 'Задано в JSON'
                : defaultChoice ? `По умолчанию · ${defaultChoice.label}` : 'Не задано';
            else input.placeholder = value === undefined && defaultValue !== undefined ? String(defaultValue) : '';
            const text = displayable ? String(choices ? choiceIndex : value) : '';
            if (input.value !== text) input.value = text;
            input.disabled = !enabled;
            clear.hidden = value === undefined;
            clear.disabled = !enabled;
            hint.textContent = [
                value !== undefined && !displayable ? `Значение в JSON (${value === null ? 'null' : 'другой формат'})` : '',
                schema.required ? 'Обязательное поле.' : '', schema.description
            ].filter(Boolean).join(' ');
        } };
    }

    function namedField(path, schema) {
        return { ...field(path, schema), name: path.at(-1) };
    }

    return {
        render(metadata, parameters, enabled) {
            if (previous !== metadata) {
                previous = metadata;
                controls = metadata.filter(rule => typeof rule?.name === 'string' && isObject(rule.schema))
                    .map(rule => ({ ...namedField([rule.name], rule.schema), defaults: rule.defaults }));
                container.replaceChildren(...controls.map(control => control.node));
            }
            for (const control of controls)
                control.render(ownValue(parameters, control.name), control.defaults, enabled);
        }
    };
}
