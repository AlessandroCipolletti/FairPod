import { spawn, spawnSync } from 'node:child_process'
import { loadEnv } from './env.mjs'

spawnSync('node', ['scripts/copy-ffmpeg.mjs'], { stdio: 'inherit' })

const fileEnv = loadEnv()
const env = {
  ...process.env,
  ...fileEnv,
  VITE_BASE_PATH: '/',
  APP_BASE_PATH: '/',
}

const php = spawn('php', ['-S', '127.0.0.1:8080', '-t', '.', 'scripts/php-router.php'], {
  env,
  stdio: 'inherit',
})

const vite = spawn('npx', ['vite', '--host', '127.0.0.1'], {
  env,
  stdio: 'inherit',
})

function shutdown() {
  php.kill('SIGTERM')
  vite.kill('SIGTERM')
}

process.on('SIGINT', () => {
  shutdown()
  process.exit(0)
})
process.on('SIGTERM', () => {
  shutdown()
  process.exit(0)
})

php.on('exit', (code) => {
  if (code && code !== 0) {
    vite.kill('SIGTERM')
    process.exit(code)
  }
})

vite.on('exit', (code) => {
  php.kill('SIGTERM')
  process.exit(code ?? 0)
})
