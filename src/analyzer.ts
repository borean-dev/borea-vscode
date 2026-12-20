import { classifyFile, explainRule, fixContent, isSuppressed, scanContent, severities, type Finding, type ScanOptions, type Severity } from './vendor/borea-core.js'

export interface Settings extends ScanOptions {
  enabled?: boolean
  minSeverity?: Severity
  ignores?: (path: string) => boolean
}

const filePatterns = [
  '*.tf', '*.json', '*.yml', '*.yaml', '*.sql', '*.conf', '*.nginx', '*.pem', '*.crt', '*.cer', '*.csr',
  '*.html', '*.htm', '*.zone', '*.timer', '.env*', '*dockerfile*', '*cron*', '_headers', '*.headers',
  '*.toml', '*.txt', '*.md', '*.csp', '*.cors', '*.jwt', '*.oauth', '*.proto', 'go.sum', 'cargo.lock',
  'yarn.lock', 'poetry.lock', 'gemfile.lock', 'composer.lock', '*.[cm][jt]s', '*.[jt]s', '*.[jt]sx', '*.py', '*.go',
  'readme.md', 'agents.md', 'claude.md', '.cursorrules', '.cursor/rules/*.mdc', '.github/copilot-instructions.md',
]
export const workspacePattern = `**/{${filePatterns.map(pattern => pattern.replace(/\[[a-z]+\]|[a-z]/g, part => {
  const chars = part.startsWith('[') ? part.slice(1, -1) : part
  return `[${chars}${chars.toUpperCase()}]`
})).join(',')}}`

export function shouldScan(path: string, settings?: Settings): boolean {
  return settings?.enabled !== false && !settings?.ignores?.(path)
}

export function analyze(path: string, text: string, settings: Settings = {}): Finding[] {
  if (!shouldScan(path, settings) || !classifyFile(path, text, settings).length) return []
  const minimum = severities.indexOf(settings.minSeverity ?? 'low')
  return scanContent(path, text, settings).findings.filter(finding =>
    !isSuppressed(finding) && severities.indexOf(finding.severity) <= minimum)
}

export function autofix(path: string, text: string, settings: Settings = {}, engine?: string, ruleId?: string): string | undefined {
  if (!shouldScan(path, settings)) return
  if (engine && (settings.only && !settings.only.includes(engine) || settings.exclude?.includes(engine))) return
  const result = fixContent(path, text, engine ? { ...settings, only: [engine] } : settings)
  if (result.changed && (!ruleId || result.appliedRules.includes(ruleId))) return result.fixed
}

export function documentation(finding: Finding) {
  const rule = explainRule(finding.ruleId, finding.engine)
  return { title: rule?.title ?? finding.title, summary: rule?.summary ?? finding.message,
    fix: rule?.fix ?? finding.fix, cwe: finding.cwe ?? rule?.cwe, url: finding.url }
}
