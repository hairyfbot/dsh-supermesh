import type { Context } from '@deepseek-ai/cordis'
import type { ShellEnvRegistry } from '@deepseek-ai/dsh-shell-env'
import { execFile } from 'node:child_process'
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { delimiter, join, resolve } from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'
import { getServerContext } from 'dsh-h3/utils'
import { DSH_PLUGIN_HOME } from '@/config/paths'
import { db } from '@/database'
import { server } from '@/server'
import { channel } from '@/service/channel'
import { session } from '@/service/session'
import { defineService } from '@/utils/service'

const directory = join(DSH_PLUGIN_HOME, 'cli')
const bin = join(directory, 'bin')
const gitconfig = join(directory, 'gitconfig')
const tokens = [
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
  'GITLAB_TOKEN',
  'GLAB_TOKEN',
  'OAUTH_TOKEN',
  'CI_JOB_TOKEN',
]
const identities = [
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
]
/** 角色会话标记：由 `ctx.shellEnv` 按调用会话注入，shim 只在这个变量存在时才切到 bot 身份。 */
const ROLE_MARKER = 'DSH_SUPERMESH_ROLE'
/** `gh-default` 只接受自动合并的两条命令，其它子命令一律拒绝。 */
const AUTO_MERGE_REJECT = 'gh-default only allows auto-merge: pr merge --auto --merge --match-head-commit SHA --repo OWNER/REPO, or pr merge --disable-auto. Publish with the bot gh.'
const execute = promisify(execFile)
let restore: (() => void) | undefined
let writing: Promise<unknown> = Promise.resolve()
let basePath = ''
/** Windows 上已确认挂好 worktree includeIf 的项目目录：refresh 每 5 秒跑一次，不能每轮都起 git。 */
const includedWorktrees = new Set<string>()

export const shell = defineService({
  async start(): Promise<() => Promise<void>> {
    if (restore)
      throw new Error('shell_already_started')
    basePath = (process.env.PATH ?? '').split(delimiter).filter(path => resolve(path).toLowerCase() !== resolve(bin).toLowerCase()).join(delimiter)
    await refresh()
    // bot 身份只发给插件的四个角色会话：shim 靠这个标记决定是否切到 bot 凭据与 gitconfig。
    // 宿主里其它会话拿不到标记，gh / git 的行为与没装插件时一致。
    // 走 `ctx.get` 而不是 `ctx.shellEnv`：后者要求插件把 shellEnv 写进 inject，
    // 而缺这个服务的 profile 会因此整块停用。没有注册表时退化为「没有角色标记」，
    // shim 全部原样 exec 真实 CLI。
    const registry = getServerContext<Context>(server).get('shellEnv') as ShellEnvRegistry | undefined
    const release = registry?.register({
      name: 'supermesh-role',
      variables: { DSH_SUPERMESH_ROLE: { description: 'Supermesh 角色会话标记，决定 gh / glab / git 是否使用插件的机器人身份。' } },
      resolve: (execution) => {
        const agent = execution.agent
        const role = agent ? session.roleOf(agent) : null
        return role ? { DSH_SUPERMESH_ROLE: role } : {}
      },
    })
    // 只把 shim 目录挂到 PATH：shim 在没有角色标记时原样 exec 真实 CLI，
    // 所以宿主里其它会话看到的 gh/git 行为与没有插件时完全一致。
    const previous = process.env.PATH
    process.env.PATH = [bin, basePath].join(delimiter)
    restore = () => {
      release?.()
      if (previous === undefined)
        delete process.env.PATH
      else
        process.env.PATH = previous
    }
    return async () => {
      const release = restore
      restore = undefined
      release?.()
      await writing
    }
  },
  commandEnvironment(): NodeJS.ProcessEnv {
    return { ...process.env }
  },
  refresh(): Promise<void> {
    if (!restore)
      return Promise.resolve()
    const next = writing.then(refresh)
    writing = next.catch(() => undefined)
    return next
  },
})

