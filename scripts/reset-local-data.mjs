import { rmSync, mkdirSync, writeFileSync } from 'node:fs'

rmSync('data', { recursive: true, force: true })
mkdirSync('data/media', { recursive: true })
writeFileSync('data/.gitkeep', '')
console.log('Local data/ removed. The next app start creates a fresh database.')
