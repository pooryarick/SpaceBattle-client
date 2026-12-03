export const trainingPilot = 'Учебный флот';

export function trainingFrame() {
    const item = (id, kind, owner, x, y, direction = 0) => ({ id, kind, owner, position: [x, y], direction, destroyed: false });
    return {
        archived: false, progress: { hasStarted: true, isFinished: false, winner: null },
        items: [
            item('Vega-01', 'Ship', trainingPilot, -18, -3, 0),
            item('Vega-02', 'Ship', trainingPilot, -14, 5, 0),
            item('Atlas-03', 'Tanker', trainingPilot, -20, 5, 0),
            item('Orion-01', 'Ship', 'Орион', 17, 5, 4),
            item('Orion-02', 'Ship', 'Орион', 15, -5, 4),
            item('M-17', 'Meteor', null, 2, -6),
            item('M-18', 'Meteor', null, -6, 7),
            item('P-01', 'Projectile', trainingPilot, -3, -3),
            item('P-02', 'Projectile', 'Орион', 3, 5, 4)
        ]
    };
}