async function refresh(): Promise<void> {
  const [github, gitlab, views, projects] = await Promise.all([channel.connection('github'), channel.connection('gitlab'), channel.list(), db.project.listAll()])
  await Promise.all([bin, join(directory, 'gh'), join(directory, 'glab')].map(path => mkdir(path, { recursive: true, mode: 0o700 })))
  const gitlabSite = new URL(gitlab.host ?? 'https://gitlab.com')
  const gitlabHost = gitlabSite.host
  const bot = (kind: string) => views.find(view => view.id === kind)?.accounts.find(account => account.role === 'bot')?.name ?? ''
  await own(join(directory, 'gh', 'hosts.yml'), JSON.stringify(github.enabled && github.token ? { 'github.com': { oauth_token: github.token, user: bot('github'), git_protocol: 'https' } } : {}))
  // glab 的 git_protocol 只接受 ssh|https，纯 HTTP 站点靠下面的 gitconfig insteadOf 落到实际协议。
  await own(join(directory, 'glab', 'config.yml'), JSON.stringify({ git_protocol: 'https', hosts: gitlab.enabled && gitlab.token ? { [gitlabHost]: { token: gitlab.token, user: bot('gitlab'), api_protocol: gitlabSite.protocol.slice(0, -1), git_protocol: 'https' } } : {} }))
  const shellPath = shellPathOf(basePath)
  for (const cli of ['gh', 'glab'] as const) {
    const executable = await nativeCli(cli)
    const configKey = cli === 'gh' ? 'GH_CONFIG_DIR' : 'GLAB_CONFIG_DIR'
    const hostKey = cli === 'gh' ? 'GH_HOST' : 'GITLAB_HOST'
    const host = cli === 'gh' ? 'github.com' : gitlabHost
    // glab 的 keyring 不理会 GLAB_CONFIG_DIR，会读到系统里的个人 token；
    // 强制文件存储，保证包装器只认本目录下这份 bot 凭据。
    const keyringKeys = cli === 'glab' ? ['GLAB_USE_KEYRING'] : []
    const botEnv = [
      ...tokens.map(key => `unset ${key}`),
      `export PATH=${quote(shellPath)}`,
      `export ${configKey}=${quote(join(directory, cli).replaceAll('\\', '/'))}`,
      `export ${hostKey}=${quote(host)}`,
      ...keyringKeys.map(key => `export ${key}=false`),
    ]
    await own(join(bin, cli), ['#!/bin/sh', `if [ -z "$${ROLE_MARKER}" ]; then exec ${executable ? quote(executable.replaceAll('\\', '/')) : 'exit 127'} "$@"; fi`, ...botEnv, executable ? `exec ${quote(executable.replaceAll('\\', '/'))} "$@"` : `echo '${cli} is not installed' >&2; exit 127`, ''].join('\n'), 0o700)
    const cmd = (value: string) => value.replaceAll('%', '%%')
    const botCmd = [
      ...tokens.map(key => `set "${key}="`),
      `set "PATH=${cmd(basePath)}"`,
      `set "${configKey}=${cmd(join(directory, cli))}"`,
      `set "${hostKey}=${host}"`,
      ...keyringKeys.map(key => `set "${key}=false"`),
    ]
    await own(join(bin, `${cli}.cmd`), ['@echo off', 'setlocal', `if not defined ${ROLE_MARKER} goto plain`, ...botCmd, executable ? `"${cmd(executable)}" %*` : `echo ${cli} is not installed 1>&2 & exit /b 127`, 'exit /b %errorlevel%', ':plain', executable ? `"${cmd(executable)}" %*` : `echo ${cli} is not installed 1>&2 & exit /b 127`, 'exit /b %errorlevel%', ''].join('\r\n'), 0o700)
  }
  const nativeGh = await nativeCli('gh')
  const escaping = ['GH_CONFIG_DIR', 'GH_HOST', ...tokens]
  // 自动合并是唯一允许走宿主默认登录的入口：其它子命令（pr create、repo fork、auth 等）
  // 在这里就拒绝，Worker 不会因为一次误用就把人类账号带进发布链。
  const shGuard = [
    'gh_allowed=',
    'if [ "$1" = pr ] && [ "$2" = merge ]; then',
    '  gh_auto=; gh_merge=; gh_match=; gh_disable=',
    '  for gh_arg in "$@"; do',
    '    case "$gh_arg" in',
    '      --auto) gh_auto=1 ;;',
    '      --merge) gh_merge=1 ;;',
    '      --match-head-commit) gh_match=1 ;;',
    '      --disable-auto) gh_disable=1 ;;',
    '    esac',
    '  done',
    '  if [ -n "$gh_disable" ] || { [ -n "$gh_auto" ] && [ -n "$gh_merge" ] && [ -n "$gh_match" ]; }; then gh_allowed=1; fi',
    'fi',
    `if [ -z "$gh_allowed" ]; then echo ${quote(AUTO_MERGE_REJECT)} >&2; exit 1; fi`,
  ]
  const cmdGuard = [
    'if /I not "%~1"=="pr" goto reject',
    'if /I not "%~2"=="merge" goto reject',
    'set "GH_AUTO="',
    'set "GH_MERGE="',
    'set "GH_MATCH="',
    'set "GH_DISABLE="',
    ':guard',
    'if "%~1"=="" goto guard_done',
    'if /I "%~1"=="--auto" set "GH_AUTO=1"',
    'if /I "%~1"=="--merge" set "GH_MERGE=1"',
    'if /I "%~1"=="--match-head-commit" set "GH_MATCH=1"',
    'if /I "%~1"=="--disable-auto" set "GH_DISABLE=1"',
    'shift',
    'goto guard',
    ':guard_done',
    'if defined GH_DISABLE goto allow',
    'if defined GH_AUTO if defined GH_MERGE if defined GH_MATCH goto allow',
    ':reject',
    `echo ${AUTO_MERGE_REJECT} 1>&2`,
    'exit /b 1',
    ':allow',
  ]
  await own(join(bin, 'gh-default'), ['#!/bin/sh', `if [ -z "$${ROLE_MARKER}" ]; then exec ${nativeGh ? quote(nativeGh.replaceAll('\\', '/')) : 'exit 127'} "$@"; fi`, ...shGuard, ...escaping.map(key => `unset ${key}`), `export PATH=${quote(shellPath)}`, nativeGh ? `exec ${quote(nativeGh.replaceAll('\\', '/'))} "$@"` : 'echo gh is not installed >&2; exit 127', ''].join('\n'), 0o700)
  await own(join(bin, 'gh-default.cmd'), ['@echo off', 'setlocal', `if not defined ${ROLE_MARKER} goto plain`, ...cmdGuard, ...escaping.map(key => `set "${key}="`), `set "PATH=${basePath.replaceAll('%', '%%')}"`, nativeGh ? `"${nativeGh.replaceAll('%', '%%')}" %*` : 'echo gh is not installed 1>&2 & exit /b 127', 'exit /b %errorlevel%', ':plain', nativeGh ? `"${nativeGh.replaceAll('%', '%%')}" %*` : 'echo gh is not installed 1>&2 & exit /b 127', 'exit /b %errorlevel%', ''].join('\r\n'), 0o700)
  // git 不能生成 .cmd：cmd.exe 解析命令行时吃掉 `^`，`HEAD^`、`HEAD^{commit}` 这类 rev 语法
  // 全部变形，官方 worktree 服务按 PATHEXT 命中 shim 后建树直接 128。Windows 上连无扩展名的
  // sh 版也不能留：PowerShell 会先命中它却无法执行，角色会话的 git 反而全废。
  // 因此 Windows 改为把插件 gitconfig 挂到仓库的 worktree gitdir 上，见 includeWorktreeGitconfig。
  const gitQuote = (value: string) => JSON.stringify(value)
  const nativeGit = await nativeCli('git')
  if (process.platform === 'win32') {
    await Promise.all(['git', 'git.cmd'].map(name => rm(join(bin, name), { force: true })))
  }
  else {
    // 角色会话经这个 shim 拿到 bot 的 gitconfig，其它会话原样 exec 真实 git，读自己的全局配置。
    const gitEnv = [
      ...identities.map(key => `unset ${key}`),
      `export GIT_CONFIG_GLOBAL=${quote(gitconfig.replaceAll('\\', '/'))}`,
      'export GIT_CONFIG_NOSYSTEM=1',
      'export GIT_ASKPASS=',
      'export GIT_TERMINAL_PROMPT=0',
    ]
    await own(join(bin, 'git'), ['#!/bin/sh', `if [ -z "$${ROLE_MARKER}" ]; then exec ${nativeGit ? quote(nativeGit.replaceAll('\\', '/')) : 'exit 127'} "$@"; fi`, ...gitEnv, nativeGit ? `exec ${quote(nativeGit.replaceAll('\\', '/'))} "$@"` : 'echo git is not installed >&2; exit 127', ''].join('\n'), 0o700)
  }
  const cliPath = (cli: string) => quote(join(bin, cli).replaceAll('\\', '/'))
  const lines = [
    '[user]',
    '\tuseConfigOnly = true',
    '[credential]',
    '\thelper =',
    '[credential "https://github.com"]',
    `\thelper = ${gitQuote(`!${cliPath('gh')} auth git-credential`)}`,
    `[credential "${gitlabSite.origin}"]`,
    `\thelper = ${gitQuote(`!f() { if test "$1" = get; then token=$( ${cliPath('glab')} config get token --host ${quote(gitlabHost)} ) || exit; test -n "$token" || exit; printf 'username=oauth2\\npassword=%s\\n' "$token"; fi; }; f`)}`,
    '[url "https://github.com/"]',
    '\tinsteadOf = git@github.com:',
    '\tinsteadOf = ssh://git@github.com/',
    `[url "${gitlabSite.origin}/"]`,
    `\tinsteadOf = git@${gitlabHost}:`,
    `\tinsteadOf = ssh://git@${gitlabHost}/`,
    '[filter "lfs"]',
    '\tclean = git-lfs clean -- %f',
    '\tsmudge = git-lfs smudge -- %f',
    '\tprocess = git-lfs filter-process',
    '\trequired = true',
  ]
  for (const project of projects) {
    if (!project.remoteUrl)
      continue
    const metadata = views.find(view => view.id === (/github\.com[:/]/i.test(project.remoteUrl!) ? 'github' : 'gitlab'))
    if (!metadata?.commitName || !metadata.commitEmail)
      continue
    const identity = join(directory, `${project.id}.gitconfig`)
    await own(identity, `[user]\n\tname = ${gitQuote(metadata.commitName)}\n\temail = ${gitQuote(metadata.commitEmail)}\n`)
    const repositoryGitdir = join(project.directory, '.git').replaceAll('\\', '/')
    for (const pattern of [repositoryGitdir, `${repositoryGitdir}/`])
      lines.push(`[includeIf ${gitQuote(`gitdir/i:${pattern}`)}]`, `\tpath = ${gitQuote(identity)}`)
    if (process.platform === 'win32' && !includedWorktrees.has(project.directory)) {
      const directory = project.directory
      includedWorktrees.add(directory)
      await includeWorktreeGitconfig(nativeGit, directory, gitconfig.replaceAll('\\', '/')).catch((error: unknown) => {
        includedWorktrees.delete(directory)
        getServerContext<Context>(server).logger.warn('supermesh: worktree git config for %s failed: %s', directory, error instanceof Error ? error.message : String(error))
      })
    }
  }
  await own(gitconfig, `${lines.join('\n')}\n`)
}

