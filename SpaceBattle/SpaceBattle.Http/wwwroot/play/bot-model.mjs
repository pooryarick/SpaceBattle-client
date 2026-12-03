export const starterPrograms = Object.freeze({
    javascript: [
        "const fs = require('node:fs');",
        "const turn = JSON.parse(fs.readFileSync(0, 'utf8'));",
        "const ship = turn.ships.find(item => item.kind === 'Ship');",
        "const order = ship ? { id: ship.id, action: ship.ammo > 0 ? 'Shooting' : 'Rotation' } : null;",
        "console.log(JSON.stringify(order));"
    ].join('\n'),
    python: [
        'import json',
        'import sys',
        'turn = json.load(sys.stdin)',
        'ship = next((item for item in turn["ships"] if item["kind"] == "Ship"), None)',
        'order = None',
        'if ship:',
        '    action = "Shooting" if (ship.get("ammo") or 0) > 0 else "Rotation"',
        '    order = {"id": ship["id"], "action": action}',
        'print(json.dumps(order))'
    ].join('\n')
});

export function botResult(response) {
    if (response.status === 204) return { code: 'Accepted', text: 'Программа пропустила ход.' };
    if (response.data?.orderId) return { code: 'Queued', text: 'Приказ программы в очереди.', order: response.data.orderId };
    return { code: 'Accepted', text: 'Сервер принял приказ программы.' };
}

export const sourceBytes = text => new TextEncoder().encode(text).length;
