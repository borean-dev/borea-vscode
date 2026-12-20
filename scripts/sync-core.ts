import { copyFile, mkdir } from 'node:fs/promises'

const source = process.argv[2] ?? new URL('../../borea-cli/dist/core.js', import.meta.url)
const vendor = new URL('../src/vendor/', import.meta.url)
await mkdir(vendor, { recursive: true })
await copyFile(source, new URL('borea-core.js', vendor))
