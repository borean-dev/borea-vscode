import * as vscode from 'vscode'
import { analyze, autofix, documentation, type Settings } from './analyzer.ts'
import { complianceFrameworks, type ComplianceControls, type ComplianceFramework, type Finding } from './vendor/borea-core.js'

const frameworks: Record<ComplianceFramework, readonly [keyof ComplianceControls, string]> = {
  soc2: ['soc2', 'SOC 2'],
  iso27001: ['iso27001', 'ISO 27001'],
  hipaa: ['hipaa', 'HIPAA'],
  pci: ['pci', 'PCI DSS 4.0'],
  'owasp-llm': ['owaspLlm', 'OWASP LLM 2025'],
  'mitre-atlas': ['mitreAtlas', 'MITRE ATLAS'],
  avid: ['avid', 'AVID'],
}

export function complianceLabels(controls?: ComplianceControls): string[] {
  const labels: string[] = []
  if (controls) for (const framework of complianceFrameworks) {
    const [key, label] = frameworks[framework]
    const ids = controls[key]
    if (ids?.length) labels.push(`${label}: ${ids.join(', ')}`)
  }
  return labels
}

const severity = {
  critical: vscode.DiagnosticSeverity.Error,
  high: vscode.DiagnosticSeverity.Error,
  medium: vscode.DiagnosticSeverity.Warning,
  low: vscode.DiagnosticSeverity.Information,
  info: vscode.DiagnosticSeverity.Hint,
}
const details = new WeakMap<vscode.Diagnostic, Finding>()

export function diagnostics(path: string, text: string, settings?: Settings): vscode.Diagnostic[] {
  const findings = analyze(path, text, settings)
  if (!findings.length) return []
  const lines = text.split(/\r?\n/)
  return findings.map(f => {
    const line = Math.min(Math.max(0, f.line - 1), lines.length - 1)
    const row = lines[line]
    const start = Math.min(row.length, f.column === undefined ? Math.max(0, row.search(/\S/)) : f.column - 1)
    const diagnostic = new vscode.Diagnostic(new vscode.Range(line, start, line, row.length), `${f.message} ${f.fix}`, severity[f.severity])
    diagnostic.source = 'Borea'
    diagnostic.code = { value: `${f.engine}/${f.ruleId}`, target: vscode.Uri.parse(f.url) }
    details.set(diagnostic, f)
    return diagnostic
  })
}

export function hover(issues: readonly vscode.Diagnostic[], line: number): vscode.Hover | undefined {
  const sections: vscode.MarkdownString[] = []
  for (const issue of issues) {
    if (issue.range.start.line !== line) continue
    const finding = details.get(issue)
    if (!finding) continue
    const rule = documentation(finding)
    const md = new vscode.MarkdownString()
    md.appendMarkdown(`**${finding.engine}/${finding.ruleId}** · **${finding.severity}**\n\n`)
    md.appendText(rule.title)
    md.appendMarkdown('\n\n')
    md.appendText(rule.summary)
    md.appendMarkdown('\n\n**Fix:** ')
    md.appendText(rule.fix)
    if (rule.cwe) {
      md.appendMarkdown('\n\n**CWE:** ')
      md.appendText(rule.cwe)
    }
    const controls = complianceLabels(finding.compliance)
    if (controls.length) {
      md.appendMarkdown('\n\n**Compliance controls and taxonomy tags**\n')
      for (const control of controls) {
        md.appendMarkdown('\n- ')
        md.appendText(control)
      }
    }
    const homepage = `https://${finding.engine.toLowerCase()}.borean.dev/`
    md.appendMarkdown(`\n\n[${finding.engine} documentation](${homepage})`)
    if (rule.url !== homepage) md.appendMarkdown(` · [Rule details](${rule.url})`)
    sections.push(md)
  }
  if (sections.length) return new vscode.Hover(sections)
}

export function replacement(document: vscode.TextDocument, before: string, after: string): vscode.WorkspaceEdit {
  let start = 0, end = before.length, nextEnd = after.length
  while (start < end && start < nextEnd && before[start] === after[start]) start++
  while (end > start && nextEnd > start && before[end - 1] === after[nextEnd - 1]) { end--; nextEnd-- }
  // A VS Code position cannot address the offset between CR and LF.
  if (before[start - 1] === '\r' && before[start] === '\n') start--
  if (before[end - 1] === '\r' && before[end] === '\n') { end++; nextEnd++ }
  const edit = new vscode.WorkspaceEdit()
  edit.replace(document.uri, new vscode.Range(document.positionAt(start), document.positionAt(end)), after.slice(start, nextEnd))
  return edit
}

function directive(path: string, engine: string, rule: string): string | undefined {
  const name = path.toLowerCase().split('/').pop() ?? ''
  if (/\.(?:jsonc?|lock|sum|jwt|oauth|pem|crt|cer|csr)$/.test(name)) return
  const body = `borea-ignore: ${rule} -- reviewed`
  if (/\.html?$/.test(name)) return `<!-- ${body} -->`
  if (/\.sql$/.test(name)) return `-- ${body}`
  if (/\.(?:[cm]?[jt]sx?|go|proto)$/.test(name)) return `// ${body}`
  if (/^(?:\.env|dockerfile|crontab)|\.(?:tf|ya?ml|conf|nginx|timer|cron|dockerfile|py|toml)$/.test(name) ||
      (engine === 'CronLint' && /cron/.test(name))) return `# ${body}`
  if (/\.zone$/.test(name)) return `; # ${body}`
}

type ScanContext = { path: string; settings: Settings }

export class QuickFixes implements vscode.CodeActionProvider {
  constructor(private readonly scanContext: (uri: vscode.Uri) => ScanContext) {}

  provideCodeActions(document: vscode.TextDocument, _range: vscode.Range, context: vscode.CodeActionContext) {
    const { path, settings } = this.scanContext(document.uri)
    const actions: vscode.CodeAction[] = []
    const text = document.getText()
    const tried = new Set<string>()
    const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n'
    for (const issue of context.diagnostics) {
      if (issue.source !== 'Borea' || typeof issue.code !== 'object' || typeof issue.code.value !== 'string') continue
      const [engine, ruleId] = issue.code.value.split('/')
      const { line } = issue.range.start
      if (line >= document.lineCount || !/^[\w-]+$/.test(ruleId) || ruleId === 'BOREA_EXPIRED_WAIVER') continue
      function add(title: string, edit: vscode.WorkspaceEdit) {
        const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix)
        action.diagnostics = [issue]
        action.edit = edit
        actions.push(action)
      }
      const key = issue.code.value
      if (!tried.has(key)) {
        tried.add(key)
        const fixed = autofix(path, text, settings, engine, ruleId)
        if (fixed !== undefined) add(`Fix with Borea (${ruleId})`, replacement(document, text, fixed))
      }
      const comment = directive(path, engine, ruleId)
      if (comment) {
        const row = document.lineAt(line)
        const indentation = /^\s*/.exec(row.text)![0]
        const edit = new vscode.WorkspaceEdit()
        edit.insert(document.uri, new vscode.Position(line, 0), `${indentation}${comment}${eol}`)
        add(`Ignore ${engine}/${ruleId} on this line (# borea-ignore)`, edit)
      }
    }
    return actions
  }
}