/**
 * Windows 上不生成 git shim：只把插件 gitconfig 挂到这个仓库 worktree gitdir 的
 * includeIf 上，Worker 在自己的 worktree 里提交、推送仍拿到机器人身份与凭据；
 * 主 checkout 和其它会话不受影响。
 */
async function includeWorktreeGitconfig(nativeGit: string | undefined, directory: string, config: string): Promise<void> {
  if (!nativeGit)
    return
  const run = async (args: string[]): Promise<string> => (await execute(nativeGit, ['-C', directory, ...args], {
    timeout: 15000,
    windowsHide: true,
    maxBuffer: 256 * 1024,
    env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
  })).stdout.trim()
  const common = (await run(['rev-parse', '--path-format=absolute', '--git-common-dir'])).replaceAll('\\', '/').replace(/\/+$/, '')
  if (!common)
    return
  const key = `includeIf.gitdir/i:${common}/worktrees/.path`
  const values = await run(['config', '--local', '--get-all', key]).catch(() => '')
  if (values.split(/\r?\n/).includes(config))
    return
  await run(['config', '--local', '--add', key, config])
}

function shellPathOf(value: string): string {
  if (process.platform !== 'win32')
    return value
  return value.split(delimiter).map(path => path.replaceAll('\\', '/').replace(/^([a-z]):/i, (_, drive: string) => `/${drive.toLowerCase()}`)).join(':')
}

async function nativeCli(cli: string): Promise<string | undefined> {
  for (const folder of basePath.split(delimiter)) {
    if (!folder)
      continue
    const executable = join(folder, process.platform === 'win32' ? `${cli}.exe` : cli)
    try {
      await access(executable)
      return executable
    }
    catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT')
        throw error
    }
  }
}

async function own(path: string, content: string, mode = 0o600): Promise<void> {
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, content, { mode })
  await rename(temporary, path)
}

function quote(value: string): string {
  return `'${value.replaceAll('\'', '\'\\\'\'')}'`
}
