export function firstContact(start, end, obstacles, radius) {
    const dx = end[0] - start[0], dy = end[1] - start[1];
    const lengthSq = dx * dx + dy * dy;
    let first = null;
    let earliest = Infinity;
    for (const obstacle of obstacles) {
        const x = start[0] - obstacle.position[0], y = start[1] - obstacle.position[1];
        const separation = x * x + y * y - radius * radius;
        let time = 0;
        if (separation > 0) {
            const approach = x * dx + y * dy;
            const discriminant = approach * approach - lengthSq * separation;
            if (lengthSq === 0 || discriminant < 0) continue;
            time = (-approach - Math.sqrt(discriminant)) / lengthSq;
        }
        if (time >= 0 && time <= 1 && time < earliest) {
            first = obstacle;
            earliest = time;
        }
    }
    return first;
}
