import {test} from 'node:test'
import assert from 'node:assert/strict'
import {normalizeSurfState} from '../src/main/surfStatePolicy.ts'
import {emptyIdentityMap,extendIdentityMap,wireIdentityState,validateIdentityMap,mappedLocalId} from '../src/main/surfStableIdentity.ts'
import {planGitHubAppendMerge} from '../src/main/surfAdditiveMerge.ts'
const fixture=()=>normalizeSurfState({version:1,format:'nitorel-surf-sidebar',workspaces:[{id:'w',name:'Work',color:'amber'}],activeWorkspaceId:'w',tabs:[{id:'a',workspaceId:'w',url:'https://example.com/',title:'A',customTitle:'',pinned:false},{id:'b',workspaceId:'w',url:'https://example.org/',title:'B',customTitle:'',pinned:false}],collections:{version:1,collections:[],items:[],selectedCollectionId:null},groups:[{id:'g',workspaceId:'w',name:'Group',collapsed:false,tabIds:['a']}],archive:{minutes:0,ids:['b']},routing:{enabled:true,rules:[{host:'example.com',workspaceId:'w'}]},sidebar:{width:276,pinnedGridColumns:5,expandedCollectionIds:[],collectionsSectionCollapsed:false,localNotebooksCollapsed:true},githubRepos:['base/repo']})
const pairs={workspaces:[['localw','w']],groups:[['localg','g']],tabs:[['locala','a'],['localb','b']]}
const local=()=>({...fixture(),workspaces:[{...fixture().workspaces[0],id:'localw'}],activeWorkspaceId:'localw',tabs:fixture().tabs.map(t=>({...t,id:'local'+t.id,workspaceId:'localw'})),groups:[{...fixture().groups[0],id:'localg',workspaceId:'localw',tabIds:['locala']}],archive:{minutes:0,ids:['localb']},routing:{enabled:true,rules:[{host:'example.com',workspaceId:'localw'}]}})
test('wire identities preserve every workspace, group, route and archive reference',()=>assert.deepEqual(normalizeSurfState(wireIdentityState(local(),pairs)),fixture()))
test('persisted mapping round trips and remains idempotent',()=>{const m=extendIdentityMap(emptyIdentityMap(),pairs,fixture());assert.deepEqual(extendIdentityMap(validateIdentityMap(JSON.parse(JSON.stringify(m))),pairs,fixture()),m);assert.equal(mappedLocalId(m,'tabs','a'),'locala')})
test('unknown remote identity rejected',()=>assert.throws(()=>extendIdentityMap(emptyIdentityMap(),{...pairs,tabs:[['local','notremote']]},fixture())))
test('historical mapping cannot be reassigned to another local ID',()=>assert.throws(()=>extendIdentityMap(pairs,{...pairs,tabs:[['newlocal','a']]},fixture())))
test('duplicate mapping or colliding native identity fails closed',()=>{assert.throws(()=>validateIdentityMap({...pairs,tabs:[['x','a'],['y','a']]}));const s=local();s.tabs.push({...s.tabs[0],id:'a'});assert.throws(()=>wireIdentityState(s,pairs))})
test('separate mapping namespaces do not mutate input or share state',()=>{const b=local(),before=JSON.stringify(b);wireIdentityState(b,pairs);assert.equal(JSON.stringify(b),before);assert.equal(wireIdentityState(b,emptyIdentityMap()).tabs[0].id,'locala')})
const repos=(...names)=>({...fixture(),githubRepos:names})
test('remote-only repo append pulls safely',()=>assert.deepEqual(planGitHubAppendMerge(fixture(),fixture(),repos('base/repo','remote/new')),['base/repo','remote/new']))
test('concurrent appends union case-insensitively in canonical order',()=>assert.deepEqual(planGitHubAppendMerge(fixture(),repos('base/repo','local/new','REMOTE/new'),repos('base/repo','remote/new')),['base/repo','remote/new','local/new']))
test('deletions and renames never resurrect automatically',()=>{assert.equal(planGitHubAppendMerge(fixture(),repos(),repos('base/repo','remote/new')),null);assert.equal(planGitHubAppendMerge(fixture(),repos('other/repo'),fixture()),null)})
test('layout divergence prevents auto repo merge',()=>{const r=repos('base/repo','remote/new');r.tabs.reverse();assert.equal(planGitHubAppendMerge(fixture(),fixture(),r),null)})
test('repeated merged state converges without duplicate repos',()=>{const b=fixture(),l=repos('base/repo','r/new','l/new'),r=repos('base/repo','r/new');assert.deepEqual(planGitHubAppendMerge(b,l,r),l.githubRepos)})
test('merged list beyond limit fails closed',()=>{const b=fixture(),l=repos('base/repo',...Array.from({length:70},(_,i)=>'local/r'+i)),r=repos('base/repo',...Array.from({length:70},(_,i)=>'remote/r'+i));assert.equal(planGitHubAppendMerge(b,l,r),null)})

import {planCloudLayout} from '../src/renderer/Core/stores/cloudLayoutRestore.ts'
const layoutLocal=()=>{const l=local();return {workspaces:l.workspaces,groups:l.groups,tabs:l.tabs.map(t=>({...t,archived:t.id==='localb',groupId:t.id==='locala'?'localg':null}))}}
test('mapped restore reuses known local identities and never duplicates',()=>{const p=planCloudLayout(fixture(),layoutLocal(),()=>{throw Error('unexpected new ID')},pairs);assert.deepEqual(p.tabs.map(t=>t.existingId),['locala','localb']);assert.equal(p.workspaceMap.get('w'),'localw');assert.equal(p.groupMap.get('g'),'localg')})
test('mapped restore stops rather than resurrecting deleted or changed tabs',()=>{const l=layoutLocal();l.tabs.pop();assert.throws(()=>planCloudLayout(fixture(),l,()=>String(Math.random()),pairs),/eşlenen sekme/);const changed=layoutLocal();changed.tabs[0].url='https://different.example/';assert.throws(()=>planCloudLayout(fixture(),changed,()=>String(Math.random()),pairs),/eşlenen sekme/)})
