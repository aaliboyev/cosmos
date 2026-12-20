/* The public tour only plays the built-in itinerary. Its clock runs in real
   seconds, independently of the simulation clock and the dev director. */
import { store } from '../../shared/store';
import { toggles, type Toggles } from '../state';

// Phase is the mid-shot angle from the Sun. Sweep is signed travel in
// degrees around the pole. Alternate close passes with arrivals and reveals.
export const STOPS = [
  { name: 'Sun', color: '#ffcf7d', phase: 0, sweep: 36, dolly: 'out' },
  { name: 'Mercury', color: '#c1b3a4', phase: -44, sweep: -54, dolly: 'pass' },
  { name: 'Venus', color: '#f7ce91', phase: 58, sweep: 44, dolly: 'in' },
  { name: 'Earth', color: '#66b7ff', phase: -62, sweep: 58, dolly: 'pass' },
  { name: 'Mars', color: '#ec9060', phase: 40, sweep: -50, dolly: 'out' },
  { name: 'Jupiter', color: '#eac49f', phase: -36, sweep: 42, dolly: 'in' },
  { name: 'Saturn', color: '#f4dcab', phase: 46, sweep: 58, dolly: 'pass' },
  { name: 'Uranus', color: '#9cdadf', phase: -42, sweep: -46, dolly: 'out' },
  { name: 'Neptune', color: '#7296ff', phase: 54, sweep: -40, dolly: 'pass' },
  { name: 'Pluto', color: '#d6b795', phase: -38, sweep: 32, dolly: 'out' },
] as const;

export const SHOT_SECONDS = 16;
export const FADE_SECONDS = 1;
export interface Shot {
  index: number;
  solo: boolean;
  elapsed: number;
  paused: boolean;
}

export const tour = store<Shot | null>(null);
let previous: Toggles | null = null;

export function startTour(index?: number) {
  if (tour.get() || (index !== undefined && !STOPS[index])) return;
  previous = toggles.get();
  // Leave scale and drift alone. Resetting drift would erase the user's trails.
  toggles.set({ ...previous, labels: false, orbits: false, constellations: false, shadows: false, belts: false });
  tour.set({ index: index ?? 0, solo: index !== undefined, elapsed: 0, paused: false });
}

export function exitTour() {
  if (previous) toggles.set(previous);
  previous = null;
  tour.set(null);
}

export function pauseTour() {
  const shot = tour.get();
  if (!shot) return;
  // Never freeze on a black frame.
  const elapsed = Math.max(FADE_SECONDS, Math.min(shot.elapsed, SHOT_SECONDS - FADE_SECONDS));
  tour.set({ ...shot, elapsed, paused: !shot.paused });
}

export function skipStop(direction: -1 | 1) {
  const shot = tour.get();
  if (!shot || shot.solo || !STOPS[shot.index + direction]) return;
  tour.set({ ...shot, index: shot.index + direction, elapsed: shot.paused ? FADE_SECONDS : 0 });
}

export function advanceTour(dt: number): Shot | null {
  const shot = tour.get();
  if (!shot || shot.paused) return shot;
  const elapsed = shot.elapsed + dt;
  if (elapsed < SHOT_SECONDS) tour.set({ ...shot, elapsed });
  else if (shot.solo || shot.index === STOPS.length - 1) exitTour();
  else tour.set({ ...shot, index: shot.index + 1, elapsed: elapsed - SHOT_SECONDS });
  return tour.get();
}
