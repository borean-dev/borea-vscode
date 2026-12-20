import * as vscode from 'vscode'
import { autofix, shouldScan, workspacePattern, type Settings } from './analyzer.ts'
import { complianceLabels, diagnostics, hover, QuickFixes, replacement } from './diagnostics.ts'
import { canonicalEngines, loadPolicy, policyPattern, type ProjectPolicy } from './project-config.ts'
import { listRules } from './vendor/borea-core.js'

export function activate(context: vscode.ExtensionContext) {
  const { workspace, window, languages, commands } = vscode
  const problems = languages.createDiagnosticCollection('Borea')
  const status = window.createStatusBarItem(vscode.StatusBarAlignment.Left)
  status.command = 'borea.scanWorkspace'
  status.tooltip = 'Borea: Scan Workspace'
  const timers = new Map<vscode.TextDocument, NodeJS.Timeout>()
  const open = new Set<string>()
  const decoder = new TextDecoder()
  const watcher = workspace.createFileSystemWatcher(policyPattern)
  let policies = new Map<string, ProjectPolicy>()
  let generation = 0
  let workspaceMode = false
  let scanning = false
  let total = 0

  function scanContext(uri: vscode.Uri) {
    const folder = workspace.getWorkspaceFolder(uri)
    const path = folder ? workspace.asRelativePath(uri, false).replaceAll('\\', '/') : uri.path
    const config = workspace.getConfiguration('borea', uri)
    const policy = folder && config.get('useProjectConfig', true) ? policies.get(folder.uri.toString()) : undefined
    const settings: Settings = {
      ...policy,
      enabled: config.get('enabled', true) && !/^\.borea(?:-baseline)?\.(?:json|toml)$/.test(path),
      minSeverity: config.get('minSeverity', 'low'),
      exclude: [...policy?.exclude ?? [], ...canonicalEngines(config.get('disabledEngines', []))],
      direct: false,
    }
    return { path, settings }
  }

  function summary() {
    status.text = total ? `Borea: ${total} findings` : 'Borea: 0 issues'
  }

  function publish(uri: vscode.Uri, items: vscode.Diagnostic[]) {
    total += items.length - (problems.get(uri)?.length ?? 0)
    if (items.length) problems.set(uri, items)
    else problems.delete(uri)
    if (!scanning) summary()
  }

  function cancel(document: vscode.TextDocument) {
    clearTimeout(timers.get(document))
    timers.delete(document)
  }

  function scanDocument(document: vscode.TextDocument) {
    cancel(document)
    const { uri } = document
    if (uri.scheme !== 'file') return
    open.add(uri.toString())
    const { path, settings } = scanContext(uri)
    publish(uri, shouldScan(path, settings) ? diagnostics(path, document.getText(), settings) : [])
  }

  async function scanDisk(uri: vscode.Uri, run: number) {
    const key = uri.toString()
    if (open.has(key)) return
    const { path, settings } = scanContext(uri)
    if (!shouldScan(path, settings)) return
    let bytes: Uint8Array
    try {
      bytes = await workspace.fs.readFile(uri)
    } catch {
      // A file can disappear between the workspace search and the read.
      return false
    }
    if (run === generation && !open.has(key)) publish(uri, diagnostics(path, decoder.decode(bytes), settings))
  }

  async function refresh() {
    const run = ++generation
    const folders = workspace.workspaceFolders ?? []
    const loaded = await Promise.all(folders.filter(folder => workspace.getConfiguration('borea', folder.uri).get('useProjectConfig', true))
      .map(async ({ uri }) => [uri.toString(), await loadPolicy(uri)] as const))
    if (run !== generation) return
    policies = new Map(loaded)
    for (const document of timers.keys()) cancel(document)
    problems.clear()
    open.clear()
    total = 0
    scanning = false
    if (!workspace.getConfiguration('borea').get('enabled', true) &&
        !folders.some(folder => workspace.getConfiguration('borea', folder.uri).get('enabled', true))) return status.hide()
    summary()
    status.show()
    for (const document of workspace.textDocuments) scanDocument(document)
    if (!workspaceMode) return
    scanning = true
    status.text = 'Borea: Scanning workspace'
    try {
      const files = await workspace.findFiles(workspacePattern, '**/{node_modules,.git,dist,build,.next}/**')
      let skipped = 0
      for (const uri of files) {
        if (run !== generation) return
        if (uri.scheme === 'file' && await scanDisk(uri, run) === false) skipped++
      }
      if (run === generation && skipped) void window.showWarningMessage(`Borea could not read ${skipped} workspace files.`)
    } finally {
      if (run === generation) {
        scanning = false
        summary()
      }
    }
  }

  const selector = { scheme: 'file' }
  context.subscriptions.push(problems, status, watcher,
    watcher.onDidCreate(refresh), watcher.onDidChange(refresh), watcher.onDidDelete(refresh),
    workspace.onDidChangeWorkspaceFolders(refresh),
    languages.registerHoverProvider(selector, {
      provideHover(document, position) { return hover(problems.get(document.uri) ?? [], position.line) },
    }),
    languages.registerCodeActionsProvider(selector, new QuickFixes(scanContext), {
      providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    }),
    commands.registerCommand('borea.scanWorkspace', () => {
      workspaceMode = true
      return refresh()
    }),
    commands.registerCommand('borea.scanCurrentFile', () => {
      if (window.activeTextEditor) scanDocument(window.activeTextEditor.document)
    }),
    commands.registerCommand('borea.fixCurrentFile', async () => {
      const document = window.activeTextEditor?.document
      if (!document || document.uri.scheme !== 'file') return
      const { path, settings } = scanContext(document.uri)
      const before = document.getText()
      const fixed = autofix(path, before, settings)
      if (fixed === undefined) return window.showInformationMessage('Borea found no applicable fixes.')
      if (await workspace.applyEdit(replacement(document, before, fixed))) scanDocument(document)
      else void window.showWarningMessage('Borea could not apply the fix.')
    }),
    commands.registerCommand('borea.showRuleCatalog', async () => {
      const choice = await window.showQuickPick(listRules().map(rule => ({
        label: `${rule.engine}/${rule.id}: ${rule.title}`,
        description: [rule.severity, rule.cwe, ...complianceLabels(rule.compliance)].filter(Boolean).join(' · '),
        detail: `${rule.summary} · Fix: ${rule.fix}`,
        url: rule.url,
      })), { placeHolder: 'Select a rule to open its documentation', matchOnDescription: true, matchOnDetail: true })
      if (choice) await vscode.env.openExternal(vscode.Uri.parse(choice.url))
    }),
    workspace.onDidOpenTextDocument(scanDocument),
    workspace.onDidSaveTextDocument(scanDocument),
    workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (!contentChanges.length || document.uri.scheme !== 'file') return
      cancel(document)
      timers.set(document, setTimeout(() => scanDocument(document), 150))
    }),
    workspace.onDidCloseTextDocument(document => {
      cancel(document)
      const { uri } = document
      if (!open.delete(uri.toString())) return
      publish(uri, [])
      if (workspaceMode) void scanDisk(uri, generation)
    }),
    workspace.onDidDeleteFiles(({ files }) => {
      for (const uri of files) publish(uri, [])
    }),
    workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('borea')) return refresh()
    }),
    { dispose() {
      generation++
      for (const document of timers.keys()) cancel(document)
    } },
  )
  return refresh()
}
