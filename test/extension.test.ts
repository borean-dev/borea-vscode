import { expect, mock, spyOn, test } from 'bun:test'
import { analyze, workspacePattern } from '../src/analyzer.ts'
import { tools, type Tool } from '../src/rules.ts'

class Range {
  start: { line: number; character: number }
  end: { line: number; character: number }
  constructor(line: number, character: number, endLine: number, endCharacter: number) {
    this.start = { line, character }
    this.end = { line: endLine, character: endCharacter }
  }
}
const uri = (path: string) => ({ path, scheme: 'file', toString: () => path })
function document(path: string, text: string) {
  return {
    uri: uri(path), text, eol: text.includes('\r\n') ? 2 : 1,
    getText() { return this.text },
    get lineCount() { return this.text.split('\n').length },
    lineAt(i: number) { return { text: this.text.split(/\r?\n/)[i] } },
  }
}
const events: Record<string, Function> = {}
const register = (name: string, fn: Function) => { events[name] = fn }
const listen = (name: string) => (fn: Function) => register(name, fn)
const problems = new Map()
const status = { text: '', visible: false, show() { this.visible = true }, hide() { this.visible = false } }
const current = document('/init.sql', 'CREATE INDEX idx ON orders(id);')
const disk = new Map([['/init.sql', current.text], ['/jobs.cron', '0 2 * * * report']])
const config = new Map()
mock.module('vscode', () => ({
  Range, Uri: { parse: uri }, DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
  Diagnostic: class { constructor(public range: Range, public message: string, public severity: number) {} },
  CodeActionKind: { QuickFix: 'quickfix' }, EndOfLine: { CRLF: 2 },
  CodeAction: class { constructor(public title: string, public kind: string) {} },
  WorkspaceEdit: class {
    edits: { range: Range; text: string }[] = []
    replace(_: unknown, range: Range, text: string) { this.edits.push({ range, text }) }
  },
  StatusBarAlignment: { Left: 1 },
  window: { createStatusBarItem: () => status, activeTextEditor: { document: current } },
  commands: { registerCommand: register },
  languages: { createDiagnosticCollection: () => problems, registerCodeActionsProvider: listen('provider') },
  workspace: {
    textDocuments: [current], getConfiguration: () => ({ get: (key: string, fallback: unknown) => config.get(key) ?? fallback }),
    findFiles: async (pattern: string) => [...disk.keys()].filter(path => new Bun.Glob(pattern).match(path)).map(uri),
    fs: { readFile: async ({ path }: { path: string }) => new TextEncoder().encode(disk.get(path)) },
    onDidOpenTextDocument: listen('open'), onDidSaveTextDocument: listen('save'), onDidChangeTextDocument: listen('change'),
    onDidCloseTextDocument: listen('close'), onDidDeleteFiles: listen('delete'), onDidChangeConfiguration: listen('config'),
  },
}))
// Install the editor mock before loading a module that imports the host API.
const { diagnostics, QuickFixes } = await import('../src/diagnostics.ts')

const examples: Record<Tool, [string, string, string, number]> = {
  GHALint: ['.github/workflows/ci.yml', '- uses: actions/checkout@v4', 'GA003', 0],
  SGBrake: ['main.tf', 'ingress { from_port = 22 cidr_blocks = ["0.0.0.0/0"] }', 'SG001', 0],
  S3Guard: ['cloud.tf', 'resource "aws_s3_bucket" "logs" { acl = "public-read" }', 'S3005', 0],
  IAMLeast: ['policy.tf', 'statement { actions = ["*"] resources = ["*"] }', 'IL001', 0],
  PlanBrake: ['db.tfplan.prod.json', '{"resource_changes":[{"type":"aws_db_instance","change":{"actions":["delete","create"],"before":"CANARY"}}]}', 'stateful-delete-before-create', 0],
  KubeGate: ['pod.yaml', 'kind: Pod\nspec: {hostPID: true}', 'KG006', 0],
  RBACLint: ['access.yml', 'kind: Role\nrules: [{verbs: ["*"]}]', 'RB002', 0],
  DDLWatch: ['migration.sql', 'CREATE INDEX idx ON t(id);', 'DW001', 0],
  MCPGuard: ['mcp.json', '{"command":"npx", "args":["CANARY"]}', 'MG006', 0],
  NginxSec: ['nginx-api.conf', 'server_tokens on;', 'NG007', 2],
  CronLint: ['crontab', '0 2 * * * report', 'CL002', 1],
  CertLint: ['key.pem', '-----BEGIN PRIVATE KEY-----\nCANARY', 'CL001', 0],
  EnvGuard: ['.env.example', 'TOKEN=ghp_CANARY123456789', 'EG006', 0],
}
for (const tool of tools) {
  test(`${tool}: workspace match, source line, severity and rule link`, () => {
    const [name, body, rule, severity] = examples[tool]
    const path = `/project/${name}`
    expect(new Bun.Glob(workspacePattern).match(path)).toBe(true)
    const text = `\n${body}`
    const results = diagnostics(path, text)
    expect(results).toHaveLength(1)
    const [issue] = results
    expect(issue.range.start.line).toBe(['KubeGate', 'RBACLint'].includes(tool) ? 2 : 1)
    expect(issue.severity).toBe(severity)
    expect(issue.source).toBe('Borea')
    expect(issue.code.value).toBe(`${tool}/${rule}`)
    expect(issue.code.target.toString()).toBe(`https://${tool.toLowerCase()}.borean.dev`)
    expect(JSON.stringify([results, analyze(path, text)])).not.toContain('CANARY')
  })
}

