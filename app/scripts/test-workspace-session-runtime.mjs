// Starts a separate Electron process with temporary user/session paths. Never uses real profile data.
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { workspaceSessionPartition } from '../src/main/workspaceSessionPolicy.ts'
const require = createRequire(import.meta.url)
const electron = require('electron')
if (typeof electron !== 'string') throw new Error('Electron binary not installed')
const root = await mkdtemp(join(tmpdir(),'nitorel-session-qa-'))
await writeFile(join(root,'.nitorel-session-qa'),'test-only')
const worker = fileURLToPath(new URL('./workspace-session-electron-worker.cjs',import.meta.url))
const server = createServer((_req,res) => {res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});res.end('<!doctype html><title>Nitorel isolated session QA</title>')})
try {
  await new Promise((resolve,reject) => {server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const origin = `http://127.0.0.1:${server.address().port}`
  const partitions = { a: workspaceSessionPartition('ws-qa-a'), b: workspaceSessionPartition('ws-qa-b'), shared: 'persist:horizon', ephemeral:'qa-ephemeral' }
  for (const stage of ['write','read','reset']) {
    await new Promise((resolve,reject) => {
      const env = {...process.env,NITOREL_SESSION_QA_ROOT:root,NITOREL_SESSION_QA_STAGE:stage,NITOREL_SESSION_QA_ORIGIN:origin,NITOREL_SESSION_QA_PARTITIONS:JSON.stringify(partitions)}
      delete env.ELECTRON_RUN_AS_NODE
      const child = spawn(electron,[`--user-data-dir=${join(root,'user-data')}`,worker],{env,stdio:'inherit'})
      const timer = setTimeout(() => {child.kill('SIGKILL')},60000)
      child.once('error',err => {clearTimeout(timer);reject(err)})
      child.once('exit',(code,signal) => {clearTimeout(timer);if(code === 0) resolve();else reject(new Error(`Electron ${stage} failed: ${code ?? signal}`))})
    })
  }
  console.log('PASS: all 3 native Electron session stages')
} finally {
  server.close()
  await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:250})
}
