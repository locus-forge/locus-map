import { repositoryEnv } from '../helpers/repository-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { checkMapSources } from '../../scripts/lib/workflow/route.mjs';
import { sourceBindings } from '../../scripts/lib/workflow/source-bindings.mjs';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
const exec=promisify(execFile);
test('declared commit and path constrain the actual repository evidence consumer',async()=>{
  const root=await mkdtemp(resolve(tmpdir(),'map-source-scope-'));
  const env = repositoryEnv();
  const git=async(...args)=>(await exec('git',args,{cwd:root,env})).stdout.trim();
  try {
    await git('init','-q');await git('config','user.name','Fixture');await git('config','user.email','fixture@example.invalid');
    await writeFile(resolve(root,'allowed.txt'),'A\n');await writeFile(resolve(root,'outside.txt'),'outside\n');await git('add','.');await git('commit','-qm','A');const first=await git('rev-parse','HEAD');
    await writeFile(resolve(root,'allowed.txt'),'B\n');await git('add','.');await git('commit','-qm','B');const second=await git('rev-parse','HEAD');
    const input={sources:[{type:'repository',identity:'https://example.org/source',root,revision:first,path:'allowed.txt'}]};
    const source={id:'one',type:'repository',repository:input.sources[0].identity,revision:first,path:'allowed.txt',lines:{start:1,end:1}};
    checkMapSources(input,[source]);
    assert.equal((await materializeSourceEvidence([source],sourceBindings(input))).one.source.revision,first);
    assert.equal((await materializeSourceEvidence([{...source,revision:second}],sourceBindings(input))).one.source.revision,second,'the domain materializer alone can read both real commits');
    assert.throws(()=>checkMapSources(input,[{...source,revision:second}]),/SOURCE_SCOPE_MISMATCH/);
    assert.throws(()=>checkMapSources(input,[{...source,path:'outside.txt'}]),/SOURCE_SCOPE_MISMATCH/);
    assert.throws(()=>checkMapSources(input,[{...source,path:'allowed.txt-other'}]),/SOURCE_SCOPE_MISMATCH/);
  }finally{await rm(root,{recursive:true,force:true});}
});
