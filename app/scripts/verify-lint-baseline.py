#!/usr/bin/env python3
"""Release lint gate: compare current and original Git sources under identical current rules."""
import json, os, re, subprocess, sys, tempfile, zipfile
from pathlib import Path
BASELINE = 'f95d63922ead3f2910ed87ea101e3ac5743bf0b8'
EXCEPTIONS = {'src/renderer/Core/Core.svelte': ['routingActiveUrlStore'], 'src/renderer/Core/components/NavigationBar/NavigationBar.svelte': ['feedcrumbSidebarUrl', 'feedcrumbSidebarTitle', 'githubSidebarUrl'], 'src/renderer/Core/components/NavigationBar/ResourceMenu.svelte': ['appearanceSettings'], 'src/renderer/Core/components/NavigationBar/ShortcutsModal.svelte': ['settingsStore'], 'src/renderer/Core/components/NavigationBar/SiteCustomizationModal.svelte': ['settings'], 'src/renderer/Core/components/Tabs/VerticalTabsList.svelte': ['tabGroupsStore', 'tabArchiveStore']}
def validate_exceptions(root):
    for rel,names in EXCEPTIONS.items():
        source=(root/'app'/rel).read_text()
        # Avoid treating comments as references. A removed subscription blocks the gate.
        source=re.sub(r'/\*[\s\S]*?\*/|(?m:^[ \t]*//[^\n]*)|<!--[\s\S]*?-->', '', source)
        for name in names:
            if not re.search(r'(?<![\w$])\$'+re.escape(name)+r'(?![\w$])', source):
                raise SystemExit('Stale Svelte subscription lint exception: '+rel+': '+name)
RUNNER = r'''
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createRequire} = require('node:module');
const app = process.cwd(), root=path.dirname(app);
const req=createRequire(path.join(app,'package.json'));
const {FlatESLint}=req('eslint/use-at-your-own-risk');
const eslint=new FlatESLint({cwd:app,overrideConfigFile:path.join(app,'eslint.config.mjs'),fix:false});
const {base,files}=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
(async()=>{
 for (const rel of files) {
  const file=path.join(root,rel);
  const source=fs.readFileSync(file,'utf8');
  const cur=(await eslint.lintText(source,{filePath:file}))[0];
  if(!cur || cur.messages.some(m=>m.fatal)) throw Error('Missing or fatal current lint: '+rel);
  let prev=null;
  try {prev=execFileSync('git',['show',base+':'+rel],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore'],maxBuffer:16*1024*1024});} catch(e) { if(e.status!==128)throw e; }
  let old=null;
  if(prev!==null) old=prev===source?cur:(await eslint.lintText(prev,{filePath:file}))[0];
  if(prev!==null&&!old)throw Error('Missing baseline lint: '+rel);
  const compact=r=>r&&r.messages.map(({ruleId,message,severity,line,column,fatal})=>({ruleId,message,severity,line,column,fatal:!!fatal}));
  fs.appendFileSync(process.argv[3],JSON.stringify({rel,current:compact(cur),old:compact(old),prev,source})+'\n');
 }
})().catch(e=>{console.error(e);process.exitCode=2});
'''

def compare_record(row):
    import difflib
    from collections import Counter
    before=row['old']; after=row['current']; previous=row['prev']; current=row['source']
    if before is None: return [],after,[],False
    if any(m.get('fatal') for m in before):return [],after,[],True
    # Match diagnostics on identical mapped lines only; ambiguous modified-line cases stay new.
    mapping={j+k+1:i+k+1 for i,j,n in difflib.SequenceMatcher(None,previous.splitlines(),current.splitlines(),autojunk=False).get_matching_blocks() for k in range(n)}
    def key(m,line):return (m.get('ruleId'),m.get('message'),m.get('severity'),line,m.get('column'))
    remaining=Counter(key(m,m.get('line')) for m in before)
    inherited=[];new=[]
    for m in after:
        k=key(m,mapping.get(m.get('line'),-1))
        if remaining[k]>0:inherited.append(m);remaining[k]-=1
        else:new.append(m)
    fixed=[]
    for m in before:
        k=key(m,m.get('line'))
        if remaining[k]>0:fixed.append(m);remaining[k]-=1
    return inherited,new,fixed,False

