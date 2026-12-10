import { expect, test } from 'claude-code/testing'

import type { Badge, FlowConfig } from '../types'
import { checkoutArgs, checkoutChoice, deleteBranchArgs, deleteBranchSteps, defaultPushRemotes, menuFor, menuGroups, pushRuns, renameArgs, resetArgs, splitRemote, stashArgs, stashRunArgs } from '../hooks/menu'
import type { MenuItem } from '../hooks/menu'

const ids = (items: { id: string }[]) => items.map(i => i.id)

test('GG-12 a local branch gets the full branch menu', async () => {
  const items = menuFor({ kind: 'branch', label: 'feat', remotes: ['origin'] }, ['origin'])
  expect(ids(items)).toEqual(['checkout', 'rename', 'push', 'merge', 'rebase', 'compare', 'worktree', 'delete', 'copy'])
  const by = Object.fromEntries(items.map(i => [i.id, i]))
  expect(by.checkout?.runs?.[0]).toEqual(['checkout', 'feat'])
  expect(by.push?.label).toBe('Push branch…')
  expect(pushRuns(by.push!, ['origin'])).toEqual([['push', '-u', 'origin', 'feat']])
  expect(by.merge?.runs?.[0]).toEqual(['merge', 'feat'])
  expect(by.rebase?.runs?.[0]).toEqual(['rebase', 'feat'])
  expect(by.delete?.label).toBe('Delete branch…')
  expect(by.delete?.deleteBranch).toBe('feat')
  expect(by.delete?.deleteRemotes).toEqual(['origin'])
  expect(by.copy?.copy).toBe('feat')
})

test('GG-12 a branch delete runs here first, then, asked, on each remote holding it', async () => {
  const argsOf = (steps: { args: string[] }[]) => steps.map(s => s.args)
  expect(argsOf(deleteBranchSteps('feat', false, []))).toEqual([['branch', '-d', 'feat']])
  expect(deleteBranchSteps('feat', true, ['origin']).map(s => [s.failed, s.isNetwork])).toEqual([['Deleting feat failed', undefined], ['Deleting feat on origin failed', true]])
  expect(argsOf(deleteBranchSteps('feat', true, ['origin', 'github']))).toEqual([
    ['branch', '-D', 'feat'],
    ['push', 'origin', '--delete', 'feat'],
    ['push', 'github', '--delete', 'feat'],
  ])
})

test('GG-12 the checked-out branch cannot be checked out, merged, rebased or deleted', async () => {
  expect(ids(menuFor({ kind: 'head', label: 'main', remotes: [] }, ['up']))).toEqual(['rename', 'push', 'copy'])
  expect(pushRuns(menuFor({ kind: 'head', label: 'main', remotes: [] }, ['up']).find(i => i.id === 'push')!, ['up'])).toEqual([['push', '-u', 'up', 'main']])
})

test('GG-12 without remotes there is nothing to push to', async () => {
  expect(ids(menuFor({ kind: 'branch', label: 'feat', remotes: [] }, []))).not.toContain('push')
})

test('GG-12 a remote branch can be tracked, fetched, merged and deleted remotely', async () => {
  const items = menuFor({ kind: 'remote', label: 'my/remote/fix/x', remotes: [] }, ['origin', 'my/remote'])
  expect(ids(items)).toEqual(['checkout', 'fetch', 'merge', 'compare', 'delete', 'copy'])
  const by = Object.fromEntries(items.map(i => [i.id, i]))
  expect(by.checkout?.runs?.[0]).toEqual(['switch', '--track', 'my/remote/fix/x'])
  expect(by.fetch?.runs?.[0]).toEqual(['fetch', 'my/remote', 'fix/x'])
  expect(by.merge?.runs?.[0]).toEqual(['merge', 'my/remote/fix/x'])
  expect(by.delete?.runs?.[0]).toEqual(['push', 'my/remote', '--delete', 'fix/x'])
})

test('GG-12 a tag can be pushed, deleted and copied', async () => {
  const items = menuFor({ kind: 'tag', label: 'v1.0', remotes: [] }, ['origin'])
  expect(ids(items)).toEqual(['push', 'delete', 'copy'])
  expect(pushRuns(items[0]!, ['origin'])).toEqual([['push', 'origin', 'refs/tags/v1.0']])
  expect(items[1]?.runs?.[0]).toEqual(['tag', '-d', 'v1.0'])
})

