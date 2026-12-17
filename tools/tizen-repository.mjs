import {createHash,createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// RSA key is supplied privately by the publisher; it must never be committed.
export async function buildTizenRepository(release,keyPem,baseUrl,now=new Date(),packageInfo){
 if(!release||release.draft||release.prerelease||!/^v\d+\.\d+\.\d+$/.test(release.tag_name))throw Error('Release stabile non valida.');
 const version=release.tag_name.slice(1),assets=(release.assets||[]).filter(a=>a.name==='AnimePlayer.wgt'&&a.state==='uploaded');
 if(assets.length!==1||!Number.isSafeInteger(assets[0].size)||assets[0].size<=0||!/^sha256:[a-f0-9]{64}$/.test(assets[0].digest||''))throw Error('WGT o SHA-256 della release non disponibile.');
 const url=new URL(assets[0].browser_download_url);if(url.protocol!=='https:'||url.hostname!=='github.com'||url.pathname!==`/Alessandro-Mosconi/aniplayer/releases/download/${release.tag_name}/AnimePlayer.wgt`)throw Error('URL WGT non valido.');
 if(!packageInfo||packageInfo.version!==version||packageInfo.app_id!=='tOIM55JMUl.AnimePlayer'||packageInfo.package_id!=='tOIM55JMUl'||!/^\d+\.\d+$/.test(packageInfo.required_version)||packageInfo.size!==assets[0].size||packageInfo.digest!==assets[0].digest)throw Error('Il contenuto del WGT non corrisponde alla release.');
 const key=createPrivateKey(keyPem);if(key.asymmetricKeyType!=='rsa'||(key.asymmetricKeyDetails?.modulusLength||0)<3072)throw Error('Serve una chiave RSA di almeno 3072 bit.');
 const publicKey=createPublicKey(key),pem=publicKey.export({type:'spki',format:'pem'}),fingerprint=createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
 const manifest={schemaVersion:1,repository:{id:'io.github.alessandro-mosconi.aniplayer',name:'AniPlayer',maintainer:'AniPlayer',description:'Repository AniPlayer per Samsung Tizen',homepage:baseUrl},generatedAt:now.toISOString(),providers:[{id:'aniplayer',category:'media',url:'https://api.github.com/repos/Alessandro-Mosconi/aniplayer/releases',displayName:'AniPlayer',take:1,source_url:'https://github.com/Alessandro-Mosconi/aniplayer',ok:true,latestTag:release.tag_name,releases:[{tag_name:release.tag_name,name:release.name||release.tag_name,published_at:release.published_at,assets:[{name:assets[0].name,browser_download_url:url.href,size:assets[0].size,digest:assets[0].digest,package_version:packageInfo.version,app_id:packageInfo.app_id,package_id:packageInfo.package_id,required_version:packageInfo.required_version}]}]}]};
 const payload=Buffer.from(JSON.stringify(manifest,null,2)+'\n'),signature=sign('RSA-SHA256',payload,key).toString('base64');
 return {manifest:payload,signed:Buffer.concat([Buffer.from(signature+'\n'),payload]),publicKey:pem,fingerprint};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [releasePath,keyPath,outputDir,baseUrl,infoPath]=process.argv.slice(2);if(!releasePath||!keyPath||!outputDir||!baseUrl||!infoPath)throw Error('Uso: node tools/tizen-repository.mjs release.json chiave.pem cartella URL_BASE package-info.json');
  const result=await buildTizenRepository(JSON.parse(await readFile(releasePath,'utf8')),await readFile(keyPath),baseUrl,new Date(),JSON.parse(await readFile(infoPath,'utf8')));
  await mkdir(outputDir,{recursive:true});await Promise.all([writeFile(join(outputDir,'repository.json'),result.manifest),writeFile(join(outputDir,'repository.json.signed'),result.signed),writeFile(join(outputDir,'repository.pem'),result.publicKey)]);
  console.log('Fingerprint SHA-256:',result.fingerprint);
 }catch(error){console.error(error.message);process.exitCode=1;}
}
