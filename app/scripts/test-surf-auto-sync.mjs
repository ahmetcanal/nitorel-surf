import {test} from 'node:test'
import assert from 'node:assert/strict'
import {decideAutoSync} from '../src/main/surfAutoSyncPolicy.ts'
const base={accountId:'u1',etag:'"v1"',body:'local'}
const remote={status:200,etag:'"v1"'}
test('equal local and acknowledged remote is a no-op',()=>assert.equal(decideAutoSync(base,'u1','local',remote),'unchanged'))
test('local edit with matching revision can upload',()=>assert.equal(decideAutoSync(base,'u1','edited',remote),'upload'))
test('remote edits pause even if local is unchanged',()=>{for(const body of ['local','edited'])assert.equal(decideAutoSync(base,'u1',body,{status:200,etag:'"v2"'}),'pause')})
test('remote deletion never recreates data automatically',()=>assert.equal(decideAutoSync(base,'u1','edited',{status:404,etag:null}),'pause'))
test('account change or signout pauses',()=>{for(const uid of ['u2',null])assert.equal(decideAutoSync(base,uid,'edited',remote),'pause')})
test('auth and entitlement failure pause',()=>{for(const status of [401,402,403,412])assert.equal(decideAutoSync(base,'u1','edited',{status,etag:null}),'pause')})
test('missing ETag pauses and server error retries',()=>{assert.equal(decideAutoSync(base,'u1','edited',{status:200,etag:null}),'pause');assert.equal(decideAutoSync(base,'u1','edited',{status:503,etag:null}),'retry')})