test('GG-12 a detached HEAD has no menu', async () => {
  expect(menuFor({ kind: 'detached', label: 'HEAD', remotes: [] }, ['origin'])).toEqual([])
})

test('GG-12 remote names are matched longest first', async () => {
  expect(splitRemote('origin/feat/x', ['origin'])).toEqual({ remote: 'origin', branch: 'feat/x' })
  expect(splitRemote('a/b/c', ['a', 'a/b'])).toEqual({ remote: 'a/b', branch: 'c' })
  expect(splitRemote('nope', ['origin'])).toEqual({ remote: '', branch: 'nope' })
})

test('GG-12 rename passes both names as their own arguments', async () => {
  expect(renameArgs('feat', 'feat-2')).toEqual(['branch', '-m', 'feat', 'feat-2'])
})

test('GG-12 one push item whatever the remotes; it runs one push per chosen remote', async () => {
  const items = menuFor({ kind: 'branch', label: 'feat', remotes: ['github'] }, ['github', 'origin'])
  expect(ids(items)).toEqual(['checkout', 'rename', 'push', 'merge', 'rebase', 'compare', 'worktree', 'delete', 'copy'])
  const push = items.find(i => i.id === 'push')!
  expect(pushRuns(push, ['origin', 'github'])).toEqual([
    ['push', '-u', 'origin', 'feat'],
    ['push', '-u', 'github', 'feat'],
  ])
  expect(pushRuns(push, [])).toEqual([])
})

test('GG-12 the push starts with the remotes the branch tracks, else origin, else the first', async () => {
  expect(defaultPushRemotes({ kind: 'branch', label: 'f', remotes: ['github'] }, ['origin', 'github'])).toEqual(['github'])
  expect(defaultPushRemotes({ kind: 'branch', label: 'f', remotes: [] }, ['github', 'origin'])).toEqual(['origin'])
  expect(defaultPushRemotes({ kind: 'tag', label: 'v', remotes: [] }, ['up', 'down'])).toEqual(['up'])
  expect(defaultPushRemotes({ kind: 'tag', label: 'v', remotes: [] }, [])).toEqual([])
})

test('GG-14 a double click checks out a local branch, tracks a remote one, and leaves the rest', async () => {
  expect(checkoutArgs({ kind: 'branch', label: 'feat', remotes: ['origin'] })).toEqual(['checkout', 'feat'])
  expect(checkoutArgs({ kind: 'remote', label: 'origin/fix', remotes: [] })).toEqual(['switch', '--track', 'origin/fix'])
  expect(checkoutArgs({ kind: 'head', label: 'main', remotes: [] })).toBeNull()
  expect(checkoutArgs({ kind: 'tag', label: 'v1', remotes: [] })).toBeNull()
  expect(checkoutArgs({ kind: 'detached', label: 'HEAD', remotes: [] })).toBeNull()
})

test('GF-07 a git flow work branch menu leads with its flow actions; other refs do not get them', async () => {
  const config: FlowConfig = { types: [{ kind: 'feature', prefix: 'feature/', parent: 'develop', startpoint: 'develop', isTagged: false, strategy: 'rebase' }], bases: [], remote: 'origin', tagPrefix: '' }
  expect(ids(menuFor({ kind: 'branch', label: 'feature/login', remotes: [] }, [], config))).toEqual(['flow-finish', 'flow-update', 'checkout', 'rename', 'merge', 'rebase', 'compare', 'worktree', 'delete', 'copy'])
  expect(ids(menuFor({ kind: 'head', label: 'feature/login', remotes: [] }, [], config)).slice(0, 2)).toEqual(['flow-finish', 'flow-update'])
  expect(ids(menuFor({ kind: 'remote', label: 'origin/feature/login', remotes: [] }, ['origin'], config))).not.toContain('flow-finish')
  expect(ids(menuFor({ kind: 'branch', label: 'feature/login', remotes: [] }, []))).not.toContain('flow-finish')
})

test('GG-12 a branch is deleted with -d, or -D when force is ticked', async () => {
  expect(deleteBranchArgs('feat', false)).toEqual(['branch', '-d', 'feat'])
  expect(deleteBranchArgs('feat', true)).toEqual(['branch', '-D', 'feat'])
})