test('alternate names, incomplete input and unrelated files', () => {
  for (const [path, tool] of [
    ['C:\\repo\\.github\\workflows\\release.yaml', 'GHALint'], ['user.claude_desktop_config.local.json', 'MCPGuard'],
    ['.env.template', 'EnvGuard'], ['bundle.crt', 'CertLint'], ['daily-Cron-job', 'CronLint'],
  ] as const) expect(analyze(path, examples[tool][1])[0].tool).toBe(tool)
  expect(analyze('other.yaml', examples.GHALint[1])).toEqual([])
  expect(analyze('.env', examples.EnvGuard[1])).toEqual([])
  for (const path of ['tfplan.json', 'mcp.json']) expect(diagnostics(path, '{"key":CANARY}')).toEqual([])
  const cert = diagnostics('bad.crt', '-----BEGIN CERTIFICATE-----\nCANARY\n-----END CERTIFICATE-----')
  expect(cert[0].message).toContain('Cannot parse')
  expect(JSON.stringify(cert)).not.toContain('CANARY')
})

test('settings filter shared files and respect the severity boundary', () => {
  const text = `${examples.KubeGate[1]}\n---\n${examples.RBACLint[1]}`
  expect(analyze('k.yaml', text, { disabledEngines: ['KubeGate'] }).map(f => f.tool)).toEqual(['RBACLint'])
  expect(analyze('k.yaml', text, { enabled: false })).toEqual([])
  expect(analyze('k.yaml', text, { minSeverity: 'critical' })).toEqual([])
  expect(analyze('k.yaml', text, { minSeverity: 'high' })).toHaveLength(2)
})

for (const [file, before, after] of [
  ['nginx.conf', 'http { server_tokens on; } # note', 'http { server_tokens off; } # note'],
  ['up.sql', 'CREATE INDEX idx ON t(id);', 'CREATE INDEX CONCURRENTLY idx ON t(id);'],
  ['up.sql', 'SELECT 1; create unique index idx ON t(id);', 'SELECT 1; create unique index CONCURRENTLY idx ON t(id);'],
  ['jobs.cron', '0 2 * * * job\r\n', 'CRON_TZ=UTC\r\n0 2 * * * job\r\n'],
]) {
  test(`apply quick fix: ${after.trim()}`, () => {
    const doc = document(file, before)
    const issues = diagnostics(file, before)
    const [action] = new QuickFixes().provideCodeActions(doc, issues[0].range, { diagnostics: issues })
    expect(action.kind).toBe('quickfix')
    const [{ range, text }] = action.edit.edits
    const fixed = before.slice(0, range.start.character) + text + before.slice(range.end.character)
    expect(fixed).toBe(after)
    expect(diagnostics(file, fixed)).toEqual([])
  })
}

test('Node bundle activates, debounces edits, scans closed files and honors unsaved buffers', async () => {
  const result = Bun.spawnSync([process.execPath, 'run', 'build'])
  expect(result.exitCode).toBe(0)
  const { activate } = require('../dist/extension.js')
  const subscriptions = []
  await activate({ subscriptions })
  expect(problems.get(current.uri)[0].code.value).toBe('DDLWatch/DW001')
  current.text = 'SELECT 1;'
  const pending = new Map<number, Function>()
  let id = 0
  const schedule = spyOn(globalThis, 'setTimeout').mockImplementation((callback, delay) => {
    expect(delay).toBe(150)
    pending.set(++id, callback)
    return id
  })
  const cancel = spyOn(globalThis, 'clearTimeout').mockImplementation(handle => pending.delete(handle))
  try {
    events.change({ document: current, contentChanges: [{}] })
    events.change({ document: current, contentChanges: [{}] })
    expect(pending.size).toBe(1)
    expect(problems.size).toBe(1)
    for (const fire of pending.values()) fire()
  } finally {
    schedule.mockRestore()
    cancel.mockRestore()
  }
  expect(status.text).toBe('Borea: 0 issues')
  const other = document('/nginx.conf', 'server_tokens on;')
  events.open(other)
  expect(problems.get(other.uri)[0].severity).toBe(2)
  other.text = 'server_tokens off;'
  events.save(other)
  expect(problems.size).toBe(0)
  events.close(other)
  await events['borea.scanWorkspace']()
  expect(status.text).toBe('Borea: 1 findings')
  expect([...problems.values()][0][0].code.value).toBe('CronLint/CL002')
  current.text = disk.get('/init.sql')!
  events['borea.scanCurrentFile']()
  expect(status.text).toBe('Borea: 2 findings')
  config.set('enabled', false)
  await events.config({ affectsConfiguration: () => true })
  expect(problems.size).toBe(0)
  expect(status.visible).toBe(false)
  subscriptions.at(-1).dispose()
})
