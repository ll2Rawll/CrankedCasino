// A timing pilot for repeatable gameplay/replay tests, never shipped in the game.
export function shouldTap(s) {
  if (s.time <= 0) return false;
  const dx = s.hoop.x - s.x / 1000,
    dy = s.y / 1000 - s.hoop.y;
  const landing = s.x / 1000 + (s.vx / 1000) * 65;
  return (
    s.vy > -1200 &&
    ((dy > -70 && Math.abs(dx) > 20) || dy > 15 || (Math.abs(dx) < 22 && Math.abs(landing - s.hoop.x) > 12 && dy < -35))
  );
}
