import { gamePath } from './api.mjs';

export async function readLobby(request, game, { signal, inspectBattle = true } = {}) {
    const root = gamePath(game);
    let proposal = null;
    let hasRoom = false;
    try {
        ({ data: proposal } = await request(root + '/rules', { signal }));
        hasRoom = true;
        if (!proposal?.hasStarted) return { status: 'room', proposal };
    } catch (error) {
        if (error.status !== 404) throw error;
    }

    if (inspectBattle) {
        try {
            const { data } = await request(root + '/result', { signal });
            if (data?.isFinished) return { status: 'finished', proposal };
            if (data?.hasStarted) return { status: 'running', proposal };
        } catch (error) {
            if (error.status !== 404) throw error;
        }
    }
    return { status: hasRoom ? 'running' : 'missing', proposal };
}
