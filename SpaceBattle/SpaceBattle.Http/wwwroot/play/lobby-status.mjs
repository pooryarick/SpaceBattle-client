import { gamePath } from './api.mjs';

export async function readLobby(request, game, { signal, inspectBattle = true } = {}) {
    const root = gamePath(game);
    try {
        const { data: proposal } = await request(root + '/rules', { signal });
        return { status: 'room', proposal };
    } catch (error) {
        if (error.status !== 404) throw error;
    }

    if (inspectBattle) {
        try {
            const { data } = await request(root + '/state', { signal });
            if (data?.archived) return { status: 'archived', proposal: null };
            if (data?.progress?.isFinished) return { status: 'finished', proposal: null };
            if (data?.progress?.hasStarted) return { status: 'running', proposal: null };
        } catch (error) {
            if (error.status !== 404) throw error;
        }
    }
    return { status: 'missing', proposal: null };
}
