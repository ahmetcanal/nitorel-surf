/** How often the pinned list asks Dump for changes: 15 s, doubling per failure up to 5 min. */
export function nextDumpPollDelay(failures: number): number {
  return Math.min(5 * 60_000, 15_000 * 2 ** Math.min(Math.max(failures, 0), 10))
}
