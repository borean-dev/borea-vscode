export const engineNames: readonly EngineName[]
export type EngineName = string
export const severities: readonly ['critical', 'high', 'medium', 'low', 'info']
export type Severity = typeof severities[number]
export const VERSION: string

export interface RuleInfo {
  id: string
  engine: EngineName
  title: string
  severity: Severity
  category: string
  summary: string
  fix: string
  url: string
  cwe?: string
}

export interface Finding {
  engine: EngineName
  tool: EngineName
  ruleId: string
  title: string
  file: string
  line: number
  column?: number
  severity: Severity
  message: string
  fix: string
  url: string
  category: string
  cwe?: string
  fingerprint: string
  suppressed?: { reason: string; expires?: string; expired?: boolean }
}

export interface ScanOptions {
  direct?: boolean
  only?: readonly EngineName[]
  exclude?: readonly EngineName[]
  disableRules?: readonly string[]
  severityOverrides?: Readonly<Record<string, Severity>>
  baseline?: ReadonlySet<string>
  now?: Date
  sriAssets?: Readonly<Record<string, string | Uint8Array>>
  sriAllowedHosts?: readonly string[]
  envContract?: string
  licenseMetadata?: Readonly<Record<string, string>>
}

export interface ScanResult {
  findings: Finding[]
  summary: Record<Severity | 'total', number>
  suppressedCount: number
  parseError?: string
}

export interface FixResult {
  changed: boolean
  fixed: string
  appliedRules: string[]
  diff: string
}

export function classifyFile(file: string, content: string, options?: { direct?: boolean }): { engine: EngineName; kind: string }[]
export function scanContent(filePath: string, content: string, options?: ScanOptions): ScanResult
export function fixContent(filePath: string, content: string, options?: ScanOptions): FixResult
export function explainRule(id: string, engine?: EngineName): RuleInfo | undefined
export function listRules(filters?: { engine?: EngineName; severity?: Severity }): RuleInfo[]
export function isSuppressed(finding: Finding): boolean
