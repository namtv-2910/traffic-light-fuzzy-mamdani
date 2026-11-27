const YELLOW_SECONDS = 2.5;

function greenEnd(phase) {
  return Math.max(0, phase.seconds - YELLOW_SECONDS);
}

export function signalColor(phase, elapsed, direction) {
  if (phase?.movement !== "vehicles" || !phase.active_approaches.includes(direction)) return "red";
  return elapsed < greenEnd(phase) ? "green" : "yellow";
}

export function signalSecondsRemaining(phase, elapsed, color) {
  // With two alternating axes, red ends when the other axis finishes its phase.
  const changeAt = color === "green" ? greenEnd(phase) : phase.seconds;
  return Math.ceil(Math.max(0, changeAt - elapsed));
}
