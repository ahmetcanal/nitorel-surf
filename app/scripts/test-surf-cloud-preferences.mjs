import {test} from 'node:test'
import assert from 'node:assert/strict'
import {planCloudPreferences,mapExpandedFolders,persistCloudPreferences} from '../src/renderer/Core/stores/cloudPreferencesRestore.ts'
import { normalizeRoutingState, MAX_ROUTING_RULES } from '../src/renderer/Core/stores/workspaceRoutingModel.ts'
import { normalizeGitHubRepos } from '../src/renderer/Core/stores/githubPanel.ts'
import { normalizeArchiveMinutes } from '../src/renderer/Core/stores/tabArchiveModel.ts'
const policies={normalizeRoutingState,maxRoutingRules:MAX_ROUTING_RULES,normalizeGitHubRepos,normalizeArchiveMinutes}
const folder=(id,parentId=null,name='Folder')=>({id,parentId,name,color:'teal',createdAt:'2026-12-15'})
const remote=()=>({routing:{enabled:false,rules:[{host:'example.com',workspaceId:'r'},{host:'new.example.com',workspaceId:'r'}]},githubRepos:['OWNER/repo','new/repo'],sidebar:{width:999,pinnedGridColumns:6,expandedCollectionIds:['a','b'],collectionsSectionCollapsed:true,localNotebooksCollapsed:false},archive:{minutes:30},collections:{collections:[folder('a'),folder('b','a','Child')]}})
const local=()=>({routing:{enabled:true,rules:[{host:'example.com',workspaceId:'other'}]},githubRepos:['owner/Repo'],sidebar:{expandedCollectionIds:['old'],pinnedGridColumns:4,collectionsSectionCollapsed:false,localNotebooksCollapsed:true},collections:[folder('x'),folder('y','x','Child'),folder('old',null,'Other')]})
const plan=()=>planCloudPreferences(remote(),local(),new Map([['r','local']]),new Set(['local','other']),policies)
test('remap route and preserve existing conflict; apply approved scalar preferences',()=>{const p=plan();assert.deepEqual(p.routing,{enabled:false,rules:[{host:'example.com',workspaceId:'other'},{host:'new.example.com',workspaceId:'local'}]});assert.equal(p.skippedRoutes,1);assert.equal(p.archiveMinutes,30);assert.equal(p.width,420);assert.equal(p.sidebar.pinnedGridColumns,6);assert.equal(p.sidebar.collectionsSectionCollapsed,true)})
test('github union is case-insensitive, local order preserved',()=>{assert.deepEqual(plan().githubRepos,['owner/Repo','new/repo'])})
test('folder expansion remapped through ancestry, local expansion kept',()=>{assert.deepEqual(plan().sidebar.expandedCollectionIds,['old','x','y'])})
test('ambiguous and absent folders skipped, never match identity alone',()=>{assert.deepEqual(mapExpandedFolders(remote().collections.collections,[folder('a',null,'Wrong'),folder('x'),folder('z')],['a','b']),[])})
test('missing workspace does not create dangling route',()=>{const p=planCloudPreferences(remote(),local(),new Map(),new Set(['other']),policies);assert.equal(p.skippedRoutes,2);assert.equal(p.routing.rules.length,1)})
test('failed persistence rolls back previous preference keys',()=>{const m=new Map([['a','original']]);const storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>{if(k==='c')throw Error('quota');m.set(k,v)},removeItem:k=>m.delete(k)};assert.throws(()=>persistCloudPreferences(storage,[['a','new'],['b','new'],['c','fail']]),/quota/);assert.deepEqual([...m],[['a','original']])})
