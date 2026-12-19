export const levels = ['low', 'medium', 'high', 'critical'] as const
export type Severity = typeof levels[number]
export const tools = ['GHALint', 'SGBrake', 'S3Guard', 'IAMLeast', 'PlanBrake', 'KubeGate', 'RBACLint', 'DDLWatch', 'MCPGuard', 'NginxSec', 'CronLint', 'CertLint', 'EnvGuard'] as const
export type Tool = typeof tools[number]
export type Finding = { tool: Tool; ruleId: string; line: number; severity: Severity; message: string; fix: string; column?: number }
export type Report = (tool: Tool, ruleId: string, line: number, severity: Severity, message: string, fix: string, column?: number) => void
export type Detector = (source: string, report: Report) => void

// Offsets stay valid when a detector masks comments or splits a document.
export function linesOf(source: string) {
  const starts = [0]
  for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) starts.push(i + 1)
  return (offset: number) => {
    let lo = 0, hi = starts.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (starts[mid] <= offset) lo = mid + 1
      else hi = mid
    }
    return lo
  }
}