def verify(root):
    from collections import Counter
    validate_exceptions(root)
    app=root/'app'; env=dict(os.environ,ESLINT_USE_FLAT_CONFIG='true')
    raw=subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z','--','app'],cwd=root).decode().split('\0')
    paths=[]
    for rel in sorted(set(raw)-{''}):
        p=root/rel
        if not p.is_file() or p.is_symlink() or p.suffix not in {'.js','.jsx','.cjs','.mjs','.ts','.tsx','.cts','.mts','.svelte'}:continue
        if set(p.relative_to(app).parts)&{'node_modules','out','dist','coverage','.vite','.svelte-kit'} or rel=='app/src/main/vendor/defuddle.full.js':continue
        paths.append(rel)
    if not paths:raise SystemExit('No lint targets.')
    # Run changed/new files first; groups cap memory and retain partial diagnostics on failure.
    changed=set(subprocess.check_output(['git','diff','--name-only',BASELINE,'--','app'],cwd=root,text=True).splitlines())|set(subprocess.check_output(['git','ls-files','--others','--exclude-standard','--','app'],cwd=root,text=True).splitlines())
    paths.sort(key=lambda p:(p not in changed,p))
    counts=Counter(); rules=Counter(); details=[]; debt=[]; logs={}; seen=set(); failed=[]; fatal_old=[]
    with tempfile.TemporaryDirectory(prefix='nitorel-baseline-') as tmp:
        tmp=Path(tmp); runner=tmp/'compare.cjs';runner.write_text(RUNNER)
        for i in range(0,len(paths),40):
            group=paths[i:i+40];name=f'group-{i//40+1:02d}';params=tmp/'params.json';out=tmp/'results.jsonl';out.unlink(missing_ok=True)
            params.write_text(json.dumps({'base':BASELINE,'files':group}))
            print(f'RUN {name} ({len(group)} files)',flush=True)
            try:
                p=subprocess.run(['node',str(runner),str(params),str(out)],cwd=app,env=env,capture_output=True,timeout=240)
                logs[name]=p.stderr.decode(errors='replace')+p.stdout.decode(errors='replace'); code=p.returncode
            except subprocess.TimeoutExpired as e:code=124;logs[name]=(e.stderr or b'').decode(errors='replace')+'\nTIMEOUT'
            got=set()
            if out.exists():
                for line in out.read_text().splitlines():
                    row=json.loads(line);rel=row['rel'];got.add(rel);seen.add(rel)
                    inherited,new,fixed,invalid=compare_record(row)
                    if invalid:fatal_old.append(rel)
                    for kind,items in [('inherited',inherited),('new_or_unmatched',new),('resolved',fixed)]:
                        for m in items:
                            counts[(kind,m['severity'])]+=1;rules[(kind,m['severity'],m.get('ruleId'))]+=1
                            if kind=='new_or_unmatched' and m['severity']==2:details.append({'file':rel,**m})
                            if kind=='inherited' and m['severity']==2:debt.append({'file':rel,**m})
            if code or got!=set(group):failed.append(name)
            print(f'{name}: {len(got)}/{len(group)} files; cumulative new/unmatched errors {counts[("new_or_unmatched",2)]}',flush=True)
    summary={'baseline':BASELINE,'coverage':f'{len(seen)}/{len(paths)}','failed_groups':failed,'baseline_fatal_files':fatal_old,'counts':[{'kind':k,'severity':s,'count':n} for (k,s),n in sorted(counts.items())],'rules':[{'kind':k,'severity':s,'rule':r,'count':n} for (k,s,r),n in rules.most_common()],'note':'Same approved config and installed dependencies on baseline and current sources. Only exact unchanged-line inherited diagnostics are grandfathered. Unmatched errors block release.'}
    dest=Path.home()/'Downloads'/'nitorel-final-lint-report.zip';dest.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(dest,'w',zipfile.ZIP_DEFLATED) as z:
        z.writestr('summary.json',json.dumps(summary,indent=2));z.writestr('inherited-errors.json',json.dumps(debt,ensure_ascii=False,indent=2));z.writestr('new-errors.json',json.dumps(details,ensure_ascii=False,indent=2))
        for n,s in logs.items():z.writestr('logs/'+n+'.txt',s)
        for rel in sorted({x['file'] for x in details}):
            p=root/rel
            if p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root) and p.stat().st_size<1024*1024:z.write(p,'source/'+rel)
    print(json.dumps(summary,indent=2),flush=True);print('Report:',dest,flush=True)
    if failed or fatal_old or len(seen)!=len(paths) or counts[('new_or_unmatched',2)]:raise SystemExit('Lint NO-GO; no release action taken.')


if __name__=='__main__':
    root=Path(subprocess.check_output(['git','rev-parse','--show-toplevel'],text=True).strip()).resolve()
    subprocess.run(['git','cat-file','-e',BASELINE+'^{commit}'],cwd=root,check=True)
    verify(root)
    print('Lint delta gate: PASS (inherited debt reported; zero new errors).',flush=True)
