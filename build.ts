const build = await Bun.build({
  entrypoints: ['./src/extension.ts'],
  outdir: './dist',
  target: 'node',
  external: ['vscode'],
  format: 'cjs',
})
if (!build.success) throw new AggregateError(build.logs, 'Extension build failed')