test('GG-12 the menu is a list in groups: git flow, branch actions, rename and copy, then delete', async () => {
  const groups = (items: { id: string }[]) => menuGroups(items as never).map(ids)
  expect(groups(menuFor({ kind: 'branch', label: 'feat', remotes: ['origin'] }, ['origin']))).toEqual([['checkout', 'push', 'merge', 'rebase', 'compare', 'worktree'], ['rename', 'copy'], ['delete']])
  expect(groups(menuFor({ kind: 'head', label: 'main', remotes: [] }, ['up']))).toEqual([['push'], ['rename', 'copy']])
  expect(groups(menuFor({ kind: 'remote', label: 'origin/feat', remotes: [] }, ['origin']))).toEqual([['checkout', 'fetch', 'merge', 'compare'], ['copy'], ['delete']])
  expect(groups([{ id: 'flow-finish' }, { id: 'flow-update' }, { id: 'checkout' }, { id: 'copy' }])).toEqual([['flow-finish', 'flow-update'], ['checkout'], ['copy']])
})

test('ST-01 a stash takes untracked files too, and the message only when there is one', async () => {
  expect(stashArgs(' wip ')).toEqual(['stash', 'push', '--include-untracked', '-m', 'wip'])
  expect(stashArgs('  ')).toEqual(['stash', 'push', '--include-untracked'])
})

test('RS-01 a mixed reset unstages the changes, a hard one discards them; neither cleans untracked files', async () => {
  expect(resetArgs('mixed')).toEqual(['reset'])
  expect(resetArgs('hard')).toEqual(['reset', '--hard'])
})

test('SH-02 a stash is applied, popped or dropped by its name', async () => {
  expect(stashRunArgs('apply', 'stash@{1}')).toEqual(['stash', 'apply', 'stash@{1}'])
  expect(stashRunArgs('pop', 'stash@{0}')).toEqual(['stash', 'pop', 'stash@{0}'])
  expect(stashRunArgs('drop', 'stash@{2}')).toEqual(['stash', 'drop', 'stash@{2}'])
})

test('WT-02 a local branch offers a new worktree; one already open in a worktree shows it; the current branch neither', async () => {
  const worktreeOf = (items: MenuItem[]) => items.find(i => i.id === 'worktree')
  expect(worktreeOf(menuFor({ kind: 'branch', label: 'feat', remotes: [] }, []))).toEqual({ id: 'worktree', label: 'New worktree…', worktree: 'new' })
  expect(worktreeOf(menuFor({ kind: 'branch', label: 'feat', remotes: [], worktree: true }, []))).toEqual({ id: 'worktree', label: 'Show worktree', worktree: 'show' })
  expect(worktreeOf(menuFor({ kind: 'head', label: 'main', remotes: [] }, []))).toBeUndefined()
  expect(worktreeOf(menuFor({ kind: 'remote', label: 'origin/feat', remotes: [] }, ['origin']))).toBeUndefined()
})

const LOCALS = { locals: ['feat', 'other'], tracks: { feat: { ahead: 0, behind: 2 }, other: { ahead: 1, behind: 3 } } }

test('GG-26 a local branch behind its upstream can be checked out and pulled', async () => {
  const items = menuFor({ kind: 'branch', label: 'feat', remotes: ['origin'], behind: 2 }, ['origin'])
  expect(ids(items).slice(0, 2)).toEqual(['checkout', 'checkout-pull'])
  const pull = items.find(i => i.id === 'checkout-pull')
  expect(pull?.label).toBe('Checkout & pull')
  expect(pull?.runs).toEqual([['checkout', 'feat'], ['pull', '--ff-only']])
  expect(pull?.isNetwork).toBe(true)
})

test('GG-26 no checkout & pull for a branch in step or diverged from its upstream', async () => {
  expect(ids(menuFor({ kind: 'branch', label: 'feat', remotes: ['origin'] }, ['origin']))).not.toContain('checkout-pull')
  expect(ids(menuFor({ kind: 'branch', label: 'feat', remotes: ['origin'], ahead: 1, behind: 3 }, ['origin']))).not.toContain('checkout-pull')
})

