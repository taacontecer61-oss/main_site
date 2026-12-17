import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const filePath = path.join(root, 'release', 'kwanza-api.zip')
const size = fs.statSync(filePath).size
const base = process.env.HOSTINGER_TUS_URL
const headers = {
  'X-Auth': process.env.HOSTINGER_TUS_AUTH,
  'X-Auth-Rest': process.env.HOSTINGER_TUS_REST,
  'Tus-Resumable': '1.0.0',
}
const target = `${base}/kwanza-api.zip?override=true`

const created = await fetch(target, {
  method: 'POST',
  headers: {
    ...headers,
    'Upload-Length': String(size),
    'Upload-Offset': '0',
  },
})
console.log(`CREATE ${created.status}`)
const createBody = await created.text()
if (!created.ok && created.status !== 201) {
  console.log(createBody.slice(0, 500))
  process.exit(1)
}

const payload = fs.readFileSync(filePath)
const uploaded = await fetch(target, {
  method: 'PATCH',
  headers: {
    ...headers,
    'Content-Type': 'application/offset+octet-stream',
    'Upload-Offset': '0',
  },
  body: payload,
})
console.log(`PATCH ${uploaded.status}`)
console.log(`UPLOAD_OFFSET ${uploaded.headers.get('upload-offset')}`)
console.log(`SIZE ${size}`)
if (!uploaded.ok && uploaded.status !== 204) {
  console.log((await uploaded.text()).slice(0, 500))
  process.exit(1)
}
