import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const stage = path.join(root, 'release', 'kwanza-news-server')
const zip = path.join(root, 'release', 'kwanza-api.zip')

fs.rmSync(path.join(root, 'release'), { recursive: true, force: true })
fs.mkdirSync(path.join(stage, 'storage', 'media'), { recursive: true })

for (const dir of ['dist', 'drizzle']) {
  fs.cpSync(path.join(root, dir), path.join(stage, dir), { recursive: true })
}
fs.copyFileSync(path.join(root, 'storage', 'media', '.gitkeep'), path.join(stage, 'storage', 'media', '.gitkeep'))

for (const file of [
  'package.json',
  'package-lock.json',
  'server.js',
  'server.cjs',
  'ecosystem.config.cjs',
  'deploy.sh',
  '.env.production.example',
  '.node-version',
  '.nvmrc',
]) {
  fs.copyFileSync(path.join(root, file), path.join(stage, file))
}

const deployPath = path.join(stage, 'deploy.sh')
fs.writeFileSync(deployPath, fs.readFileSync(deployPath, 'utf8').replace(/\r\n/g, '\n'), 'utf8')

const pkgPath = path.join(stage, 'package.json')
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
pkg.scripts['hostinger:build'] = 'node -e "process.exit(0)"'
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)

const packed = spawnSync('tar', ['-a', '-c', '-f', zip, '-C', stage, '.'], { stdio: 'inherit' })
if (packed.status !== 0) process.exit(packed.status ?? 1)

const size = fs.statSync(zip).size
console.log(`ZIP_BYTES=${size}`)