test('GG-26 a remote branch whose local one exists checks that one out, and pulls when it is behind', async () => {
  const items = menuFor({ kind: 'remote', label: 'origin/feat', remotes: [] }, ['origin'], null, LOCALS)
  expect(ids(items)).toEqual(['checkout', 'checkout-pull', 'fetch', 'merge', 'compare', 'delete', 'copy'])
  const by = Object.fromEntries(items.map(i => [i.id, i]))
  expect(by.checkout?.label).toBe('Checkout existing branch')
  expect(by.checkout?.runs).toEqual([['checkout', 'feat']])
  expect(by['checkout-pull']?.runs).toEqual([['checkout', 'feat'], ['pull', '--ff-only', 'origin', 'feat']])
  expect(by['checkout-pull']?.isNetwork).toBe(true)
})

test('GG-26 a remote branch whose local one is in step or diverged offers only its checkout', async () => {
  const inStep = menuFor({ kind: 'remote', label: 'origin/x', remotes: [] }, ['origin'], null, { locals: ['x'], tracks: {} })
  expect(ids(inStep)).not.toContain('checkout-pull')
  expect(inStep[0]?.runs).toEqual([['checkout', 'x']])
  expect(ids(menuFor({ kind: 'remote', label: 'origin/other', remotes: [] }, ['origin'], null, LOCALS))).not.toContain('checkout-pull')
})

test('GG-26 a remote branch with no local one still tracks it as a new branch', async () => {
  const items = menuFor({ kind: 'remote', label: 'origin/new', remotes: [] }, ['origin'], null, LOCALS)
  expect(items[0]?.label).toBe('Checkout (new local branch)')
  expect(items[0]?.runs).toEqual([['switch', '--track', 'origin/new']])
  expect(ids(items)).not.toContain('checkout-pull')
})

test('GG-26 a double click on a remote branch whose local one exists checks that one out', async () => {
  expect(checkoutArgs({ kind: 'remote', label: 'origin/feat', remotes: [] }, ['origin'], ['feat'])).toEqual(['checkout', 'feat'])
  expect(checkoutArgs({ kind: 'remote', label: 'origin/new', remotes: [] }, ['origin'], ['feat'])).toEqual(['switch', '--track', 'origin/new'])
})

test('GG-27 a branch only behind its remote is a checkout choice: its local branch, how far behind, and the checkout & pull', () => {
  const graph = { locals: ['main', 'feat'], tracks: { feat: { ahead: 0, behind: 2 } } }
  const remote = checkoutChoice({ kind: 'remote', label: 'origin/feat', remotes: [] }, ['origin'], graph)
  expect(remote).toMatchObject({ local: 'feat', behind: 2, upstream: 'origin/feat' })
  expect(remote?.pull.runs).toEqual([['checkout', 'feat'], ['pull', '--ff-only', 'origin', 'feat']])
  const local = checkoutChoice({ kind: 'branch', label: 'feat', remotes: ['origin'], behind: 1 }, ['origin'])
  expect(local).toMatchObject({ local: 'feat', behind: 1, upstream: 'its upstream' })
  expect(local?.pull.runs).toEqual([['checkout', 'feat'], ['pull', '--ff-only']])
})

test('GG-27 no checkout choice in step, diverged, without a local branch, or for the checked-out branch and tags', () => {
  const remote: Badge = { kind: 'remote', label: 'origin/feat', remotes: [] }
  expect(checkoutChoice(remote, ['origin'], { locals: ['feat'], tracks: {} })).toBeNull()
  expect(checkoutChoice(remote, ['origin'], { locals: ['feat'], tracks: { feat: { ahead: 1, behind: 2 } } })).toBeNull()
  expect(checkoutChoice(remote, ['origin'], { locals: [], tracks: { feat: { ahead: 0, behind: 2 } } })).toBeNull()
  expect(checkoutChoice({ kind: 'branch', label: 'feat', remotes: ['origin'], ahead: 1, behind: 1 }, ['origin'])).toBeNull()
  expect(checkoutChoice({ kind: 'head', label: 'main', remotes: ['origin'], behind: 1 }, ['origin'])).toBeNull()
  expect(checkoutChoice({ kind: 'tag', label: 'v1', remotes: [] }, ['origin'])).toBeNull()
})
