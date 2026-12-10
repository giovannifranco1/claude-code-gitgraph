import type { Badge, FlowConfig, FlowTopic, Graph, Track } from '../types'
import { flowMenuFor, preferredRemote } from './flow'

export type MenuItem = {
  id: string
  label: string
  // The git commands the item runs, in order (several for a push to every remote).
  runs?: string[][]
  isNetwork?: boolean
  copy?: string
  isRename?: boolean
  // A push: its argv with REMOTE where each chosen remote goes (see pushRuns).
  pushArgs?: string[]
  // A git flow action on a work branch (./flow.ts), run with the flow's environment.
  flow?: { action: 'finish' | 'update'; topic: FlowTopic }
  // A local branch's delete, which asks whether to force it, and the remotes holding a
  // branch of its name (asked whether to delete it there too).
  deleteBranch?: string
  deleteRemotes?: string[]
  // A branch to compare the current branch with.
  compare?: string
  // A local branch's worktree: a new one on it, or the one it is open in.
  worktree?: 'new' | 'show'
  // A checkout of a branch only behind its remote: it asks whether to pull too.
  choice?: CheckoutChoice
}

export const REMOTE = '<remote>'

// `origin/feat/x` → remote `origin`, branch `feat/x`; the longest known remote wins.
export function splitRemote(ref: string, remotes: string[]): { remote: string; branch: string } {
  const remote = [...remotes].sort((a, b) => b.length - a.length).find(r => ref.startsWith(`${r}/`)) ?? ''
  return { remote, branch: remote ? ref.slice(remote.length + 1) : ref }
}

export const renameArgs = (from: string, to: string) => ['branch', '-m', from, to]

// Stashes every uncommitted change, untracked files too (nothing left behind); with a message
// when given, else git names it after the commit it sits on.
export const stashArgs = (message: string) => ['stash', 'push', '--include-untracked', ...(message.trim() ? ['-m', message.trim()] : [])]

// A stash put back onto the working tree (`apply` keeps it, `pop` drops it after) or dropped,
// and what the toast says once it is done.
export type StashVerb = 'apply' | 'pop' | 'drop'
export const stashRunArgs = (verb: StashVerb, name: string) => ['stash', verb, name]
export const STASH_DONE: Record<StashVerb, string> = { apply: 'Applied', pop: 'Popped', drop: 'Dropped' }

// Resets the uncommitted changes: mixed unstages them (the files stay as they are), hard discards
// those of tracked files. Untracked files stay either way: no `git clean`.
export type ResetMode = 'mixed' | 'hard'
export const resetArgs = (mode: ResetMode) => ['reset', ...(mode === 'hard' ? ['--hard'] : [])]

// The branch delete lives with the other steps (a classic finish deletes its branch too).
export { deleteBranchArgs, deleteBranchSteps } from './flow'

const act = (id: string, label: string, args: string[], isNetwork = false): MenuItem => ({
  id,
  label,
  runs: [args],
  isNetwork,
})

// The push of a branch or tag: one item; the remotes are chosen in the menu.
const pushItem = (remotes: string[], args: string[]): MenuItem[] =>
  remotes.length ? [{ id: 'push', label: 'Push branch…', pushArgs: args, isNetwork: true }] : []

// One push per chosen remote, in the order given.
export const pushRuns = (item: MenuItem, remotes: string[]): string[][] =>
  remotes.map(r => (item.pushArgs ?? []).map(a => (a === REMOTE ? r : a)))

// What the push starts with: the remotes the branch tracks, else origin, else the first.
export function defaultPushRemotes(badge: Badge, remotes: string[]): string[] {
  const tracked = badge.remotes.filter(r => remotes.includes(r))
  if (tracked.length) return tracked
  const first = preferredRemote(remotes)
  return first ? [first] : []
}

// Only behind, never diverged: the pull is a fast-forward, nothing to merge.
const isOnlyBehind = (t: Partial<Track> | undefined) => !!t?.behind && !t.ahead

// What checking the ref out runs: a local branch by name; a remote one, its local branch
// when there is one, else a new tracking branch; null where there is nothing to check out
// (the current branch, tags).
export function checkoutArgs(badge: Badge, remotes: string[] = [], locals: string[] = []): string[] | null {
  if (badge.kind === 'branch') return ['checkout', badge.label]
  if (badge.kind !== 'remote') return null
  const local = localOf(badge.label, remotes, locals)
  return local ? ['checkout', local] : ['switch', '--track', badge.label]
}

// The local branch of a remote one's name (`origin/feat` → `feat`), null when there is none.
function localOf(ref: string, remotes: string[], locals: string[] = []): string | null {
  const { branch } = splitRemote(ref, remotes)
  return locals.includes(branch) ? branch : null
}

