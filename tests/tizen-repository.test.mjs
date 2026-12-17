import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify,createHash} from 'node:crypto';
import {buildTizenRepository} from '../tools/tizen-repository.mjs';

test('Tizen repository signs the exact release metadata and rejects incomplete packages',async()=>{
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072});
 const asset={name:'AnimePlayer.wgt',state:'uploaded',size:123,digest:'sha256:'+'a'.repeat(64),browser_download_url:'https://github.com/Alessandro-Mosconi/aniplayer/releases/download/v1.0.7/AnimePlayer.wgt'};
 const release={tag_name:'v1.0.7',draft:false,prerelease:false,name:'v1.0.7',published_at:'2026-12-17T00:00:00Z',assets:[asset]};
 const info={version:'1.0.7',app_id:'tOIM55JMUl.AnimePlayer',package_id:'tOIM55JMUl',required_version:'9.0',size:asset.size,digest:asset.digest};
 const key=privateKey.export({type:'pkcs8',format:'pem'}),now=new Date();
 const result=await buildTizenRepository(release,key,'https://alessandro-mosconi.github.io/aniplayer/',now,info);
 const pos=result.signed.indexOf(10),signature=Buffer.from(result.signed.subarray(0,pos).toString(),'base64'),payload=result.signed.subarray(pos+1);
 assert.ok(verify('RSA-SHA256',payload,publicKey,signature));assert.deepEqual(payload,result.manifest);
 assert.equal(result.fingerprint,createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex'));
 const manifest=JSON.parse(payload);assert.equal(manifest.providers[0].releases[0].assets[0].package_id,'tOIM55JMUl');assert.equal(manifest.providers[0].releases[0].assets[0].digest,asset.digest);
 await assert.rejects(buildTizenRepository({...release,assets:[{...asset,digest:''}]},privateKey.export({type:'pkcs8',format:'pem'}),'https://example.com'),/SHA-256/);
 await assert.rejects(buildTizenRepository({...release,prerelease:true},privateKey.export({type:'pkcs8',format:'pem'}),'https://example.com'),/stabile/);
 await assert.rejects(buildTizenRepository(release,key,'https://example.com',now,{...info,version:'1.0.6'}),/non corrisponde/);
});
