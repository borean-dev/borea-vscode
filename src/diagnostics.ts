import * as vscode from 'vscode'
import { analyze, type Settings } from './analyzer.ts'

const severity = {
  critical: vscode.DiagnosticSeverity.Error,
  high: vscode.DiagnosticSeverity.Error,
  medium: vscode.DiagnosticSeverity.Warning,
  low: vscode.DiagnosticSeverity.Information,
}

export function diagnostics(path: string, text: string, settings?: Settings): vscode.Diagnostic[] {
  const findings = analyze(path, text, settings)
  if (!findings.length) return []
  const lines = text.split(/\r?\n/)
  return findings.map(f => {
    const line = f.line - 1
    const row = lines[line]
    const start = f.column ?? Math.max(0, row.search(/\S/))
    const range = new vscode.Range(line, start, line, row.length)
    const diagnostic = new vscode.Diagnostic(range, `${f.message} ${f.fix}`, severity[f.severity])
    diagnostic.source = 'Borea'
    diagnostic.code = { value: `${f.tool}/${f.ruleId}`, target: vscode.Uri.parse(`https://${f.tool.toLowerCase()}.borean.dev`) }
    return diagnostic
  })
}

export class QuickFixes implements vscode.CodeActionProvider {
  provideCodeActions(document: vscode.TextDocument, _range: vscode.Range, context: vscode.CodeActionContext) {
    const actions: vscode.CodeAction[] = []
    for (const issue of context.diagnostics) {
      if (issue.source !== 'Borea' || typeof issue.code !== 'object') continue
      const { line, character } = issue.range.start
      if (line >= document.lineCount) continue
      const text = document.lineAt(line).text.slice(character)
      function replace(title: string, start: number, end: number, value: string) {
        const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix)
        action.diagnostics = [issue]
        action.edit = new vscode.WorkspaceEdit()
        action.edit.replace(document.uri, new vscode.Range(line, start, line, end), value)
        actions.push(action)
      }
      switch (issue.code.value) {
        case 'NginxSec/NG007': {
          const match = /^server_tokens\s+(?:on|build)\s*;/.exec(text)
          if (match) replace('Set server_tokens off;', character, character + match[0].length, 'server_tokens off;')
          break
        }
        case 'DDLWatch/DW001': {
          const match = /^CREATE\s+(?:UNIQUE\s+)?INDEX\b(?!\s+CONCURRENTLY\b)/i.exec(text)
          if (match) {
            const at = character + match[0].length
            replace('Build index CONCURRENTLY (outside a transaction)', at, at, ' CONCURRENTLY')
          }
          break
        }
        case 'CronLint/CL002':
          if (/^[\d*,/-]+\s+0?2(?:,|\s)/.test(text)) {
            const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n'
            replace('Set CRON_TZ=UTC for this and following jobs', 0, 0, `CRON_TZ=UTC${eol}`)
          }
      }
    }
    return actions
  }
}
