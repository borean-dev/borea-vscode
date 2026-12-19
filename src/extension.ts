import * as vscode from 'vscode'
import { detectorFor, workspacePattern, type Settings } from './analyzer.ts'
import { diagnostics, QuickFixes } from './diagnostics.ts'

export function activate(context: vscode.ExtensionContext) {
  const { workspace, window, languages, commands } = vscode
  const problems = languages.createDiagnosticCollection('Borea')
  const status = window.createStatusBarItem(vscode.StatusBarAlignment.Left)
  status.command = 'borea.scanWorkspace'
  status.tooltip = 'Borea: Scan Workspace'
  const timers = new Map<vscode.TextDocument, NodeJS.Timeout>()
  const open = new Map<string, vscode.TextDocument>()
  const decoder = new TextDecoder()
  let generation = 0
  let workspaceMode = false
  let scanning = false
  let total = 0
  let settings: Settings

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
    if (!settings.enabled || uri.scheme !== 'file' || !detectorFor(uri.path)) return
    open.set(uri.toString(), document)
    publish(uri, diagnostics(uri.path, document.getText(), settings))
  }

  async function scanDisk(uri: vscode.Uri, run: number) {
    const key = uri.toString()
    if (open.has(key)) return
    let bytes: Uint8Array
    try {
      bytes = await workspace.fs.readFile(uri)
    } catch {
      // A file can disappear between the workspace search and the read.
      return false
    }
    if (run === generation && !open.has(key)) publish(uri, diagnostics(uri.path, decoder.decode(bytes), settings))
    return true
  }

  async function refresh() {
    const run = ++generation
    const config = workspace.getConfiguration('borea')
    settings = {
      enabled: config.get('enabled', true),
      minSeverity: config.get('minSeverity', 'low'),
      disabledEngines: config.get('disabledEngines', []),
    }
    for (const document of timers.keys()) cancel(document)
    problems.clear()
    open.clear()
    total = 0
    if (!settings.enabled) return status.hide()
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

  context.subscriptions.push(problems, status,
    languages.registerCodeActionsProvider({ scheme: 'file', pattern: workspacePattern }, new QuickFixes(), {
      providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    }),
    commands.registerCommand('borea.scanWorkspace', () => {
      workspaceMode = true
      return refresh()
    }),
    commands.registerCommand('borea.scanCurrentFile', () => {
      if (window.activeTextEditor) scanDocument(window.activeTextEditor.document)
    }),
    workspace.onDidOpenTextDocument(scanDocument),
    workspace.onDidSaveTextDocument(scanDocument),
    workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (!contentChanges.length || !open.has(document.uri.toString())) return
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