// Checks the branch out and brings in its remote's commits: what the checkout choice's
// "& pull changes" runs.
const checkoutPull = (branch: string, pull: string[]): MenuItem => ({
  id: 'checkout-pull',
  label: 'Checkout & pull',
  runs: [['checkout', branch], ['pull', '--ff-only', ...pull]],
  isNetwork: true,
})

// A branch only behind its remote, as a checkout can pull it: the local branch (a remote
// branch's own local one), how far behind, what it is behind, and its checkout & pull;
// null for any other ref. Its checkout (the menu's, the details', a double click) asks
// first, as VS Code Git Graph does. A branch's sync is its badge's, else the graph's tracks.
export type CheckoutChoice = { local: string; behind: number; upstream: string; pull: MenuItem }

export function checkoutChoice(badge: Badge, remotes: string[], graph: Pick<Graph, 'locals' | 'tracks'> = {}): CheckoutChoice | null {
  if (badge.kind === 'branch') {
    const track = badge.behind || badge.ahead ? badge : graph.tracks?.[badge.label]
    return track && isOnlyBehind(track) ? { local: badge.label, behind: track.behind ?? 0, upstream: 'its upstream', pull: checkoutPull(badge.label, []) } : null
  }
  if (badge.kind !== 'remote') return null
  const { remote, branch } = splitRemote(badge.label, remotes)
  const local = localOf(badge.label, remotes, graph.locals)
  const track = local ? graph.tracks?.[local] : undefined
  if (!local || !remote || !track || !isOnlyBehind(track)) return null
  return { local, behind: track.behind, upstream: badge.label, pull: checkoutPull(local, [remote, branch]) }
}

const withChoice = (item: MenuItem, choice: CheckoutChoice | null): MenuItem => (choice ? { ...item, choice } : item)

// The ref's context menu, as the VS Code Git Graph offers it; a git flow work branch's
// leads with its flow actions.
export function menuFor(badge: Badge, remotes: string[], flow: FlowConfig | null = null, graph: Pick<Graph, 'locals' | 'tracks'> = {}): MenuItem[] {
  const name = badge.label
  const copy: MenuItem = { id: 'copy', label: 'Copy name', copy: name }
  switch (badge.kind) {
    case 'head':
    case 'branch': {
      const isHead = badge.kind === 'head'
      return [
        ...flowMenuFor(name, flow),
        ...(isHead ? [] : [withChoice(act('checkout', 'Checkout', checkoutArgs(badge) ?? []), checkoutChoice(badge, remotes, graph))]),
        { id: 'rename', label: 'Rename…', isRename: true },
        ...pushItem(remotes, ['push', '-u', REMOTE, name]),
        ...(isHead
          ? []
          : [
              act('merge', 'Merge into current branch', ['merge', name]),
              act('rebase', 'Rebase current branch on this', ['rebase', name]),
              { id: 'compare', label: 'Compare with current branch', compare: name },
              // git refuses a second worktree on a branch already open in one
              badge.worktree ? { id: 'worktree', label: 'Show worktree', worktree: 'show' as const } : { id: 'worktree', label: 'New worktree…', worktree: 'new' as const },
              { id: 'delete', label: 'Delete branch…', deleteBranch: name, deleteRemotes: badge.remotes },
            ]),
        copy,
      ]
    }
    case 'remote': {
      const { remote, branch } = splitRemote(name, remotes)
      const local = localOf(name, remotes, graph.locals)
      return [
        withChoice(act('checkout', local ? 'Checkout existing branch' : 'Checkout (new local branch)', checkoutArgs(badge, remotes, graph.locals) ?? []), checkoutChoice(badge, remotes, graph)),
        ...(remote ? [act('fetch', 'Fetch', ['fetch', remote, branch], true)] : []),
        act('merge', 'Merge into current branch', ['merge', name]),
        { id: 'compare', label: 'Compare with current branch', compare: name },
        ...(remote ? [act('delete', `Delete on ${remote}`, ['push', remote, '--delete', branch], true)] : []),
        copy,
      ]
    }
    case 'tag':
      return [
        ...pushItem(remotes, ['push', REMOTE, `refs/tags/${name}`]).map(i => ({ ...i, label: 'Push tag…' })),
        act('delete', 'Delete tag', ['tag', '-d', name]),
        copy,
      ]
    default:
      return []
  }
}

// The menu's groups, drawn as a list with a rule between them: git flow, the branch
// actions, rename and copy, then the deletes last.
const GROUP_OF: Record<string, number> = { rename: 2, copy: 2, delete: 3 }
const groupOf = (id: string) => (id.startsWith('flow-') ? 0 : (GROUP_OF[id] ?? 1))

export function menuGroups(items: MenuItem[]): MenuItem[][] {
  const groups: MenuItem[][] = [[], [], [], []]
  for (const item of items) groups[groupOf(item.id)]?.push(item)
  return groups.filter(g => g.length > 0)
}
