// Run with Node 24 on Windows. Never paste the Expo credentials into chat.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const repo = 'elyasbingley/jmssaas', branch = 'codex/pixel-jms-beta', environment = 'jms-beta-signing';
const pkg = 'au.bingley.jmssaas.beta', runId = '50009582135';
const endpoint = 'repos/'+repo+'/environments/'+environment;
function run(exe,args,options={}) {
  const r=spawnSync(exe,args,{stdio:['pipe','pipe','inherit'],...options});
  if(r.error || r.status!==0) throw Error(exe+' '+args[0]+' failed. Check the tool installation and account permissions.');
  return r.stdout;
}
const gh=(...args)=>run('gh',args).toString().trim();
function api(route,method='GET',body) {
  return JSON.parse(run('gh',['api',route,'-X',method,...(body?['--input','-']:[])],
    {input:body?JSON.stringify(body):undefined}).toString());
}
function protect() {
  const names=gh('api','repos/'+repo+'/environments','--paginate','--jq','.environments[].name').toLowerCase().split(/\r?\n/);
  if(!names.includes(environment)) api(endpoint,'PUT',{deployment_branch_policy:{protected_branches:false,custom_branch_policies:true}});
  const policy=api(endpoint).deployment_branch_policy;
  if(!policy?.custom_branch_policies || policy.protected_branches) throw Error('Signing environment must use selected branches only.');
  const url=endpoint+'/deployment-branch-policies';
  if(api(url).total_count===0) api(url,'POST',{name:branch,type:'branch'});
  const rules=api(url);
  if(rules.total_count!==1 || rules.branch_policies[0].name!==branch || rules.branch_policies[0].type!=='branch')
    throw Error('Expected only the exact Pixel beta branch. No secrets uploaded.');
}
function setup(dir) {
  if(Number(process.versions.node.split('.')[0])<22) throw Error('Install Node.js 24 or later.');
  process.env.GH_HOST='github.com';
  delete process.env.GH_DEBUG;
  run('keytool',['-help'],{stdio:'ignore'});
  if(spawnSync('gh',['auth','status','--hostname','github.com'],{stdio:'ignore'}).status!==0)
    run('gh',['auth','login','--web','--hostname','github.com'],{stdio:'inherit'});
  if(gh('api','repos/'+repo,'--jq','.permissions.admin')!=='true') throw Error('Sign in to GitHub as the repository admin.');
  protect();
  // No project checkout or customer data is needed.
  const json=(file,value)=>fs.writeFileSync(path.join(dir,file),JSON.stringify(value));
  json('package.json',{name:'jms-beta-signing',version:'1.0.0',private:true});
  json('app.json',{expo:{name:'JMS Beta',owner:'elyasbingley',slug:'jmssaas-mobile',sdkVersion:'57.0.0',
    android:{package:pkg},extra:{eas:{projectId:'71ee6d2f-cd5f-48b9-b557-5c96fd1d50b0'}}}});
  json('eas.json',{cli:{appVersionSource:'local'},build:{'pixel-beta':{distribution:'internal',android:{buildType:'apk'}}}});
  console.log('Choose pixel-beta. Confirm '+pkg+'. Choose Credentials.json > Download credentials from EAS to credentials.json. Then choose Go back / Exit. Never generate a replacement key.');
  const cli=spawnSync('cmd.exe',['/d','/c','npx --yes eas-cli@latest credentials -p android'],
    {cwd:dir,stdio:'inherit',env:{...process.env,EAS_NO_VCS:'1'}});
  const file=path.join(dir,'credentials.json');
  if(cli.error || !fs.existsSync(file)) throw Error('Expo download incomplete. No credentials uploaded.');
  const k=JSON.parse(fs.readFileSync(file,'utf8')).android?.keystore;
  if(!k?.keystorePath || !k.keyAlias || !k.keystorePassword) throw Error('Missing Android keystore details.');
  const key=fs.realpathSync(path.resolve(dir,k.keystorePath));
  if(!key.startsWith(fs.realpathSync(dir)+path.sep)) throw Error('Expected the temporary Expo download.');
  const der=run('keytool',['-exportcert','-keystore',key,'-alias',k.keyAlias,'-storepass:env','JMS_STORE_PASS'],
    {env:{...process.env,JMS_STORE_PASS:k.keystorePassword}});
  const cert=createHash('sha256').update(der).digest('hex');
  console.log('Beta certificate SHA-256: '+cert);
  const secrets={STORE_BASE64:fs.readFileSync(key).toString('base64'),STORE_PASSWORD:k.keystorePassword,
    KEY_ALIAS:k.keyAlias,KEY_PASSWORD:k.keyPassword||k.keystorePassword,CERT_SHA256:cert};
  protect();
  for(const [name,value] of Object.entries(secrets))
    run('gh',['secret','set','JMS_BETA_'+name,'--env',environment,'-R',repo],{input:value});
  gh('variable','set','JMS_BETA_SIGNING','--body','enabled','-R',repo);
  console.log('Signing enabled. Requesting a fresh build of the verified beta.');
  gh('run','rerun',runId,'-R',repo);
  console.log('Look for the -install artifact at https://github.com/'+repo+'/actions/runs/'+runId);
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jms-sign-'));
try { setup(dir); }
catch(e) { console.error(e instanceof SyntaxError?'Invalid credentials or API response.':e.message); process.exitCode=1; }
finally { fs.rmSync(dir,{recursive:true,force:true,maxRetries:4}); }
