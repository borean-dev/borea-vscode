import { levels, type Detector, type Finding, type Severity, type Tool } from './rules.ts'
import { workflow, kubernetes } from './detectors/yaml.ts'
import { terraform } from './detectors/terraform.ts'
import { plan, manifest } from './detectors/json.ts'
import { sql, nginx, cron, env, certificate } from './detectors/config.ts'

export interface Settings {
  enabled?: boolean
  minSeverity?: Severity
  disabledEngines?: readonly Tool[]
}

export const workspacePattern = '**/{*.tf,*.yml,*.yaml,*.sql,*.pem,*.crt,*tfplan*.json,mcp.json,*claude_desktop_config*.json,nginx*.conf,*[cC][rR][oO][nN]*,.env.example,.env.template}'

export function detectorFor(path: string): Detector | undefined {
  path = path.replaceAll('\\', '/')
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (/\.ya?ml$/.test(name)) return /(?:^|\/)\.github\/workflows\/[^/]+$/.test(path) ? workflow : kubernetes
  if (name.endsWith('.tf')) return terraform
  if (/tfplan.*\.json$/.test(name)) return plan
  if (/^(?:mcp|.*claude_desktop_config.*)\.json$/.test(name)) return manifest
  if (name.endsWith('.sql')) return sql
  if (/^nginx.*\.conf$/.test(name)) return nginx
  if (/\.(?:crt|pem)$/.test(name)) return certificate
  if (/^\.env\.(example|template)$/.test(name)) return env
  if (/cron/i.test(name)) return cron
}

export function analyze(path: string, text: string, settings: Settings = {}): Finding[] {
  const detector = detectorFor(path)
  if (!detector || settings.enabled === false) return []
  const minimum = levels.indexOf(settings.minSeverity ?? 'low')
  const findings: Finding[] = []
  try {
    detector(text, (tool, ruleId, line, severity, message, fix, column) => {
      if (levels.indexOf(severity) >= minimum && !settings.disabledEngines?.includes(tool)) {
        findings.push({ tool, ruleId, line, severity, message, fix, column })
      }
    })
  } catch (error) {
    // A partially typed JSON value can appear in the parser's error text.
    if (error instanceof SyntaxError && (detector === plan || detector === manifest)) return []
    throw error
  }
  return findings
}
