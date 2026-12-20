import * as vscode from 'vscode'
import { engineNames, severities, type ScanOptions, type Severity } from './vendor/borea-core.js'
import type { Settings } from './analyzer.ts'

export const policyPattern = '**/{.borea.toml,.borea.json,.borea-baseline.json}'
const decoder = new TextDecoder()
const invalid = () => new Error('Invalid Borea project policy')
export type ProjectPolicy = Pick<Settings, 'only' | 'exclude' | 'disableRules' | 'severityOverrides' | 'ignores' | 'baseline'>

// The project policy subset uses quoted strings, arrays of strings and a severity table.
function parseToml(source: string): Record<string, unknown> {
  const tokens = /"(?:[^"\\\r\n]|\\[^\r\n])*"|'[^'\r\n]*'|[\w-]+|[\[\]{},=]|#[^\r\n]*|[^\S\r\n]+|\r?\n|./gy
  let token = ''
  function next() {
    do { token = tokens.exec(source)?.[0] ?? '' } while (/^[# \t]/.test(token))
  }
  const at = (expected: string) => token === expected
  function take(expected: string) {
    if (!at(expected)) throw invalid()
    next()
  }
  function string(): string {
    const value = token
    next()
    if (value.startsWith('"')) return JSON.parse(value)
    if (value.startsWith("'")) return value.slice(1, -1)
    throw invalid()
  }
  function key(): string {
    if (!/^[\w-]+$/.test(token)) return string()
    const name = token
    next()
    return name
  }
  function newlines() { while (/^\r?\n$/.test(token)) next() }
  function value(): unknown {
    if (at('[')) {
      take('[')
      newlines()
      const items: string[] = []
      while (!at(']')) {
        items.push(string())
        newlines()
        if (at(']')) break
        take(',')
        newlines()
      }
      take(']')
      return items
    }
    if (at('{')) {
      take('{')
      const table: Record<string, string> = Object.create(null)
      while (!at('}')) {
        const name = key()
        take('=')
        table[name] = string()
        if (at('}')) break
        take(',')
      }
      take('}')
      return table
    }
    return string()
  }
  const doc: Record<string, unknown> = Object.create(null)
  let section = doc
  next()
  newlines()
  while (token) {
    if (token === '[') {
      take('[')
      const name = key()
      take(']')
      section = Object.create(null)
      doc[name] = section
    } else {
      const name = key()
      take('=')
      section[name] = value()
    }
    if (token && !/^\r?\n$/.test(token)) throw invalid()
    newlines()
  }
  return doc
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  return value as Record<string, unknown>
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.length)) throw invalid()
  return value
}

function ignoreMatcher(patterns: readonly string[]) {
  const matchers = patterns.map(pattern => {
    const slash = pattern.replaceAll('\\', '/')
    const normalized = slash.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')
    const anchored = slash.startsWith('./') || normalized.includes('/')
    const glob = normalized.replace(/^\//, '').replace(/\/\*\*$/, '')
    const expression = glob.replace(/\*{2,}\/|\*{2,}|\*|\?|[.+^${}()|\[\]\\]/g, part => {
      if (part === '**/') return '(?:[^/]+/)*'
      if (part === '*') return '[^/]*'
      if (part.startsWith('*')) return '.*'
      if (part === '?') return '[^/]'
      return `\\${part}`
    })
    return new RegExp(`${anchored ? '^' : '(?:^|/)'}${expression}(?:/|$)`, 's')
  })
  return (path: string) => matchers.some(matcher => matcher.test(path))
}

export function canonicalEngines(names: readonly string[]): string[] {
  const lower = new Set(names.map(name => name.trim().toLowerCase()))
  return engineNames.filter(engine => lower.has(engine.toLowerCase()))
}

function parsePolicy(data: unknown): ProjectPolicy {
  const result: ProjectPolicy = {}
  for (const [key, value] of Object.entries(record(data))) {
    switch (key) {
      case 'only': result.only = canonicalEngines(strings(value)); break
      case 'exclude_engines': result.exclude = canonicalEngines(strings(value)); break
      case 'disable_rules': result.disableRules = strings(value); break
      case 'ignore_paths': result.ignores = ignoreMatcher(strings(value)); break
      case 'severity_overrides': {
        const overrides: Record<string, Severity> = Object.create(null)
        for (const [rule, level] of Object.entries(record(value))) {
          if (!severities.includes(level as Severity)) throw invalid()
          overrides[rule] = level as Severity
        }
        result.severityOverrides = overrides
        break
      }
    }
  }
  return result
}

function parseBaseline(source: string): ScanOptions['baseline'] {
  const { fingerprints, version } = record(JSON.parse(source))
  if (version !== undefined && version !== 1) throw invalid()
  const values = strings(fingerprints)
  if (!values.every(value => /^[\da-f]{16}$/i.test(value))) throw invalid()
  return new Set(values.map(value => value.toLowerCase()))
}

export async function loadPolicy(root: vscode.Uri): Promise<ProjectPolicy> {
  async function load<T>(name: string, parse: (content: string) => T): Promise<T | undefined> {
    try {
      const uri = vscode.Uri.joinPath(root, name)
      const stat = await vscode.workspace.fs.stat(uri)
      if (stat.type !== vscode.FileType.File) throw invalid()
      return parse(decoder.decode(await vscode.workspace.fs.readFile(uri)))
    } catch (error) {
      if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return
      void vscode.window.showWarningMessage(`Borea could not load ${name}.`)
    }
  }
  const [policy, baseline] = await Promise.all([
    load('.borea.toml', content => parsePolicy(parseToml(content)))
      .then(result => result ?? load('.borea.json', content => parsePolicy(JSON.parse(content)))),
    load('.borea-baseline.json', parseBaseline),
  ])
  return { ...policy, baseline }
}
