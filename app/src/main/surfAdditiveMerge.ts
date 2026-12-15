import type { normalizeSurfState } from './surfStatePolicy'
type State = ReturnType<typeof normalizeSurfState>
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
// Automatic pull is deliberately limited to an append-only list. All browser layout,
// collections, deletions, changes to existing repo names and reordered lists require review.
export function planGitHubAppendMerge(base: State, local: State, remote: State): string[] | null {
  const without = (s: State) => ({ ...s, githubRepos: [] })
  if (!eq(without(base), without(local)) || !eq(without(base), without(remote))) return null
  const append = (s: string[]) =>
    base.githubRepos.every((v, i) => s[i] === v) &&
    new Set(s.map((x) => x.toLowerCase())).size === s.length
  if (!append(local.githubRepos) || !append(remote.githubRepos)) return null
  // Remote order is canonical; append local additions not already present remotely.
  const result = [...remote.githubRepos],
    seen = new Set(result.map((x) => x.toLowerCase()))
  for (const repo of local.githubRepos) {
    if (!seen.has(repo.toLowerCase())) {
      seen.add(repo.toLowerCase())
      result.push(repo)
    }
  }
  return result.length <= 100 ? result : null
}
