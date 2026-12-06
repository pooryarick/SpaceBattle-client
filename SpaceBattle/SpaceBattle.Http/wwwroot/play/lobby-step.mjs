import { proposalFleets } from './lobby-rules.mjs';

export function lobbyStep(status, proposal, player) {
    if (status === 'archived' || status === 'finished') return 'finished';
    if (status === 'running' || proposal?.hasStarted) return 'battle';
    if (status === 'unknown') return 'loading';
    if (!proposal) return 'propose';
    const confirmed = proposal.confirmedBy ?? [];
    if (!confirmed.includes(player)) return 'confirm';
    return confirmed.length >= (proposalFleets(proposal).length || 2) ? 'start' : 'wait';
}
