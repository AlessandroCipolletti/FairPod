import { cpSync, existsSync, mkdirSync } from 'node:fs'

const source = 'node_modules/@ffmpeg/core/dist/umd'
if (!existsSync(source)) {
  console.warn('Skipping ffmpeg copy; @ffmpeg/core is not installed yet.')
  process.exit(0)
}

mkdirSync('public/ffmpeg', { recursive: true })
for (const file of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) {
  cpSync(`${source}/${file}`, `public/ffmpeg/${file}`)
}
console.log('Copied ffmpeg core into public/ffmpeg')
