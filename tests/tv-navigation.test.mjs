import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import {webcrypto} from 'node:crypto';

test('PiP keeps background playback only while the system displays the video',()=>{
 const {pictureInPictureActive}=load('src/app/core/picture-in-picture.ts');
 assert.equal(pictureInPictureActive({},{}),false);
 assert.equal(pictureInPictureActive({AniPlayerNative:{isPipActive:()=>false}},{}),false);
 assert.equal(pictureInPictureActive({AniPlayerNative:{isPipActive:()=>true}},{}),true);
 assert.equal(pictureInPictureActive({},{pictureInPictureElement:{}}),true);
 assert.equal(pictureInPictureActive({},{querySelector:()=>({webkitPresentationMode:'picture-in-picture'})}),true);
 assert.equal(pictureInPictureActive({},{querySelector:()=>({webkitPresentationMode:'inline'})}),false);
});

function load(path,globals={},dependencies={}){
 const exports={};
 const signal=value=>Object.assign(()=>value,{set:next=>value=next,update:fn=>value=fn(value)});
 const context={exports,URL,URLSearchParams,Map,Promise,Date,console,setTimeout,clearTimeout,...globals,
  require:name=>{if(dependencies[name])return dependencies[name];if(name==='@angular/core')return {Injectable:()=>target=>target,signal,computed:fn=>fn};const relative=resolve(dirname(path),name+'.ts');return name.startsWith('.')&&existsSync(relative)?load(relative,globals,dependencies):{};}};
 const js=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true,useDefineForClassFields:false}}).outputText;
 vm.runInNewContext(js,context);return exports;
}
function prefetchFixture(){
 const signal=value=>Object.assign(()=>value,{set:next=>value=next,update:fn=>value=fn(value)});
 const favorites=signal({a:{id:'a',title:'A',dub:0,awSlug:'a',provider:'animeworld'}}),history=signal({b:{anime:{id:'b',title:'B',dub:0,awSlug:'b',provider:'animeworld'},episode:{id:'b1',number:'1'},completed:false}});
 const store={favorites,history,hiddenFromContinue:signal({}),settings:signal({}),read:(_key,fallback)=>fallback,write:()=>true,isSeen:(_anime,ep)=>!!ep.seen};
 const playback={state:signal({opened:true}),isPlayingEpisode:(_anime,ep)=>ep.id==='b2'};
 const detector={supported:()=>true,entry:()=>null,key:(anime,ep)=>anime.id+'|'+ep.number};
 const dependencies={},instances=new Map();
 for(const [path,name,instance] of [['./storage.service','StorageService',store],['./animeworld.service','AnimeWorldService',{}],['./playback.service','PlaybackService',playback],['./intro-detector.service','IntroDetectorService',detector],['./intro.service','IntroService',{badgeCooldown:0,corrections:()=>({}),context:()=>({key:'x'})}],['./ending-detector.service','EndingDetectorService',{}]]){const token=class{};dependencies[path]={[name]:token};instances.set(token,instance);}
 dependencies['@angular/core']={Injectable:()=>target=>target,signal,effect:()=>{},inject:token=>instances.get(token)};
 const {IntroPrefetchService}=load('src/app/core/intro-prefetch.service.ts',{document:{hidden:false,addEventListener(){}},window:{addEventListener(){}},DOMException,AbortController,setTimeout:()=>0,clearTimeout(){}},dependencies);
 return {service:new IntroPrefetchService(),store,playback};
}
test('Prefetch prioritizes unwatched favorites and continue-watching while a video is open',async()=>{
 const {service,store}=prefetchFixture();assert.deepEqual(Object.keys(service.targets()).sort(),['a','b']);assert.equal(service.runnable(),true);
 const future=Date.now()+60000;
 service.state.series={a:{anime:store.favorites().a,episodes:[{id:'a1',number:'1',seen:true}],jobs:{},nextCheck:future},b:{anime:store.history().b.anime,episodes:[{id:'b1',number:'1',seen:true},{id:'b2',number:'2'},{id:'b3',number:'3'}],jobs:{},nextCheck:future}};
 const prepared=[];service.prepare=async(id,_series,ep)=>{prepared.push([id,ep.number]);};await service.run();assert.deepEqual(prepared,[['b','3']]);
 service.state.series.b.episodes[2].seen=true;await service.run();assert.equal(prepared.length,1);
 store.hiddenFromContinue.set({b:true});assert.deepEqual(Object.keys(service.targets()),['a']);
});
test('Prefetch warms AniSkip without an audio decoder or downloading video',async()=>{
 const {service,store}=prefetchFixture(),anime=store.favorites().a,episode={id:'a2',number:'2'};
 service.state.series.a={anime,episodes:[episode],jobs:{},nextCheck:Date.now()+60000};service.detector.supported=()=>false;
 service.aniskip.context=()=>({mal:12,number:2,duration:0,key:'a'});let warmed=0;service.aniskip.fetchTimes=async()=>{warmed++;};service.api.source=()=>{throw Error('Video should not be downloaded');};
 await service.prepare('a',service.state.series.a,episode,new AbortController().signal);
 assert.equal(warmed,1);assert.equal(service.state.series.a.jobs['2'].state,'ready');assert.ok(service.state.series.a.jobs['2'].skipsCheckedAt);
});
function remoteFixture(){
 const document={activeElement:null,addEventListener(){},getElementById:()=>({contains:()=>true}),querySelector:()=>null};
 class Element{
  constructor(x,y,width=150,height=55,row=null){this.rect={left:x,top:y,right:x+width,bottom:y+height,width,height};this.row=row;}
  getBoundingClientRect(){return this.rect;}
  focus(){document.activeElement=this;}
  scrollIntoView(){this.scrolled=true;}
  blur(){document.activeElement=null;}
  hasAttribute(name){return name==='data-tv-input'&&this.tvInput===true;}
  closest(selector){return selector==='[data-focus-row],.card-row'?this.row:selector==='.card-row'?this.strip||null:null;}
  matches(){return false;}
  getAttribute(){return null;}
 }
 class Input extends Element{}
 class TextArea extends Element{}
 const {RemoteService}=load('src/app/core/remote.service.ts',{document,window:{innerHeight:1080,innerWidth:1920},HTMLElement:Element,HTMLInputElement:Input,HTMLTextAreaElement:TextArea,HTMLSelectElement:class{}});
 const remote=new RemoteService({setKeys(){}});let items=[];
 remote.focusables=()=>items;
 return {remote,document,Element,Input,TextArea,setItems:value=>items=value};
}
test('Recent episode remote navigation moves down to its own details and back up',()=>{
 const {remote,document,Element,setItems}=remoteFixture(),cover=new Element(0,100,210,330),details=new Element(0,500,210,42),nextStrip=new Element(0,460,210,30);
 const card={querySelector:selector=>selector==='.anime-card'?cover:selector==='.recent-detail-button'?details:null};
 for(const button of [cover,details]){const original=button.closest.bind(button);button.closest=selector=>selector==='.recent-episode-card'?card:original(selector);}
 setItems([cover,details,nextStrip]);cover.focus();remote.move('down');assert.equal(document.activeElement,details);
 remote.move('up');assert.equal(document.activeElement,cover);
});
test('Up returns from filters to the wide search field',()=>{
 const {remote,document,Input,Element,setItems}=remoteFixture();
 const search=new Input(0,0,1100),submit=new Element(1120,0),filter=new Element(0,110);
 setItems([search,submit,filter]);filter.focus();remote.move('up');assert.equal(document.activeElement,search);
});
test('Right and Left follow the filter row',()=>{
 const {remote,document,Element,setItems}=remoteFixture();
 const row={contains:el=>el.row===row},audio=new Element(0,100,200,80,row),type=new Element(220,100,200,55,row),result=new Element(20,200);
 setItems([audio,type,result]);audio.focus();remote.move('right');assert.equal(document.activeElement,type);
 remote.move('left');assert.equal(document.activeElement,audio);
});
test('Horizontal strips return to offscreen cards before the sidebar and reveal them',()=>{
 const {remote,document,Element,setItems}=remoteFixture();
 const strip={contains:el=>el.row===strip,getBoundingClientRect:()=>({left:300,right:900})};
 const menu=new Element(0,100,150,80),first=new Element(80,100,180,80,strip),second=new Element(300,100,180,80,strip),third=new Element(520,100,180,80,strip);
 first.strip=second.strip=third.strip=strip;setItems([menu,first,second,third]);third.focus();
 remote.move('left');assert.equal(document.activeElement,second);
 remote.move('left');assert.equal(document.activeElement,first);assert.equal(first.scrolled,true);
 remote.move('left');assert.equal(document.activeElement,menu);
 remote.move('right');assert.equal(document.activeElement,first);
});
test('Horizontal navigation in a settings grid chooses the control physically to the right',()=>{
 const {remote,document,Element,setItems}=remoteFixture();
 const row={contains:el=>el.row===row},excludeGenres=new Element(0,100,220,60,row),below=new Element(0,280,220,60,row),exploreAnime=new Element(400,120,220,60,row);
 setItems([excludeGenres,below,exploreAnime]);excludeGenres.focus();remote.move('right');assert.equal(document.activeElement,exploreAnime);
 remote.move('left');assert.equal(document.activeElement,excludeGenres);
});
test('MAL input releases Down/Up while Left stays available to the caret',()=>{
 const {remote,document,Input,Element,setItems}=remoteFixture();
 const client=new Input(0,0,1000),redirect=new Input(0,100,1000),save=new Element(0,200);
 setItems([client,redirect,save]);client.focus();
 const press=key=>{let prevented=false;remote.onKey({key,preventDefault(){prevented=true;},stopPropagation(){}});return prevented;};
 assert.equal(press('ArrowLeft'),false);assert.equal(document.activeElement,client);
 assert.equal(press('ArrowDown'),true);assert.equal(document.activeElement,redirect);
 press('ArrowDown');assert.equal(document.activeElement,save);
 press('ArrowUp');assert.equal(document.activeElement,redirect);
});
test('Return closes filter options before navigating away',()=>{
 const {remote,document}=remoteFixture();let closed=false,back=false;
 document.querySelector=selector=>selector==='[data-filter-close]'?{click(){closed=true;}}:null;
 remote.configure({player:()=>false,playerActive:()=>false,back(){back=true;}});
 remote.onKey({keyCode:10009,preventDefault(){},stopPropagation(){}});
 assert.equal(closed,true);assert.equal(back,false);
});
test('Return dismisses a dialog text field before cancelling the dialog',()=>{
 const {remote,document,Input}=remoteFixture();let cancelled=false;
 const input=new Input(0,0);input.tvInput=true;input.readOnly=false;input.focus();
 document.querySelector=selector=>selector==='[data-tv-dialog]'?{querySelector:()=>({click(){cancelled=true;}})}:null;
 const event={keyCode:10009,preventDefault(){},stopPropagation(){}};
 remote.onKey(event);assert.equal(input.readOnly,true);assert.equal(document.activeElement,input);assert.equal(cancelled,false);
 remote.onKey(event);assert.equal(cancelled,true);
});
test('Profile dialog reveals content above and below its focusable controls',()=>{
 const {remote,document,Element,setItems}=remoteFixture(),positions=[];
 const overlay={scrollHeight:3000,scrollTo:options=>positions.push(options.top)};
 const button=new Element(100,100),closest=button.closest.bind(button);
 button.closest=selector=>selector==='app-profiles'?{}:selector==='.profiles-overlay'?overlay:closest(selector);
 setItems([button]);button.focus();remote.move('up');remote.move('down');
 assert.deepEqual(positions,[0,3000]);assert.equal(document.activeElement,button);
});
test('SUB pages contain only SUB, keep order and exact totals, and reuse scanned pages',async()=>{
 const {CatalogService}=load('src/app/core/catalog.service.ts');
 const service=new CatalogService({read:(_key,fallback)=>fallback});
 service.domain.set('https://legacy.example');
 const records=Array.from({length:100},(_,id)=>({id:id+1,slug:'anime',dub:id%3===0?1:0}));
 const original=service.catalog.bind(service);let requests=0;
 service.catalog=async(filters={},offset=0,force=false)=>{
  if(filters.dubbed===0)return original(filters,offset,force);
  requests++;const all=filters.dubbed===1?records.filter(a=>a.dub===1):records;
  return {records:all.slice(offset,offset+30),tot:all.length};
 };
 const expected=records.filter(a=>a.dub===0);
 const first=await service.catalog({dubbed:0,genres:[51,21]},0);
 const second=await service.catalog({dubbed:0,genres:[51,21]},30);
 assert.equal(first.tot,expected.length);assert.equal(second.tot,expected.length);
 assert.deepEqual(Array.from(first.records,a=>a.id),expected.slice(0,30).map(a=>a.id));
 assert.deepEqual(Array.from(second.records,a=>a.id),expected.slice(30,60).map(a=>a.id));
 const before=requests;await service.catalog({dubbed:0,genres:[51,21]},0);assert.equal(requests,before);
});
test('Attack on Titan specials map each AniList entry to its verified combined provider episode',async()=>{
 const {AnimeWorldService}=load('src/app/core/animeworld.service.ts');const service=new AnimeWorldService();
 const candidate={id:'aw:test',awSlug:'verified',title:'Attack',dub:0};
 service.search=async()=>[candidate];service.page=async()=>({mal_id:51535,anilist_id:146984,episodes:[{id:'one',number:'1',token:'first'},{id:'two',number:'2',token:'second'}]});
 for(const [id,token,malNumber] of [[146984,'first',1],[162314,'second',2]]){const result=await service.match({id,anilist_id:id,title:'Attack'});assert.equal(result.matches.length,1);assert.equal(result.matches[0].count,1);assert.equal(result.matches[0].episodes[0].number,'1');assert.equal(result.matches[0].episodes[0].token,token);assert.equal(result.matches[0].episodes[0].malNumber,malNumber);assert.equal(result.matches[0].anime.mal_id,51535);}
 service.page=async()=>({mal_id:123,anilist_id:146984,episodes:[{id:'two',number:'2',token:'wrong'}]});assert.equal((await service.match({id:162314,anilist_id:162314,title:'Attack'})).matches.length,0);
});
test('AnimeWorld title match retains the verified external IDs exposed by its page',async()=>{
 const {AnimeWorldService}=load('src/app/core/animeworld.service.ts');const service=new AnimeWorldService();
 service.search=async()=>[{id:'aw:test',awSlug:'test',title:'Anime Test',dub:0}];service.page=async()=>({mal_id:25,anilist_id:42,episodes:[{id:'one',number:'1'}]});
 const result=await service.match({id:12,title:'Anime Test'});assert.equal(result.matches[0].anime.mal_id,25);assert.equal(result.matches[0].anime.anilist_id,42);
});
test('A split special uses the combined MAL episode number for progress',()=>{
 const values=new Map(),localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};const {StorageService}=load('src/app/core/storage.service.ts',{localStorage});const storage=new StorageService(),anime={id:2,mal_id:51535},first={id:'one',number:'1',malNumber:1},second={id:'two',number:'1',malNumber:2};
 storage.markSeen(anime,first);assert.equal(storage.isSeen(anime,second),false);storage.markSeen(anime,second);assert.equal(storage.isSeen(anime,second),true);assert.equal(storage.watchEvents()['mal:51535:2'].number,'2');
});
test('AnimeWorld status reflects startup check, request failure and recovery',async()=>{
 let fail=false;
 const {AnimeWorldService}=load('src/app/core/animeworld.service.ts',{AbortController,fetch:async()=>{
  if(fail)throw Error('Network unavailable');
  return {ok:true,url:'https://www.animeworld.ac/',text:async()=>'<title>AnimeWorld</title>'};
 }});
 const service=new AnimeWorldService();
 assert.equal(service.connectionStatus(),'unchecked');assert.equal(service.online(),false);
 const check=service.checkConnection();assert.equal(service.connectionStatus(),'checking');
 assert.equal(await check,true);assert.equal(service.online(),true);assert.equal(service.connectionStatus(),'online');
 fail=true;await assert.rejects(service.request('/search?keyword=test'));
 assert.equal(service.online(),false);assert.equal(service.connectionStatus(),'offline');assert.match(service.connectionError(),/Network unavailable/);
 fail=false;assert.equal(await service.checkConnection(),true);assert.equal(service.online(),true);assert.equal(service.connectionError(),'');
});
test('AnimeWorld challenge and unrecognized page are not healthy',async()=>{
 let body='<title>Just a moment</title>';
 const {AnimeWorldService}=load('src/app/core/animeworld.service.ts',{AbortController,fetch:async()=>({ok:true,url:'https://www.animeworld.ac/',text:async()=>body})});
 const service=new AnimeWorldService();assert.equal(await service.checkConnection(),false);assert.equal(service.online(),false);
 body='<title>Unrelated page</title>';assert.equal(await service.checkConnection(),false);assert.equal(service.connectionStatus(),'offline');
});
test('TV inputs navigate without a keyboard and enter editing only on OK',()=>{
 const {remote,document,Input,Element,setItems}=remoteFixture();
 const input=new Input(0,100,1000),button=new Element(0,220);input.tvInput=true;input.readOnly=true;
 setItems([input,button]);remote.focus(input);assert.equal(input.readOnly,true);
 const press=key=>remote.onKey({key,preventDefault(){},stopPropagation(){}});
 press('ArrowDown');assert.equal(document.activeElement,button);assert.equal(input.readOnly,true);
 press('ArrowUp');assert.equal(document.activeElement,input);assert.equal(input.readOnly,true);
 press('Enter');assert.equal(input.readOnly,false);
 press('Escape');assert.equal(input.readOnly,true);assert.equal(document.activeElement,input);
 press('ArrowDown');assert.equal(document.activeElement,button);
});
test('Focusing an already visible control does not scroll away the top spacing',()=>{
 const {remote,Element}=remoteFixture();const visible=new Element(400,250);
 remote.focus(visible);assert.equal(visible.scrolled,undefined);
 const below=new Element(400,1100);remote.focus(below);assert.equal(below.scrolled,true);
});
test('Catalog sends genre objects and provider values, including multiple genres',async()=>{
 const {CatalogService}=load('src/app/core/catalog.service.ts');
 const service=new CatalogService({read:(_key,fallback)=>fallback});service.domain.set('https://legacy.example');service.csrf='test';
 service.genres.set([{id:51,name:'Action'},{id:21,name:'Adventure'}]);let sent;
 service.request=async(_path,_method,payload)=>{sent=payload;return JSON.stringify({records:[],tot:0});};
 await service.catalog({genres:[51,21],type:'TV',status:'Terminato',order:'Popolarità'},0);
 assert.deepEqual(JSON.parse(JSON.stringify(sent.genres)),[{id:51,name:'Action'},{id:21,name:'Adventure'}]);
 assert.equal(sent.type,'TV');assert.equal(sent.status,'Terminato');assert.equal(sent.order,'Popolarità');
 await service.catalog({genres:[]},0);assert.equal(sent.genres,false);
});
test('AnimeUnity migrates old official domains and normalizes the new catalog and audio versions',async()=>{
 const {CatalogService}=load('src/app/core/catalog.service.ts');const writes=[];
 const service=new CatalogService({read:()=> 'https://www.animeunity.co',write:(key,value)=>{writes.push([key,value]);return true;}});
 assert.equal(service.domain(),'https://animeunity.cx');assert.deepEqual(writes,[['domain','https://animeunity.cx']]);
 const row={id:12,slug:'one-piece',title:'One Piece',year:1999,season:'fall',type:'tv',default_status:'ongoing',score:'9.19',images:{poster:'https://img.example/poster',banner:'https://img.example/banner'},variants:[{language:'ita',episodes_count:946,status:'ongoing'},{language:'jpn',episodes_count:1180,status:'ongoing'}],genres:[{id:1,name:'Action'}]};
 const paths=[];service.request=async path=>{paths.push(path);return JSON.stringify({total:1,last_page:1,data:[row]});};
 const sub=await service.catalog({title:'One Piece',dubbed:0,year:1999,genres:[1]},0),dub=await service.catalog({dubbed:1},0);
 assert.equal(sub.records[0].id,12);assert.equal(sub.records[0].unityId,12);assert.equal(sub.records[0].dub,0);assert.equal(sub.records[0].season,'Autunno');assert.equal(sub.records[0].episodes_count,1180);
 assert.equal(dub.records[0].id,'12-dub');assert.equal(dub.records[0].dub,1);assert.equal(dub.records[0].episodes_count,946);
 assert.match(paths[0],/query=One\+Piece/);assert.match(paths[0],/language=jpn/);assert.match(paths[0],/year_from=1999/);assert.match(paths[0],/genres%5B%5D=1/);
 const alternate=await service.version(sub.records[0],1);assert.equal(alternate.id,'12-dub');
});
test('AnimeUnity new episode updates and detail use API when HTML cannot be read',async()=>{
 const {CatalogService}=load('src/app/core/catalog.service.ts');const service=new CatalogService({read:(_key,fallback)=>fallback});
 const row={id:12,slug:'one-piece',title:'One Piece',variants:[{language:'jpn',episodes_count:2},{language:'ita',episodes_count:1}],images:{}};
 service.request=async path=>{if(path.startsWith('/api/home/'))return JSON.stringify({last_page:2,data:[{id:101,language:'ita',is_hidden:false,episode:{number:'2',anime:row}},{id:102,language:'jpn',is_hidden:true,episode:{number:'2',anime:row}}]});if(path.startsWith('/anime/'))throw Error('CORS');if(path.startsWith('/api/anime/'))return JSON.stringify({total:2,episodes:[{id:1,number:'1',videos:[{language:'jpn'},{language:'ita'}]},{id:2,number:'2',videos:[{language:'jpn'}]}]});throw Error(path);};
 const recent=await service.recentPage(2);assert.equal(recent.lastPage,2);assert.equal(recent.records.length,1);assert.equal(recent.records[0].id,'12-dub');assert.equal(recent.records[0].lastEpisode,'2');assert.equal(recent.records[0].lastEpisodeDate,undefined);
 const details=await service.detail(recent.records[0]);assert.equal(details.anime.unityId,12);assert.equal(details.episodes[0].public,1);assert.equal(details.episodes[1].public,0);
});
test('AnimeUnity separates the planned episode total and series status from available dubbed episodes',()=>{
 const {unityAnime}=load('src/app/core/unity-modern.ts');const anime=unityAnime({id:42,slug:'test',title:'Test',total_episodes:12,default_status:'ongoing',variants:[{language:'ita',status:'completed',episodes_count:8}]},'ita');
 assert.equal(anime.status,'In Corso');assert.equal(anime.totalEpisodes,12);assert.equal(anime.episodes_count,8);
});
test('AnimeUnity verifies and saves a redirected modern domain and keeps using its API',async()=>{
 const memory=new Map(),calls=[];const store={read:(key,fallback)=>memory.get(key)??fallback,write:(key,value)=>{memory.set(key,value);return true;}};
 const response=(url,data,status=200)=>({ok:status===200,status,url,headers:{get:()=>null},text:async()=>JSON.stringify(data)});
 const {CatalogService}=load('src/app/core/catalog.service.ts',{AbortController,fetch:async url=>{calls.push(url);return response(url.replace('animeunity.cx','animeunity.cv'),{data:[],total:0});}});
 const service=new CatalogService(store);await service.session();
 assert.equal(service.domain(),'https://animeunity.cv');assert.equal(memory.get('domain'),'https://animeunity.cv');assert.match(service.domainNotice(),/animeunity\.cv/);
 assert.equal(service.supportsAudioFiltering(),true);assert.ok(calls.some(url=>url.startsWith('https://animeunity.cv/api/archive')));
 const reloaded=new CatalogService(store);assert.equal(reloaded.domain(),'https://animeunity.cv');assert.equal(reloaded.supportsAudioFiltering(),true);
});
test('AnimeUnity validates a manually entered modern API and does not save invalid redirects',async()=>{
 const memory=new Map(),store={read:(key,fallback)=>memory.get(key)??fallback,write:(key,value)=>{memory.set(key,value);return true;}};let valid=true;
 const {CatalogService}=load('src/app/core/catalog.service.ts',{AbortController,fetch:async url=>({ok:valid,status:valid?200:404,url,headers:{get:()=>null},text:async()=>JSON.stringify({data:[],total:0})})});
 const service=new CatalogService(store);await service.setDomain('https://animeunity.cv');assert.equal(service.domain(),'https://animeunity.cv');assert.equal(service.supportsAudioFiltering(),true);
 valid=false;await assert.rejects(service.setDomain('https://bad.example'),/HTTP 404/);assert.equal(service.domain(),'https://animeunity.cv');assert.equal(memory.get('domain'),'https://animeunity.cv');
});
test('AnimeUnity rejects an incompatible redirect without replacing the saved domain',async()=>{
 const memory=new Map(),store={read:(key,fallback)=>memory.get(key)??fallback,write:(key,value)=>{memory.set(key,value);return true;}};
 const {CatalogService}=load('src/app/core/catalog.service.ts',{AbortController,fetch:async url=>({ok:true,status:200,url:url.replace('animeunity.cx','bad.example'),headers:{get:()=>null},text:async()=>'<html>unrelated site</html>'})});
 const service=new CatalogService(store);await assert.rejects(service.session(),/API AnimeUnity non riconosciuta/);assert.equal(service.domain(),'https://animeunity.cx');assert.equal(memory.has('domain'),false);
});
test('Saved AnimeUnity entries resolve the new series safely without changing the profile ID',async()=>{
 const {CatalogService}=load('src/app/core/catalog.service.ts');const service=new CatalogService({read:(_key,fallback)=>fallback});
 service.catalog=async()=>({records:[{id:12,unityId:12,slug:'new-one-piece',title:'One Piece',dub:0,unityLanguages:['ita','jpn']}],tot:1});
 service.request=async path=>{if(path.startsWith('/anime/'))throw Error('CORS');return JSON.stringify({total:1,episodes:[{id:1,number:'1',videos:[{language:'jpn'}]}]});};
 const detail=await service.detail({id:777,slug:'old-one-piece',title:'One Piece',dub:0});
 assert.equal(detail.anime.id,777);assert.equal(detail.anime.unityId,12);assert.equal(detail.anime.slug,'new-one-piece');
 service.catalog=async()=>({records:[{id:12,unityId:12,slug:'a',title:'One Piece'},{id:13,unityId:13,slug:'b',title:'One Piece'}],tot:2});
 await assert.rejects(service.detail({id:778,slug:'old',title:'One Piece'}),/non identificata/);
});
test('Catalog request failure clears health and subsequent success restores it',async()=>{
 let status=500;
 const {CatalogService}=load('src/app/core/catalog.service.ts',{AbortController,fetch:async()=>({ok:status===200,status,url:'https://www.animeunity.co/archivio',headers:{get:()=>null},text:async()=>'<html></html>'})});
 const service=new CatalogService({read:(_key,fallback)=>fallback});service.domain.set('https://www.animeunity.co');service.online.set(true);
 await assert.rejects(service.request('/archivio'),/500/);assert.equal(service.online(),false);
 status=200;await service.request('/archivio');assert.equal(service.online(),true);assert.equal(service.connectionError(),'');
});
test('MAL resume reopens the same authorization with matching registered redirect and PKCE',()=>{
 const {MalService}=load('src/app/core/mal.service.ts',{crypto:webcrypto,document:{addEventListener(){}}});
 const memory=new Map(),store={read:(key,fallback)=>memory.get(key)??fallback,write:(key,value)=>{memory.set(key,value);return true;}};
 let opened;const service=new MalService(store,{onAppControl(){},openExternal:url=>opened=url});
 service.configure('9d92b44c64ef2d9f06816d455931c150','aniplayer://mal/callback');
 const first=service.begin();assert.equal(opened,first);
 const url=new URL(first);assert.equal(url.searchParams.get('redirect_uri'),'aniplayer://mal/callback');
 assert.equal(url.searchParams.get('code_challenge'),memory.get('malOAuth').verifier);
 assert.equal(service.begin(true),first);
 assert.notEqual(service.begin(),first);
 assert.throws(()=>service.configure(service.clientId(),'aniplayer://mal/callback?extra=true'),/Redirect/);
});
test('MAL phone authorization keeps the verifier on TV and does not open its browser',async()=>{
 const {MalService}=load('src/app/core/mal.service.ts',{crypto:webcrypto,document:{addEventListener(){}}});
 const memory=new Map(),store={read:(key,fallback)=>memory.get(key)??fallback,write:(key,value)=>{memory.set(key,value);return true;}};
 let opened=0;const service=new MalService(store,{onAppControl(){},openExternal(){opened++;}});
 const url=service.begin(false,false),params=new URL(url).searchParams;
 assert.equal(opened,0);assert.equal(service.authorizationUrl(),url);
 assert.equal(params.get('code_challenge'),memory.get('malOAuth').verifier);
 assert.equal(params.get('state'),memory.get('malOAuth').state);
 assert.equal(params.has('code_verifier'),false);
 await assert.rejects(service.complete('aniplayer://mal/callback?code=test&state=wrong'),/Callback/);
 const oldState=params.get('state');service.begin(false,false);
 assert.notEqual(memory.get('malOAuth').state,oldState);assert.equal(opened,0);
});
test('Bundled QR encoder handles a complete MAL authorization URL',()=>{
 const context={document:{documentElement:{tagName:'html'}},navigator:{userAgent:'test'}};
 vm.runInNewContext(readFileSync('src/assets/vendor/qrcode.js','utf8'),context);
 const url='https://myanimelist.net/v1/oauth2/authorize?'+new URLSearchParams({response_type:'code',client_id:'a'.repeat(32),redirect_uri:'aniplayer://mal/callback',state:'b'.repeat(64),code_challenge:'c'.repeat(64),code_challenge_method:'plain'});
 const element={childNodes:[{offsetWidth:360,offsetHeight:360,style:{}}]};
 const code=new context.QRCode(element,{text:url,width:360,height:360,correctLevel:context.QRCode.CorrectLevel.M});
 assert.equal(code._oQRCode.dataList[0].data,url);
 assert.ok(code._oQRCode.getModuleCount()>21);
 assert.match(element.innerHTML,/<table/);assert.equal(element.title,url);
});
test('MAL manual loopback callback exchanges the code over HTTPS and completes the session',async()=>{
 const requests=[];
 const {MalService,MAL_MANUAL_REDIRECT}=load('src/app/core/mal.service.ts',{crypto:webcrypto,AbortController,document:{addEventListener(){}},fetch:async(url,options)=>{
  requests.push({url,options});
  assert.equal(new URL(url).protocol,'https:');
  const data=url.endsWith('/token')?{access_token:'test-access',refresh_token:'test-refresh',expires_in:3600}:{id:123,name:'test-user'};
  return {ok:true,json:async()=>data};
 }});
 const memory=new Map(),store={read:(key,fallback)=>memory.get(key)??fallback,write:(key,value)=>{memory.set(key,value);return true;}};
 const service=new MalService(store,{onAppControl(){},openExternal(){}});service.sync=async()=>{};
 service.configure(service.clientId(),MAL_MANUAL_REDIRECT);service.begin(false,false);
 const pending=memory.get('malOAuth');
 const callback=new URL(MAL_MANUAL_REDIRECT);callback.search=new URLSearchParams({code:'test-code',state:pending.state}).toString();
 await assert.rejects(service.complete(callback.href.replace(':8765',':8766')),/Callback/);
 await assert.rejects(service.complete(callback.href+'#fragment'),/Callback/);
 await assert.rejects(service.complete(callback.href+'&state='+pending.state),/Callback/);
 assert.equal(requests.length,0);
 await service.complete(callback.href);
 const payload=new URLSearchParams(requests[0].options.body);
 assert.equal(payload.get('redirect_uri'),MAL_MANUAL_REDIRECT);assert.equal(payload.get('code_verifier'),pending.verifier);assert.equal(payload.get('code'),'test-code');assert.equal(payload.has('client_secret'),false);
 assert.equal(service.connected,true);assert.equal(service.session().user.name,'test-user');assert.equal(memory.get('malOAuth'),null);assert.equal(service.authorizationUrl(),'');
});
test('MAL HTTP redirects are restricted to loopback',()=>{
 const {MalService}=load('src/app/core/mal.service.ts',{crypto:webcrypto,document:{addEventListener(){}}});
 const service=new MalService({read:(_key,fallback)=>fallback,write:()=>true},{onAppControl(){}});
 for(const redirect of ['http://localhost:8765/callback','http://127.0.0.1:8765/callback','http://[::1]:8765/callback'])assert.doesNotThrow(()=>service.configure(service.clientId(),redirect));
 for(const redirect of ['http://example.com/callback','http://127.0.0.1.example.com/callback','http://user@127.0.0.1:8765/callback'])assert.throws(()=>service.configure(service.clientId(),redirect),/Redirect/);
});
test('Callback paste accepts Markdown and escaped separators without changing code or state',()=>{
 const {parseMalCallback}=load('src/app/core/mal.service.ts');
 const plain='http://127.0.0.1:8765/callback?code=test-code&state=test-state';
 for(const value of [plain,'  '+plain+'  ','<'+plain+'>','[callback]('+plain+')',plain.replace('&state','&amp;state'),plain.replace('&state','\\&state')]){
  const parsed=parseMalCallback(value);assert.equal(parsed.searchParams.get('code'),'test-code');assert.equal(parsed.searchParams.get('state'),'test-state');
 }
 assert.throws(()=>parseMalCallback('not a callback'),/incolla/);
});
test('MAL reports the exact callback validation failure beside the completion control',async()=>{
 const {MalService,MAL_MANUAL_REDIRECT}=load('src/app/core/mal.service.ts',{crypto:webcrypto,document:{addEventListener(){}}});
 const memory=new Map(),store={read:(key,fallback)=>memory.get(key)??fallback,write:(key,value)=>{memory.set(key,value);return true;}};
 const service=new MalService(store,{onAppControl(){},openExternal(){}});
 service.configure(service.clientId(),MAL_MANUAL_REDIRECT);service.begin(false,false);
 await assert.rejects(service.complete(MAL_MANUAL_REDIRECT+'?code=test-code'),/manca state/);
 assert.equal(service.connecting(),false);assert.match(service.connectionError(),/manca state/);assert.equal(service.status(),service.connectionError());
 await assert.rejects(service.complete(MAL_MANUAL_REDIRECT+'?code=test-code&state=old-state'),/altra richiesta/);
 assert.match(service.connectionError(),/altra richiesta/);
 await assert.rejects(service.complete('aniplayer://mal/callback?code=test-code&state=test-state'),/indirizzo di ritorno diverso/);
 assert.equal(service.connectionError().includes('test-code'),false);
});
test('Long callback and scheme omitted by mobile copy keep their complete code and state',()=>{
 const {parseMalCallback}=load('src/app/core/mal.service.ts');
 const code='def50200'+'a'.repeat(6000),state='b'.repeat(64);
 const parsed=parseMalCallback('127.0.0.1:8765/callback?code='+code+'&state='+state);
 assert.equal(parsed.protocol,'http:');assert.equal(parsed.searchParams.get('code'),code);assert.equal(parsed.searchParams.get('state'),state);
});
test('Multiline callback field activates only with OK and releases focus with Down',()=>{
 const {remote,document,TextArea,Element,setItems}=remoteFixture();const field=new TextArea(0,100,1000,180),button=new Element(0,320);field.tvInput=true;field.readOnly=true;setItems([field,button]);remote.focus(field);
 const press=key=>remote.onKey({key,preventDefault(){},stopPropagation(){}});
 press('ArrowDown');assert.equal(document.activeElement,button);press('ArrowUp');assert.equal(document.activeElement,field);assert.equal(field.readOnly,true);
 press('Enter');assert.equal(field.readOnly,false);press('Escape');assert.equal(field.readOnly,true);
});
test('TV relay client receives callback from the PC and submits it without IME input',async()=>{
 const callback='http://127.0.0.1:8765/callback?code=test-code&state=test-state';
 let resolveDone;const done=new Promise(resolve=>resolveDone=resolve);let submitted;
 const {MalPhoneRelayService}=load('src/app/core/mal-phone-relay.service.ts',{AbortController,fetch:async(url)=>({ok:true,json:async()=>url.endsWith('/pair')?{phonePath:'/p/'+'a'.repeat(48),pollPath:'/result/'+'b'.repeat(48)}:{callback}})});
 const service=new MalPhoneRelayService({begin:()=> 'https://myanimelist.net/v1/oauth2/authorize?state=test-state',complete:async value=>{submitted=value;resolveDone();},connectionError:()=>''});
 service.address.set('http://192.168.1.10:8766');await service.start();await done;assert.equal(submitted,callback);service.stop();
 service.address.set('http://example.com:8766');await assert.rejects(service.start(),/indirizzo HTTP locale/);
});
function malFixture(initial={}){
 const memory=new Map(Object.entries(initial)),store={read:(key,fallback)=>memory.has(key)?memory.get(key):fallback,write:(key,value)=>{memory.set(key,value);return true;},watchEvents:()=>null};
 const {MalService}=load('src/app/core/mal.service.ts',{crypto:webcrypto,document:{addEventListener(){}}});
 return {service:new MalService(store,{onAppControl(){},openExternal(){}}),store,memory};
}
const testSession=()=>({accessToken:'test-access',refreshToken:'test-refresh',expiresAt:Date.now()+3600000,clientId:'a'.repeat(32),redirectUri:'http://127.0.0.1:8765/callback',user:{id:7,name:'test-user'}});
test('Importing 641 titles after login handles a null outbox and keeps the linked session',async()=>{
 const {service,memory}=malFixture();
 service.begin(false,false);const pending=memory.get('malOAuth');
 service.request=async url=>url.endsWith('/token')?{access_token:'test-access',refresh_token:'test-refresh',expires_in:3600}:url.endsWith('/users/@me')?{id:7,name:'test-user'}:{data:Array.from({length:641},(_,i)=>({node:{id:i+1,num_episodes:12},list_status:{num_episodes_watched:3,status:'watching'}})),paging:{}};
 await service.complete(pending.redirectUri+'?code=test-code&state='+pending.state);
 assert.equal(service.connected,true);assert.equal(Object.keys(service.entries()).length,641);assert.equal(memory.get('malOutbox'),null);assert.equal(service.connectionError(),'');
});
test('Null and legacy outboxes support watching/completed updates and paused writes',async()=>{
 const {service,memory}=malFixture({malSession:testSession(),malOutbox:null});let watched=0,total=12;const writes=[];
 service.auth=async(_path,options)=>{if(options?.method==='PUT'){writes.push(new URLSearchParams(options.body));return {};}return {num_episodes:total,my_list_status:{num_episodes_watched:watched,status:'watching'}};};
 service.queue({mal_id:12},{number:'1'});await service.flush();assert.equal(writes.length,1);assert.equal(writes[0].get('status'),'watching');assert.equal(writes[0].get('num_watched_episodes'),'1');
 watched=11;memory.set('malOutbox',{accountId:7,events:{'12:12':{malId:12,number:12}}});await service.flush();assert.equal(writes[1].get('status'),'completed');
 service.setAutoUpdate(false);service.queue({mal_id:12},{number:'13'});await service.flush();assert.equal(writes.length,2);assert.equal(Object.keys(memory.get('malOutbox')).length,0);
});
test('A legacy queue belonging to a different account never writes to MAL',async()=>{
 const {service}=malFixture({malSession:testSession(),malOutbox:{accountId:99,events:{'12:1':{malId:12,number:1}}}});service.auth=async()=>{throw Error('Must not request');};await service.flush();
});
test('Episodes queued while a MAL update is in flight are sent without losing progress',async()=>{
 const {service,memory}=malFixture({malSession:testSession(),malOutbox:null});let resume,first=true,remote=0;const sent=[];
 service.auth=async(_path,options)=>{
  if(options?.method==='PUT'){const form=new URLSearchParams(options.body);remote=Number(form.get('num_watched_episodes'));sent.push(remote);return {};}
  if(first){first=false;await new Promise(resolve=>resume=resolve);}
  return {num_episodes:12,my_list_status:{num_episodes_watched:remote,status:'watching'}};
 };
 service.queue({mal_id:12},{number:'1'});service.queue({mal_id:12},{number:'2'});resume();await service.flush();
 assert.deepEqual(sent,[1,2]);assert.equal(Object.keys(memory.get('malOutbox')).length,0);
});
test('Public username import paginates with client ID only and marks watched episodes without login',async()=>{
 const requests=[],memory=new Map(),store={read:(key,fallback)=>memory.has(key)?memory.get(key):fallback,write:(key,value)=>{memory.set(key,value);return true;}};
 const {MalPublicService}=load('src/app/core/mal-public.service.ts',{AbortController,fetch:async(url,init)=>{
  requests.push({url,init});const second=new URL(url).searchParams.get('offset')==='1000';
  return {ok:true,status:200,json:async()=>({data:[{node:{id:second?20:10,num_episodes:12},list_status:{num_episodes_watched:second?12:3,status:second?'completed':'watching'}}],paging:second?{}:{next:'https://api.myanimelist.net/v2/users/test-user/animelist?offset=1000'}})};
 }},{'./mal.service':{MAL_PUBLIC_CLIENT_ID:'public-client-id'}});
 const service=new MalPublicService(store);await service.importUsername('test-user');
 assert.equal(service.count,2);assert.equal(service.username(),'test-user');assert.equal(service.isSeen({mal_id:10},{number:'3'}),true);assert.equal(service.isSeen({mal_id:10},{number:'4'}),false);
 for(const {init} of requests){assert.equal(init.headers['X-MAL-CLIENT-ID'],'public-client-id');assert.equal(init.headers.Authorization,undefined);assert.equal(init.method,undefined);}
 assert.equal(memory.has('malSession'),false);assert.equal(memory.has('malOutbox'),false);
 service.clear();assert.equal(service.isSeen({mal_id:10},{number:'3'}),false);
});
test('Public import failure preserves previous watched data and is independent of account disconnect',async()=>{
 const saved={username:'old-user',entries:{10:{watched:5}},syncedAt:123};
 const {service:account,store,memory}=malFixture({malSession:testSession(),malPublicData:saved});
 const {MalPublicService}=load('src/app/core/mal-public.service.ts',{AbortController,fetch:async()=>({ok:false,status:403})},{'./mal.service':{MAL_PUBLIC_CLIENT_ID:'public-client-id'}});
 const service=new MalPublicService(store);await service.importUsername('private-user');assert.match(service.error(),/pubblica/);assert.equal(service.username(),'old-user');assert.equal(service.isSeen({mal_id:10},{number:'5'}),true);
 account.disconnect();assert.equal(memory.get('malPublicData'),saved);assert.equal(service.isSeen({mal_id:10},{number:'5'}),true);
 const {LibraryService}=load('src/app/core/library.service.ts');const library=new LibraryService({isSeen:()=>false},account,service);assert.equal(library.isSeen({mal_id:10},{number:'5'}),true);
});
test('Disconnect persists remembered access and blocks every automatic MAL operation',async()=>{
 const {service,store,memory}=malFixture({malSession:testSession(),malData:{entries:{10:{watched:3}}}});let calls=0;
 service.request=async()=>{calls++;throw Error('Unexpected request');};service.disconnect();
 assert.equal(service.connected,false);assert.equal(service.rememberedUser,'test-user');assert.ok(memory.get('malSession').refreshToken);
 service.queue({mal_id:10},{number:'4'});await service.flush();await service.sync();await service.syncIfOld();assert.equal(calls,0);
 const {MalService}=load('src/app/core/mal.service.ts',{document:{addEventListener(){}}});const restarted=new MalService(store,{onAppControl(){}});
 assert.equal(restarted.connected,false);assert.equal(restarted.rememberedUser,'test-user');assert.equal(restarted.entries()['10'].watched,3);
});
test('Reconnect renews expired remembered access without OAuth and preserves paused preference',async()=>{
 const expired={...testSession(),expiresAt:0};const {service,memory}=malFixture({malSession:expired,malDisconnected:true,malAutoUpdate:false});let refreshed=0,opened=0;
 service.tv.openExternal=()=>{opened++;};service.token=async payload=>{refreshed++;assert.equal(payload.grant_type,'refresh_token');return {access_token:'renewed-access',refresh_token:'renewed-refresh',expires_in:3600};};
 service.request=async(url,options)=>{assert.equal(options.headers.Authorization,'Bearer renewed-access');return url.endsWith('/users/@me')?{id:7,name:'test-user'}:{data:[],paging:{}};};
 await service.reconnect();assert.equal(refreshed,1);assert.equal(opened,0);assert.equal(service.connected,true);assert.equal(service.autoUpdate(),false);assert.equal(memory.get('malDisconnected'),false);assert.equal(memory.get('malSession').refreshToken,'renewed-refresh');
});
test('Revoked remembered authorization stays disconnected and explicitly requests reauthorization',async()=>{
 const {service,memory}=malFixture({malSession:{...testSession(),expiresAt:0},malDisconnected:true});
 service.token=async()=>{const error=Error('invalid_grant');error.status=400;throw error;};
 await assert.rejects(service.reconnect());assert.equal(service.connected,false);assert.equal(service.rememberedUser,'test-user');assert.ok(memory.get('malSession'));assert.match(service.connectionError(),/Autorizza di nuovo/);
});
test('Clearing downloaded data retains access and does not repopulate from an in-flight sync',async()=>{
 const {service,memory}=malFixture({malSession:testSession(),malData:{entries:{10:{watched:3}}},history:{keep:true}});let finish;
 service.auth=async()=>new Promise(resolve=>finish=resolve);const sync=service.sync();service.clearDownloaded();finish({data:[{node:{id:20},list_status:{num_episodes_watched:4}}],paging:{}});await sync;
 assert.equal(Object.keys(service.entries()).length,0);assert.equal(memory.get('malData'),null);assert.equal(service.connected,true);assert.equal(service.rememberedUser,'test-user');assert.equal(memory.get('history').keep,true);
 service.request=async()=>{throw Error('Cache must stay empty until an explicit refresh');};await service.syncIfOld();
});
test('Clearing pending updates prevents an in-flight read from sending the discarded update',async()=>{
 const {service,memory}=malFixture({malSession:testSession(),malOutbox:{10:[1]}});let finish,writes=0;
 service.auth=async(_path,options)=>{if(options?.method==='PUT'){writes++;return {};}return new Promise(resolve=>finish=resolve);};
 const flush=service.flush();service.clearPendingUpdates();finish({num_episodes:12,my_list_status:{num_episodes_watched:0}});await flush;
 assert.equal(writes,0);assert.equal(Object.keys(memory.get('malOutbox')).length,0);
});
test('Forget account removes remembered tokens and a late reconnect cannot restore them',async()=>{
 const {service,memory}=malFixture({malSession:testSession(),malDisconnected:true,malOutbox:{10:[1]},malPublicData:{username:'kept-public'}});let finish;
 service.request=async()=>new Promise(resolve=>finish=resolve);const reconnect=service.reconnect();service.forgetAccount();finish({id:7,name:'test-user'});await reconnect;
 assert.equal(service.connected,false);assert.equal(service.rememberedUser,'');assert.equal(memory.get('malSession'),null);assert.equal(memory.get('malData'),null);assert.equal(Object.keys(memory.get('malOutbox')).length,0);assert.equal(memory.get('malPublicData').username,'kept-public');
});
test('Public download cleanup retains username and can be reversed with a fresh import',async()=>{
 const {store,memory}=malFixture({malPublicData:{username:'test-user',entries:{10:{watched:3}},syncedAt:123}});
 const {MalPublicService}=load('src/app/core/mal-public.service.ts',{AbortController,fetch:async()=>({ok:true,status:200,json:async()=>({data:[{node:{id:20},list_status:{num_episodes_watched:2}}],paging:{}})})},{'./mal.service':{MAL_PUBLIC_CLIENT_ID:'test-client'}});
 const service=new MalPublicService(store);service.clearDownloaded();assert.equal(service.username(),'test-user');assert.equal(service.count,0);assert.equal(memory.get('malPublicData').username,'test-user');
 await service.importUsername(service.username());assert.equal(service.count,1);assert.equal(service.isSeen({mal_id:20},{number:'2'}),true);
});
test('Dashboard totals use watched episodes, known durations and assigned ratings only',()=>{
 const {parseMalEntry,summarizeMal,filterMalRows}=load('src/app/core/mal-library.ts');
 const make=(id,title,watched,total,status,score,duration,genres)=>({id,title,...parseMalEntry({node:{id,title,num_episodes:total,average_episode_duration:duration,genres:genres.map(name=>({name})),media_type:'tv',alternative_titles:{en:'Alias '+id}},list_status:{num_episodes_watched:watched,status,score}})});
 const rows=[make(1,'Série A',3,12,'watching',8,1200,['Action','Fantasy']),make(2,'B',12,12,'completed',0,1800,['Fantasy']),make(3,'C',0,24,'plan_to_watch',10,1440,['Comedy'])];
 const stats=summarizeMal(rows);assert.equal(stats.started,2);assert.equal(stats.episodes,15);assert.equal(stats.hours,7);assert.equal(stats.averageScore,8);assert.equal(stats.completed,1);assert.equal(stats.genres[0].name,'Fantasy');assert.equal(stats.genres[0].count,2);
 const filters={query:'',status:'',type:'',genres:[],watch:'all',order:'title'};
 assert.deepEqual(Array.from(filterMalRows(rows,{...filters,genres:['Action','Fantasy']}),r=>r.id),[1]);
 assert.deepEqual(Array.from(filterMalRows(rows,{...filters,query:'serie a'}),r=>r.id),[1]);
 assert.deepEqual(Array.from(filterMalRows(rows,{...filters,query:'alias 2'}),r=>r.id),[2]);
 assert.deepEqual(Array.from(filterMalRows(rows,{...filters,watch:'never'}),r=>r.id),[3]);
});
test('Library availability and profile selection never merge different MAL accounts',()=>{
 const {service:mal,store}=malFixture({malSession:testSession(),malData:{entries:{10:{watched:5,total:12,status:'watching'}}}});let publicName='other-user';
 const publicMal={username:()=>publicName,entries:()=>({20:{watched:2,total:10,status:'watching'}}),loading:()=>false};store.history=()=>({});store.watchEvents=()=>({'a':{malId:10,animeId:99,number:'3'},'b':{malId:10,animeId:99,number:'7'}});
 const {MalLibraryService}=load('src/app/core/mal-library.service.ts');const library=new MalLibraryService(mal,publicMal,store);
 assert.equal(library.available(),true);assert.deepEqual(Array.from(library.rows(),r=>r.id),[10]);assert.equal(library.progress({id:99,mal_id:10,episodes_count:12}).watched,6);
 library.preferred.set('public');assert.deepEqual(Array.from(library.rows(),r=>r.id),[20]);assert.equal(library.username(),'other-user');
 mal.disconnect();assert.equal(library.available(),true);publicName='';assert.equal(library.available(),false);
});
test('Watch and exploration filters compose across catalog pages without skipping matches',async()=>{
 const records=Array.from({length:120},(_,i)=>({id:i+1,title:'Anime '+(i+1)}));let calls=0;
 const catalog={domain:()=> 'https://catalog.test',genres:()=>[]};const ordered={page:async(_filters,offset)=>{calls++;return {records:records.slice(offset,offset+30),tot:records.length};}};
 const library={progressKey:()=> 'profile',progress:anime=>({watched:anime.id%2===0?1:0,remaining:3})};
 const exploration={fingerprint:()=> 'explored',matches:anime=>anime.id%3!==0};
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');const service=new CatalogProgressService(catalog,library,ordered,exploration);
 const filters={watch:'never',explored:'never'};const first=await service.page(filters,0),next=await service.page(filters,30);
 const expected=records.filter(a=>a.id%2!==0&&a.id%3!==0).map(a=>a.id);
 assert.deepEqual([...Array.from(first.records,a=>a.id),...Array.from(next.records,a=>a.id)],expected);assert.equal(first.exact,true);assert.equal(next.hasMore,false);assert.equal(calls,4);
});

test('Minimum score filters all catalog pages while preserving order and excluding unrated titles',async()=>{
 const rows=Array.from({length:120},(_,i)=>({id:i+1,score:i%4===0?'8.50':i%4===1?'7.99':i%4===2?null:'9.0'}));
 const catalog={domain:()=> 'test'},ordered={page:async(_f,offset)=>({records:rows.slice(offset,offset+30),tot:rows.length})};
 const library={progressKey:()=>'',progress:a=>({watched:a.id%3===0?1:0,remaining:2})},exploration={fingerprint:()=>'',matches:()=>true};
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');const service=new CatalogProgressService(catalog,library,ordered,exploration),filters={minScore:8,watch:'never'};
 const first=await service.page(filters,0),next=await service.page(filters,30);
 const expected=rows.filter(a=>Number(a.score)>=8&&a.id%3!==0).map(a=>a.id);
 assert.deepEqual([...Array.from(first.records,a=>a.id),...Array.from(next.records,a=>a.id)],expected);assert.equal(next.exact,true);
});

test('Minimum score applies to latest episodes and explored titles, including absent or invalid ratings',async()=>{
 const rows=[{id:1,score:'8.5',title:'A'},{id:2,score:'7.99',title:'B'},{id:3,score:null,title:'C'},{id:4,score:'9.1',title:'D'},{id:5,score:11,title:'E'}];
 const catalog={domain:()=> 'test',recentPage:async()=>({records:rows,lastPage:1})};
 const library={progressKey:()=>'',progress:()=>({watched:0,remaining:2})},exploration={fingerprint:()=>'',matches:()=>true,recent:()=>rows.map(anime=>({anime}))};
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');const service=new CatalogProgressService(catalog,library,{},exploration);
 for(const filters of [{order:'episode_desc',minScore:8},{explored:'like',minScore:8}]){const result=await service.page(filters,0);assert.deepEqual(Array.from(result.records,a=>a.id),[1,4]);}
 const all=await service.page({order:'episode_desc'},0);assert.equal(all.records.length,5);
});

test('Latest episode ordering deduplicates series across pages and composes audio, watch and genre filters',async()=>{
 const rows=Array.from({length:76},(_,i)=>({id:i+1,slug:'anime-'+(i+1),title:'Anime '+(i+1),dub:i%2,type:'TV',lastEpisodeDate:'2026-11-01'}));
 const updates=[...rows.slice(0,30),...rows.slice(0,5),...rows.slice(30)];
 let genreCalls=0;
 const catalog={domain:()=> 'test',recentPage:async page=>({records:updates.slice((page-1)*30,page*30),lastPage:Math.ceil(updates.length/30)}),catalog:async f=>{genreCalls++;const row=rows.find(a=>a.title===f.title);return {records:row&&row.id%3===0?[row]:[],tot:row&&row.id%3===0?1:0};}};
 const library={progressKey:()=>'',progress:a=>({watched:a.id%4===0?1:0,remaining:12})};
 const exploration={fingerprint:()=>'',matches:(a,f)=>!f||f==='all'||f==='never'&&a.id%5!==0};
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');const service=new CatalogProgressService(catalog,library,{},exploration);
 const first=await service.page({order:'episode_desc'},0),second=await service.page({order:'episode_desc'},30);
 assert.deepEqual([...Array.from(first.records,a=>a.id),...Array.from(second.records,a=>a.id)],rows.slice(0,60).map(a=>a.id));
 const filtered=await service.page({order:'episode_desc',dubbed:0,watch:'never',explored:'never',genres:[7]},0);
 assert.deepEqual(Array.from(filtered.records,a=>a.id),rows.filter(a=>a.dub===0&&a.id%4!==0&&a.id%5!==0&&a.id%3===0).map(a=>a.id));
 assert.equal(filtered.exact,true);assert.ok(genreCalls>0);
});

test('Latest episode search retries a failed genre lookup without skipping the provider page',async()=>{
 const rows=[{id:1,slug:'a',title:'A',dub:0},{id:2,slug:'b',title:'B',dub:0}];let fail=true;
 const catalog={domain:()=> 'test',recentPage:async()=>({records:rows,lastPage:1}),catalog:async f=>{if(f.title==='B'&&fail){fail=false;throw Error('network');}return {records:rows.filter(a=>a.title===f.title),tot:1};}};
 const library={progressKey:()=>'',progress:()=>({watched:0,remaining:1})},exploration={fingerprint:()=>'',matches:()=>true};
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');const service=new CatalogProgressService(catalog,library,{},exploration),filters={order:'episode_desc',genres:[1]};
 await assert.rejects(service.page(filters,0),/network/);const result=await service.page(filters,0);assert.deepEqual(Array.from(result.records,a=>a.id),[1,2]);
});

test('Latest episode genre filtering handles entries without the primary title',async()=>{
 const rows=[{id:1,slug:'a',title:null,title_eng:'English title'},{id:2,slug:'b',title:null}];
 const catalog={domain:()=> 'test',recentPage:async()=>({records:rows,lastPage:1}),catalog:async f=>({records:f.title==='English title'?[rows[0]]:[],tot:1}),detail:async a=>({anime:{...a,genres:[{id:7}]}})};
 const library={progressKey:()=>'',progress:()=>({watched:0,remaining:0})},exploration={fingerprint:()=>'',matches:()=>true};
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');const service=new CatalogProgressService(catalog,library,{},exploration);
 const result=await service.page({order:'episode_desc',genres:[7]},0);assert.deepEqual(Array.from(result.records,a=>a.id),[1,2]);
});

test('Provider episode updates preserve publication date and exclude hidden or undated episodes',()=>{
 const {CatalogService}=load('src/app/core/catalog.service.ts');const service=new CatalogService({read:(_key,fallback)=>fallback});
 const data={last_page:2,data:[{id:301,number:3,created_at:'2026-11-11 19:02:21',public:1,hidden:0,anime:{id:1,slug:'one'}},{number:2,created_at:'2026-11-10 10:00:00',public:1,hidden:1,anime:{id:2,slug:'hidden'}},{number:1,public:1,anime:{id:3,slug:'undated'}}]};
 const result=service.episodeUpdates({querySelector:()=>({getAttribute:()=>JSON.stringify(data)})});
 assert.equal(result.lastPage,2);assert.equal(result.records.length,1);assert.equal(result.records[0].lastEpisode,'3');assert.equal(result.records[0].lastEpisodeId,301);assert.equal(result.records[0].lastEpisodeDate,'2026-11-11 19:02:21');
});
test('Discovery feedback persists, unifies audio variants and filters liked records locally',async()=>{
 const memory=new Map(),store={read:(key,fallback)=>memory.get(key)??fallback,write:(key,value)=>{memory.set(key,value);return true;}};
 const {ExplorationService}=load('src/app/core/exploration.service.ts');const exploration=new ExplorationService(store);
 exploration.mark({id:1,mal_id:100,title:'One',type:'TV'},'like');exploration.mark({id:2,mal_id:200,title:'Two',type:'Movie'},'dislike');exploration.mark({id:3,mal_id:100,title:'One DUB',dub:1});
 assert.equal(exploration.stats().total,2);assert.equal(exploration.stats().liked,1);assert.equal(exploration.matches({id:1,mal_id:100},'never'),false);assert.equal(new ExplorationService(store).stats().disliked,1);
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');const service=new CatalogProgressService({domain:()=> 'test'}, {progress:()=>({watched:0,remaining:12})},{page:async()=>{throw Error('No network required');}},exploration);
 const result=await service.page({explored:'like',watch:'never'},0);assert.equal(result.records.length,1);assert.equal(result.records[0].mal_id,100);assert.equal(result.exact,true);
});
function orderCatalogFixture(){
 const records=Array.from({length:90},(_,i)=>({id:i+1,title:'Anime '+String(i+1).padStart(3,'0'),date:i<45?'2026':'2025',season:i%2?'Autunno':'Inverno',dub:i%3===0?1:0}));
 return {records,catalog:{domain:()=> 'test',oldestYear:()=>2025,catalog:async(filters,offset=0)=>{const filtered=records.filter(a=>(!filters.year||Number(a.date)===Number(filters.year))&&(filters.dubbed!==1||a.dub===1));return {records:filtered.slice(offset,offset+30),tot:filtered.length};}}};
}
test('Random SUB catalog uses the new provider language filter without subtracting overlapping DUB titles',async()=>{
 const {CatalogOrderService}=load('src/app/core/catalog-order.service.ts');const calls=[];
 const rows=Array.from({length:35},(_,i)=>({id:i+1,title:'Anime '+i,dub:0}));
 const catalog={domain:()=> 'https://animeunity.cx',supportsAudioFiltering:()=>true,catalog:async(filters,offset)=>{calls.push({...filters});return {records:rows.slice(offset,offset+30),tot:rows.length};}};
 const result=await new CatalogOrderService(catalog).page({order:'random',dubbed:0,randomSeed:3},0);
 assert.equal(result.records.length,30);assert.equal(result.tot,35);assert.ok(calls.every(call=>call.dubbed===0));
});
test('Random catalog ordering is stable across pages, reproducible and reshuffles with a new seed',async()=>{
 const {CatalogOrderService}=load('src/app/core/catalog-order.service.ts');const {catalog}=orderCatalogFixture();const service=new CatalogOrderService(catalog),filters={order:'random',randomSeed:42};
 const first=await service.page(filters,0),second=await service.page(filters,30);const ids=[...Array.from(first.records,a=>a.id),...Array.from(second.records,a=>a.id)];assert.equal(new Set(ids).size,60);
 const repeat=await new CatalogOrderService(catalog).page(filters,0);assert.deepEqual(Array.from(repeat.records,a=>a.id),Array.from(first.records,a=>a.id));
 const changed=await service.page({...filters,randomSeed:43},0);assert.notDeepEqual(Array.from(changed.records,a=>a.id),Array.from(first.records,a=>a.id));
 const sub=await service.page({...filters,dubbed:0},0);assert.equal(sub.tot,60);assert.ok(sub.records.every(a=>a.dub===0));
});
test('Release ordering sorts globally by year and season, not only the current backend page',async()=>{
 const {CatalogOrderService,releaseValue}=load('src/app/core/catalog-order.service.ts');const {catalog}=orderCatalogFixture();const service=new CatalogOrderService(catalog);
 const first=await service.page({order:'release_desc'},0),second=await service.page({order:'release_desc'},30);const values=[...first.records,...second.records].map(releaseValue);assert.ok(values.every((n,i)=>!i||values[i-1]>=n));
 const oldest=await service.page({order:'release_asc'},0);assert.ok(oldest.records.every(a=>a.date==='2025'));assert.equal(oldest.records[0].season,'Inverno');
});
test('Retrying a failed random batch does not skip titles',async()=>{
 const {CatalogOrderService}=load('src/app/core/catalog-order.service.ts');const {catalog}=orderCatalogFixture();const original=catalog.catalog;let calls=0;
 catalog.catalog=async(...args)=>{calls++;if(calls===3)throw Error('Temporary provider failure');return original(...args);};
 const service=new CatalogOrderService(catalog),filters={order:'random',randomSeed:17};await assert.rejects(service.page(filters,0),/Temporary/);
 const retry=await service.page(filters,0),expected=await new CatalogOrderService({...catalog,catalog:original}).page(filters,0);
 assert.deepEqual(Array.from(retry.records,a=>a.id),Array.from(expected.records,a=>a.id));
});
test('Personal list release sort uses MAL dates and puts unavailable dates last',()=>{
 const {filterMalRows}=load('src/app/core/mal-library.ts');const rows=[{id:1,title:'Old',watched:1,total:12,status:'watching',score:0,anime:{release:'2010-05-01'}},{id:2,title:'New',watched:1,total:12,status:'watching',score:0,anime:{release:'2026-10-01'}},{id:3,title:'Unknown',watched:1,total:12,status:'watching',score:0}];
 const filters={query:'',status:'',type:'',genres:[],watch:'all',order:'release_desc'};
 assert.deepEqual(Array.from(filterMalRows(rows,filters),r=>r.id),[2,1,3]);assert.deepEqual(Array.from(filterMalRows(rows,{...filters,order:'release_asc'}),r=>r.id),[1,2,3]);
});

test('Watch coverage survives resume and completes before end without crediting a seek',()=>{
 const {WatchProgress}=load('src/app/core/watch-progress.ts');let tracker=new WatchProgress();
 for(let p=0;p<=800;p+=5)tracker.sample(p,1200,true,p*1000+1);
 assert.equal(tracker.complete(800),false);assert.equal(tracker.watched(),800);
 tracker=new WatchProgress(tracker.snapshot());
 for(let p=800;p<=1080;p+=5)tracker.sample(p,1200,true,p*1000+1);
 assert.equal(tracker.complete(1080),true);assert.equal(tracker.watched(),1080);
 const seek=new WatchProgress();seek.sample(0,1200,true,1);seek.sample(1100,1200,true,1001);assert.equal(seek.complete(1100),false);assert.equal(seek.watched(),0);
 tracker.interrupt();tracker.sample(1100,1200,true,2000000);assert.equal(tracker.complete(1100),false);
});
test('Exploration preference deletion preserves viewed status and undo restores the original record',()=>{
 const {ExplorationService}=load('src/app/core/exploration.service.ts');let persisted={};const service=new ExplorationService({read:()=>({}),write:(k,v)=>{persisted=v;return true;}});
 const anime={id:1,mal_id:10};service.mark(anime,'like');const before=service.get(anime);service.resetFeedback(anime);assert.equal(service.get(anime).feedback,'neutral');assert.equal(service.get(anime).viewedAt,before.viewedAt);service.restore(anime,before);assert.equal(service.get(anime).feedback,'like');service.clearFeedback('like');assert.equal(service.stats().total,1);assert.equal(service.stats().liked,0);service.restore(anime,undefined);assert.equal(Object.keys(persisted).length,0);
});

test('Manual MAL seen changes raise and lower progress even with automatic updates paused',async()=>{
 const {service}=malFixture({malSession:testSession(),malAutoUpdate:false});let remote=4;const writes=[];
 service.auth=async(path,init)=>{if(init?.method==='PUT'){const body=new URLSearchParams(init.body);remote=Number(body.get('num_watched_episodes'));writes.push([remote,body.get('status')]);return {};}return {num_episodes:12,my_list_status:{num_episodes_watched:remote,status:'watching',score:7}};};
 assert.equal(await service.setEpisodeSeen({id:1,mal_id:10},{id:2,number:8},true),8);
 assert.equal(await service.setEpisodeSeen({id:1,mal_id:10},{id:2,number:5},false),4);
 assert.deepEqual(writes,[[8,'watching'],[4,'watching']]);assert.equal(service.entries()[10].watched,4);
});


test('Release order recovers omitted seasons via paginated season filters before sorting a year',async()=>{
 const {CatalogOrderService,releaseValue}=load('src/app/core/catalog-order.service.ts');
 const rows=Array.from({length:72},(_,i)=>({id:i+1,title:String(i).padStart(3,'0'),date:'2026'}));
 const seasons=['Inverno','Primavera','Estate','Autunno'];
 const catalog={domain:()=> 'test',oldestYear:()=>2026,catalog:async(f,offset=0)=>{const records=rows.filter(a=>(!f.year||f.year===2026)&&(!f.season||seasons[Math.floor((a.id-1)/36)*3]===f.season));return {records:records.slice(offset,offset+30),tot:records.length};}};
 const service=new CatalogOrderService(catalog);const first=await service.page({order:'release_desc'},0),second=await service.page({order:'release_desc'},30);
 assert.equal(first.records[0].id,72);assert.ok(first.records.every(a=>a.season==='Autunno'));assert.equal(second.records[6].season,'Inverno');
 assert.ok(releaseValue({date:'2026-10-22'})>releaseValue({date:'2026-10-01'}));
 assert.ok(releaseValue({date:'2026-10-01'})>releaseValue({date:'2026',season:'Primavera'}));
});

test('Sidebar preferences persist order and visibility while settings cannot be hidden',()=>{
 const {SidebarService,normalizeSidebar}=load('src/app/core/sidebar.service.ts');let settings={};const store={settings:()=>settings,setSetting:(key,value)=>{settings={...settings,[key]:value};}};
 const service=new SidebarService(store);assert.ok(service.items().findIndex(item=>item.id==='favorites')<service.items().findIndex(item=>item.id==='explore'));service.toggle('history');service.move('explore',-1);assert.equal(service.items()[2].id,'explore');assert.equal(service.items().find(item=>item.id==='history').visible,false);
 const reloaded=new SidebarService(store);assert.equal(reloaded.items()[2].id,'explore');assert.equal(reloaded.items().find(item=>item.id==='history').visible,false);reloaded.toggle('settings');assert.equal(reloaded.items().find(item=>item.id==='settings').visible,true);
 const valid=normalizeSidebar({order:['history','history','invalid'],hidden:['settings','invalid','home']});assert.equal(valid.order.length,7);assert.equal(valid.order[0],'history');assert.deepEqual(Array.from(valid.hidden),['home']);
 service.reset();assert.equal(service.items()[0].id,'home');assert.ok(service.items().every(item=>item.visible));
});

test('Release dates fetch matches only requested MAL IDs, preserves audio variants and caches across reloads',async()=>{
 let saved={},calls=0;
 const {ReleaseDatesService}=load('src/app/core/release-dates.service.ts',{AbortController,fetch:async(url,init)=>{calls++;assert.equal(url,'https://graphql.anilist.co');assert.deepEqual(JSON.parse(init.body).variables.ids,[10,20]);assert.equal(init.headers.Authorization,undefined);return {ok:true,json:async()=>({data:{Page:{media:[{idMal:10,startDate:{year:2026,month:10,day:25}},{idMal:20,startDate:{year:2026,month:10,day:1}},{idMal:99,startDate:{year:2026,month:10,day:31}}]}}})};}});
 const store={read:()=>saved,write:(key,value)=>{saved=value;return true;}};
 const rows=[{id:1,mal_id:10,date:'2026'},{id:2,mal_id:20,date:'2026'},{id:3,mal_id:10,date:'2026'}];
 const result=await new ReleaseDatesService(store).enrich(rows);assert.equal(result[0].releaseDate,'2026-10-25');assert.equal(result[2].releaseDate,'2026-10-25');assert.equal(saved[99],undefined);assert.equal(rows[0].releaseDate,undefined);
 await new ReleaseDatesService(store).enrich(rows);assert.equal(calls,1);
 const {compareRelease}=load('src/app/core/catalog-order.service.ts');assert.equal([...result].sort((a,b)=>compareRelease(a,b,true))[0].releaseDate,'2026-10-25');
});
test('Complete release dates override alphabetical title order across catalog pages',async()=>{
 const {CatalogOrderService}=load('src/app/core/catalog-order.service.ts');const rows=Array.from({length:65},(_,i)=>({id:i+1,mal_id:i+1,title:'Anime '+String(i).padStart(3,'0'),date:'2026',season:'Autunno'}));
 const catalog={domain:()=> 'test',oldestYear:()=>2026,catalog:async(f,offset=0)=>{const all=!f.year||f.year===2026?rows:[];return {records:all.slice(offset,offset+30),tot:all.length};}};
 const dates={enrich:async records=>records.map(a=>({...a,releaseDate:'2026-'+String(8+Math.floor((a.id-1)/28)).padStart(2,'0')+'-'+String((a.id-1)%28+1).padStart(2,'0')}))};
 const service=new CatalogOrderService(catalog,dates);const first=await service.page({order:'release_desc'},0),second=await service.page({order:'release_desc'},30);assert.equal(first.records[0].id,65);assert.equal(second.records[0].id,35);assert.equal(first.tot,65);
 const asc=await service.page({order:'release_asc'},0);assert.equal(asc.records[0].id,1);
});
test('Release metadata outage keeps catalog records and does not persist a false date',async()=>{
 const {ReleaseDatesService}=load('src/app/core/release-dates.service.ts',{AbortController,fetch:async()=>{throw Error('offline');}});let cache={};const service=new ReleaseDatesService({read:()=>cache,write:(k,v)=>{cache=v;return true;}});const result=await service.enrich([{id:1,mal_id:10,date:'2026'}]);assert.equal(result.length,1);assert.equal(result[0].releaseDate,undefined);assert.equal(Object.keys(cache).length,0);
});

test('Back returns every screen to Home, and Home asks to exit',()=>{
 const {NavigationService}=load('src/app/core/navigation.service.ts');const nav=new NavigationService();
 const source=readFileSync('src/app/core/app-facade.service.ts','utf8');const method=source.slice(source.indexOf(' back(){'),source.indexOf(' cancelExit(){'));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const context={exports:{},document:{activeElement:null,querySelector:()=>null},setTimeout:()=>0};vm.runInNewContext(js,context);
 const fixture=new context.exports.Fixture();let prompt=false;fixture.nav=nav;fixture.playback={state:()=>({opened:false})};fixture.exitPrompt=Object.assign(()=>prompt,{set:value=>prompt=value});fixture.remote={focus(){}};
 for(const name of ['catalog','explore','my-anime','favorites','history','settings','detail','related','mal','diagnostics']){nav.open(name);fixture.back();assert.equal(nav.route().name,'home');assert.equal(prompt,false);}
 fixture.back();assert.equal(prompt,true);nav.back();assert.equal(nav.route().name,'home');
});
test('Confirmed TV exit calls the current Tizen application only',()=>{
 let exits=0;const {TizenService}=load('src/app/core/tizen.service.ts',{window:{tizen:{},addEventListener(){}},navigator:{onLine:true},tizen:{application:{getCurrentApplication:()=>({exit(){exits++;}})}}});assert.equal(new TizenService().exitApp(),true);assert.equal(exits,1);
 const browser=load('src/app/core/tizen.service.ts',{window:{addEventListener(){}},navigator:{onLine:true}});assert.equal(new browser.TizenService().exitApp(),false);
});

function nextEpisodeFixture(){
 const document={activeElement:null};class Element{}const {PlaybackService}=load('src/app/core/playback.service.ts',{document,AbortController,HTMLElement:Element});const saved=[];
 const local={history:()=>({}),settings:()=>({autonext:false}),watchCoverage:Object.assign(()=>({}),{set(){}}),watchKey:()=> 'mal:10:1',write(){},progress:(...args)=>saved.push(args)};
 const player=new PlaybackService({},local,{},{},{},{queue(){}},{});player.detail={anime:{id:10,mal_id:10},episodes:[{id:1,number:'1'},{id:2,number:'2',public:1}]};player.episode=player.detail.episodes[0];player.state.set({opened:true,playing:true,buffering:false,error:'',position:0,duration:1440,title:'Test',episode:1});return {player,saved,document};
}
test('Next episode prompt appears near end only for an available next episode, including when autoplay is off',()=>{
 const {player}=nextEpisodeFixture();assert.equal(player.showNextEpisode,false);player.state.update(s=>({...s,position:1296}));assert.equal(player.showNextEpisode,true);
 player.state.update(s=>({...s,buffering:true}));assert.equal(player.showNextEpisode,false);player.state.update(s=>({...s,buffering:false,duration:120,position:107}));assert.equal(player.showNextEpisode,false);player.state.update(s=>({...s,position:108}));assert.equal(player.showNextEpisode,true);
 player.detail.episodes[1].public=0;assert.equal(player.showNextEpisode,false);player.detail.episodes.pop();assert.equal(player.nextEpisode,null);assert.equal(player.showNextEpisode,false);
});
test('Next episode saves current progress before opening the next and OK works with hidden controls',async()=>{
 const {player,saved,document}=nextEpisodeFixture();player.state.update(s=>({...s,position:1300}));player.controls.set(false);let opened;
 player.open=async(detail,episode)=>{assert.equal(saved.length,1);opened=episode;};document.activeElement={getAttribute:()=> 'player-next-episode'};
 assert.equal(player.handleKey({key:'Enter',keyCode:13,repeat:false}),true);await Promise.resolve();assert.equal(opened.number,'2');assert.equal(saved[0][2],1300);
});

test('Next season resolves an unambiguous sequel and prefers the current audio',async()=>{
 let edges=[{relationType:'SEQUEL',node:{id:200,idMal:300,type:'ANIME',format:'TV',status:'FINISHED',title:{romaji:'Sequel Season 2'}}}],payload;
 const fetch=async(_url,options)=>{payload=JSON.parse(options.body);return {ok:true,json:async()=>({data:{Media:{id:100,idMal:101,status:'FINISHED',episodes:12,relations:{edges}}}})};};
 const {NextSeasonService}=load('src/app/core/next-season.service.ts',{fetch,AbortController});
 const anime={id:55,anilist_id:200,mal_id:300,slug:'sequel'},episode={id:'one',number:'1',public:1};
 const sub={anime:{...anime,awSlug:'sequel-sub',dub:0},episodes:[episode],related:[],count:1},dub={...sub,anime:{...sub.anime,awSlug:'sequel-dub',dub:1}};
 let versions=[sub,dub];const catalog={detail:async()=>({anime,episodes:[],related:[],count:0}),catalog:async({title})=>({records:title==='Sequel'?[anime]:[],tot:title==='Sequel'?1:0})};
 const world={match:async()=>({matches:versions}),page:async()=>({mal_id:300,anilist_id:200})};
 const service=new NextSeasonService({origin:()=> 'https://graphql.anilist.co'},catalog,world);
 const current={anime:{id:1,anilist_id:100,mal_id:101,dub:1},episodes:[],related:[anime],count:12};
 let next=await service.resolve(current,{id:12,number:'12'});assert.equal(next.detail.anime.awSlug,'sequel-dub');assert.equal(next.episode.number,'1');
 versions=[sub];next=await service.resolve(current,{id:12,number:'12'});assert.equal(next.detail.anime.awSlug,'sequel-sub');
 next=await service.resolve({...current,related:[]},{id:12,number:'12'});assert.equal(next.detail.anime.awSlug,'sequel-sub');
 next=await service.resolve({...current,anime:{...current.anime,anilist_id:undefined}},{id:12,number:'12'});assert.equal(next.detail.anime.awSlug,'sequel-sub');assert.match(payload.query,/Media\(idMal:\$mal/);assert.deepEqual(payload.variables,{mal:101});
 assert.equal(await service.resolve(current,{id:11,number:'11'}),null);
 const previous={id:44,anilist_id:99,mal_id:98,slug:'previous'};edges=[...edges,{relationType:'PREQUEL',node:{id:99,idMal:98,type:'ANIME',format:'TV',status:'FINISHED'}}];const adjacent=await service.adjacent({...current,related:[previous,anime]});assert.equal(adjacent.previous.id,44);assert.equal(adjacent.next.id,55);edges=edges.slice(0,1);
 versions=[{...sub,episodes:[{id:'two',number:'2',public:1}]}];assert.equal(await service.resolve(current,{id:12,number:'12'}),null);
 versions=[sub];world.page=async()=>({mal_id:999,anilist_id:200});assert.equal(await service.resolve(current,{id:12,number:'12'}),null);
 edges=[...edges,...edges];assert.equal(await service.resolve(current,{id:12,number:'12'}),null);
 edges=[{relationType:'SEQUEL',node:{id:201,type:'ANIME',format:'MOVIE',status:'FINISHED'}}];assert.equal(await service.resolve(current,{id:12,number:'12'}),null);
});

test('New catalog sequel identity is accepted only after AnimeWorld confirms it',async()=>{
 const {NextSeasonService}=load('src/app/core/next-season.service.ts');const node={id:200,idMal:300,title:{romaji:'Sequel Season 2'}},candidate={id:55,unityId:55,slug:'sequel',title:'Sequel Season 2'};
 const catalog={supportsAudioFiltering:()=>true,catalog:async()=>({records:[candidate],tot:1})};let verified={mal_id:300,anilist_id:200};
 const world={match:async()=>({matches:[{anime:{awSlug:'verified'}}]}),page:async()=>verified};
 const service=new NextSeasonService({},catalog,world),current={anime:{id:1,title:'Prequel'},related:[]};
 const found=await service.catalogRecord(current,node);assert.equal(found.id,55);assert.equal(found.mal_id,300);
 verified={mal_id:999,anilist_id:201};assert.equal(await service.catalogRecord(current,node),null);
});

test('Player season number follows an unambiguous TV prequel chain',async()=>{
 const link=(relationType,id,format='TV')=>({relationType,node:{id,type:'ANIME',format}});
 const entries={1:[link('SEQUEL',2)],2:[link('PREQUEL',1),link('SEQUEL',3)],3:[link('PREQUEL',2)]};
 const fetch=async(_url,options)=>{const id=JSON.parse(options.body).variables.id;return {ok:true,json:async()=>({data:{Media:{id,format:'TV',relations:{edges:entries[id]||[]}}}})};};
 const {NextSeasonService}=load('src/app/core/next-season.service.ts',{fetch,AbortController});
 const service=new NextSeasonService({origin:()=> 'https://graphql.anilist.co'},{},{});
 assert.equal(await service.seasonNumber({id:1,anilist_id:1}),1);
 assert.equal(await service.seasonNumber({id:3,anilist_id:3}),3);
 assert.equal(await service.seasonNumber({id:4,anilist_id:4}),null);
 entries[3].push(link('PREQUEL',1));assert.equal(await service.seasonNumber({id:3,anilist_id:3}),null);
 entries[3]=[link('PREQUEL',2,'MOVIE')];assert.equal(await service.seasonNumber({id:3,anilist_id:3}),null);
 entries[3]=[link('PREQUEL',2)];entries[1]=[link('PREQUEL',3)];assert.equal(await service.seasonNumber({id:3,anilist_id:3}),null);
});

test('Player advances to the first episode of a verified next season',async()=>{
 const {player,saved}=nextEpisodeFixture();player.episode=player.detail.episodes[1];
 const nextDetail={anime:{id:20,title:'Stagione 2',dub:0},episodes:[{id:21,number:'1',public:1}],related:[],count:1};
 player.nextSeason.set({detail:nextDetail,episode:nextDetail.episodes[0],versions:[nextDetail]});
 assert.equal(player.isNextSeason,true);assert.equal(player.nextEpisode.number,'1');
 let changed=null;player.onSeasonChanged=detail=>changed=detail;player.open=async(detail,episode,options)=>{player.detail=detail;assert.equal(episode.number,'1');assert.equal(options.versions[0],nextDetail);};
 await player.next();assert.equal(saved.length,1);assert.equal(changed,nextDetail);
});

test('Changing season asks first and cancelling resumes the current episode',()=>{
 const {player,document}=nextEpisodeFixture();player.episode=player.detail.episodes[1];document.querySelector=()=>null;player.remote={focus(){}};
 const detail={anime:{id:20,title:'Stagione 2'},episodes:[{id:21,number:'1'}],related:[],count:1};player.nextSeason.set({detail,episode:detail.episodes[0],versions:[detail]});
 let pauses=0,resumes=0,changes=0;player.pause=()=>{pauses++;player.state.update(state=>({...state,playing:false}));};player.toggle=()=>{resumes++;player.state.update(state=>({...state,playing:true}));};player.next=async()=>{changes++;};
 player.requestNext();assert.equal(pauses,1);assert.equal(changes,0);assert.equal(player.selectMenu(),'season-confirm');player.cancelNextSeason();assert.equal(resumes,1);assert.equal(player.selectMenu(),null);
 player.requestNext();player.confirmNextSeason();assert.equal(changes,1);assert.equal(player.selectMenu(),null);
});

test('Removing a series from continue watching keeps favorites and watched episodes',()=>{
 const memory=new Map(),localStorage={getItem:key=>memory.get(key)??null,setItem:(key,value)=>memory.set(key,value)};const {StorageService}=load('src/app/core/storage.service.ts',{localStorage});const storage=new StorageService();
 const anime={id:10,mal_id:100},episode={id:20,number:'1'};storage.toggleFavorite(anime);storage.progress(anime,episode,300,1000,true);storage.removeFromHistory(anime);
 assert.equal(Object.keys(storage.history()).length,0);assert.equal(storage.isFavorite(anime),true);assert.equal(storage.isSeen(anime,episode),true);
});

test('paused history does not persist watch coverage while keeping completion and MAL updates',()=>{
 const {player,saved}=nextEpisodeFixture(),writes=[];let queued=0;
 player.local.settings=()=>({historyEnabled:false});player.local.write=(key,value)=>writes.push([key,value]);player.mal.queue=()=>queued++;
 player.state.update(state=>({...state,position:1400}));player.save(true);
 assert.equal(writes.some(([key])=>key==='watchCoverage'),false);assert.equal(saved.length,1);assert.equal(saved[0][4],true);assert.equal(queued,1);
});

test('Resume finds history across matching identifiers and chooses the next available unseen episode',()=>{
 const {findHistory,resumeEpisode}=load('src/app/core/resume-episode.ts');
 const anime={id:'aw:series',mal_id:12,dub:0},episodes=[{id:'one',number:'1'},{id:'two',number:'2'},{id:'three',number:'3',public:0},{id:'four',number:'4'}],detail={anime,episodes};
 const history={'catalog-id':{anime:{id:'catalog-id',mal_id:12,dub:0},episode:episodes[1],position:40,duration:100,completed:false,updated:1}};
 assert.equal(findHistory(anime,history),history['catalog-id']);assert.equal(resumeEpisode(detail,history,()=>false),episodes[1]);
 history['catalog-id'].completed=true;assert.equal(resumeEpisode(detail,history,ep=>Number(ep.number)<=2),episodes[3]);
 assert.equal(resumeEpisode(detail,history,()=>true),null);
 assert.equal(findHistory({...anime,dub:1},history),undefined);
});
test('Recent episode playback selects the exact public episode in the requested audio edition',()=>{
 const {selectRecentEpisode}=load('src/app/core/recent-episode.ts');
 const sub={anime:{id:1,dub:0},episodes:[{id:'s9',number:'9'},{id:'s10',number:'10'}]},dub={anime:{id:1,dub:1},episodes:[{id:'d9',number:'9'},{id:'d10',number:'10',public:0}]};
 assert.equal(selectRecentEpisode({id:1,dub:0,lastEpisode:'10'},[dub,sub]).episode.id,'s10');
 assert.equal(selectRecentEpisode({id:1,dub:1,lastEpisode:'10'},[dub,sub]),null);
 assert.equal(selectRecentEpisode({id:1,dub:1,lastEpisode:'9'},[sub]),null);
});

test('AniSkip ending accepts compatible unambiguous ED only and shares the opening request',async()=>{
 let calls=0;const memory={};const {IntroService}=load('src/app/core/intro.service.ts',{AbortController,fetch:async url=>{calls++;assert.match(url,/types%5B%5D=op&types%5B%5D=ed/);return {ok:true,status:200,json:async()=>({found:true,results:[{skipType:'op',episodeLength:1440,interval:{startTime:60,endTime:150}},{skipType:'ed',episodeLength:1440,interval:{startTime:1250,endTime:1340}}]})};}});
 const service=new IntroService({read:(key,fallback)=>memory[key]??fallback,write:(key,value)=>{memory[key]=value;return true;}}),ctx={mal:10,number:1,duration:1440,key:'test'};
 const [opening,ending]=await Promise.all([service.load(ctx),service.loadEnding(ctx)]);assert.equal(calls,1);assert.equal(opening.interval.start,60);assert.equal(ending.start,1250);assert.equal(ending.source,'aniskip');
 service.fetchTimes=async()=>[{skipType:'ed',episodeLength:1500,interval:{startTime:1250,endTime:1340}}];assert.equal(await service.loadEnding(ctx),null);
 service.fetchTimes=async()=>[{skipType:'ed',episodeLength:1440,interval:{startTime:1250,endTime:1340}},{skipType:'ed',episodeLength:1440,interval:{startTime:1300,endTime:1390}}];assert.equal(await service.loadEnding(ctx),null);
 service.fetchTimes=async()=>[{skipType:'ed',episodeLength:1440,interval:{startTime:60,endTime:150}}];assert.equal(await service.loadEnding(ctx),null);
 service.fetchTimes=async()=>{throw Error('Offline');};assert.equal(await service.loadEnding(ctx),null);
});
test('Verified ending controls next prompt timing and still requires 75 percent actual coverage to mark seen',()=>{
 const {player}=nextEpisodeFixture();player.ending.set({start:1250,end:1340,source:'aniskip'});player.state.update(s=>({...s,position:1249}));assert.equal(player.showNextEpisode,false);player.state.update(s=>({...s,position:1250}));assert.equal(player.showNextEpisode,false);assert.equal(player.activeSkip.kind,'ending');player.state.update(s=>({...s,position:1340}));assert.equal(player.showNextEpisode,true);assert.equal(player.activeSkip,null);
 const {WatchProgress}=load('src/app/core/watch-progress.ts');const progress=new WatchProgress();for(let p=0;p<=1250;p+=5)progress.sample(p,1440,true,p*1000+1);assert.equal(progress.complete(1250),false);assert.equal(progress.complete(1250,1250),true);
 const skipped=new WatchProgress();skipped.sample(1240,1440,true,1);skipped.sample(1250,1440,true,10001);assert.equal(skipped.complete(1250,1250),false);
 player.ending.set(null);player.state.update(s=>({...s,position:1250}));assert.equal(player.showNextEpisode,false);
});

test('Audio-confirmed opening shifts AniSkip ending by the same offset and rejects mixed versions',async()=>{
 const {IntroService}=load('src/app/core/intro.service.ts');const service=new IntroService({read:()=>({}),write:()=>true});const ctx={mal:10,number:1,duration:1470,key:'test'};
 const op={skipType:'op',episodeLength:1440,interval:{startTime:60,endTime:150}},ed={skipType:'ed',episodeLength:1440,interval:{startTime:1250,endTime:1340}};
 service.fetchTimes=async()=>[op,ed];assert.equal(await service.loadEnding(ctx),null);
 const shifted=await service.loadEnding(ctx,{start:90,end:180,source:'audio'});assert.equal(shifted.start,1280);assert.equal(shifted.end,1370);
 const negative=await service.loadEnding({...ctx,duration:1410},{start:30,end:120,source:'fingerprint'});assert.equal(negative.start,1220);
 assert.equal(await service.loadEnding(ctx,{start:90,end:200,source:'audio'}),null);
 service.fetchTimes=async()=>[op,{...ed,episodeLength:1450}];assert.equal(await service.loadEnding(ctx,{start:90,end:180,source:'audio'}),null);
 service.fetchTimes=async()=>[op,{...op,interval:{startTime:75,endTime:165}},ed];assert.equal(await service.loadEnding(ctx,{start:90,end:180,source:'audio'}),null);
});

test('TV platform detection distinguishes Samsung, LG, Android, Fire OS, Vega and browser',()=>{
 const {detectTvPlatform}=load('src/app/core/tv-platform.service.ts');assert.equal(detectTvPlatform({tizen:{}},''),'tizen');assert.equal(detectTvPlatform({webOSSystem:{}},''),'webos');assert.equal(detectTvPlatform({},'Mozilla Web0S Chrome/108'),'webos');assert.equal(detectTvPlatform({AniPlayerNative:{}},'Android TV'),'android');assert.equal(detectTvPlatform({AniPlayerNative:{}},'Android AFTSSS'),'fireos');assert.equal(detectTvPlatform({},'Vega Kepler'),'vega');assert.equal(detectTvPlatform({},'VIDAA SmartTV'),'vidaa');assert.equal(detectTvPlatform({},'Chrome Linux'),'browser');
});
test('LG Back and Android media keys use the same player semantics as Samsung',()=>{
 const {remoteKey}=load('src/app/core/remote.service.ts');for(const code of [461,4,10009])assert.equal(remoteKey({keyCode:code}),'Back');for(const code of [85,179,10252])assert.equal(remoteKey({keyCode:code}),'MediaPlayPause');assert.equal(remoteKey({keyCode:23}),'Enter');assert.equal(remoteKey({key:'ArrowRight'}),'ArrowRight');
 const {player}=nextEpisodeFixture();let paused=0;player.pause=()=>paused++;assert.equal(player.handleKey({keyCode:461}),true);assert.equal(player.controls(),false);assert.equal(player.handleKey({keyCode:19}),true);assert.equal(paused,1);
});
test('LG adapter launches external browser through Luna and does not expose Samsung AVPlay',()=>{
 const calls=[];class Bridge{call(uri,body){calls.push([uri,JSON.parse(body)]);this.onservicecallback();}}
 const {TvPlatformService}=load('src/app/core/tv-platform.service.ts',{window:{webOSSystem:{},PalmServiceBridge:Bridge,webapis:{avplay:{}},addEventListener(){},close(){calls.push(['close']);}},navigator:{onLine:true,userAgent:'Web0S'}});
 const platform=new TvPlatformService();assert.equal(platform.getAvplay(),null);platform.openExternal('https://myanimelist.net/');assert.equal(calls[0][0],'luna://com.webos.applicationManager/launch');assert.equal(calls[0][1].id,'com.webos.app.browser');assert.equal(platform.exitApp(),true);assert.throws(()=>platform.openExternal('javascript:alert(1)'),/non consentito/);
});


test('Recap and finale skips preserve post-credit material and remote OK skips only the active interval',async()=>{
 const {player,document}=nextEpisodeFixture();let sought=null,next=0;player.seekTo=position=>{sought=position;};player.next=async()=>{next++;};
 player.recap.set({start:0,end:55,source:'aniskip'});player.intro.set({start:60,end:150,source:'aniskip'});
 assert.equal(player.activeSkip.kind,'recap');await player.skipCurrentSegment();assert.equal(sought,55);assert.equal(next,0);
 player.state.update(s=>({...s,position:60}));assert.equal(player.activeSkip.kind,'opening');
 player.ending.set({start:1250,end:1340,source:'audio'});player.state.update(s=>({...s,position:1250}));document.activeElement={getAttribute:()=> 'player-skip-segment'};
 assert.equal(player.showNextEpisode,false);assert.equal(player.handleKey({key:'Enter',repeat:false}),true);await Promise.resolve();assert.equal(sought,1340);assert.equal(next,0);
 player.state.update(s=>({...s,position:1340}));assert.equal(player.activeSkip,null);assert.equal(player.showNextEpisode,true);
 player.ending.set({start:1350,end:1440,source:'aniskip'});player.state.update(s=>({...s,position:1350}));player.showControls();await player.skipCurrentSegment();assert.equal(next,1);
 player.detail.episodes.pop();player.showControls();await player.skipCurrentSegment();assert.equal(next,1);assert.equal(sought,1440);
 player.ending.set(null);player.intro.set(null);player.recap.set(null);player.state.update(s=>({...s,position:1400}));assert.equal(player.activeSkip,null);
});

test('Manual narrative/recap/ending intervals are scoped by episode, provider, audio and video duration',()=>{
 const data={};const store={read:(key,fallback)=>data[key]??fallback,write:(key,value)=>{data[key]=value;return true;}};
 const {IntroService}=load('src/app/core/intro.service.ts');const service=new IntroService(store);
 const ctx=service.context({id:1,mal_id:10,slug:'test',dub:0},{number:'1'},1440);
 service.saveSegment(ctx,'prologue',0,35);service.saveSegment(ctx,'ending',1350,1440);
 assert.equal(service.localSegment(ctx,'prologue').end,35);assert.equal(service.localSegment(ctx,'ending').end,1440);
 assert.equal(service.localSegment({...ctx,duration:1500},'ending'),null);assert.equal(service.localSegment({...ctx,key:ctx.key+'dub'},'ending'),null);
 assert.throws(()=>service.saveSegment(ctx,'recap',30,1500),/non valido/);service.clearSegment(ctx,'prologue');assert.equal(service.localSegment(ctx,'prologue'),null);
});

test('AniSkip recap uses duration validation and verified opening offset while rejecting mixed endings',async()=>{
 const {IntroService}=load('src/app/core/intro.service.ts');const service=new IntroService({read:()=>({}),write:()=>true});
 const ctx={mal:10,number:1,duration:1470,key:'test'};
 const op={skipType:'op',episodeLength:1440,interval:{startTime:60,endTime:150}},recap={skipType:'recap',episodeLength:1440,interval:{startTime:0,endTime:55}};
 service.fetchTimes=async()=>[op,recap];assert.equal(await service.loadRecap(ctx),null);
 const shifted=await service.loadRecap(ctx,{start:90,end:180,source:'audio'});assert.equal(shifted.start,30);assert.equal(shifted.end,85);
 service.fetchTimes=async()=>[{skipType:'mixed-ed',episodeLength:1470,interval:{startTime:1300,endTime:1420}}];assert.equal(await service.loadEnding(ctx),null);
 service.fetchTimes=async()=>[{...recap,episodeLength:1470},{...recap,episodeLength:1470,interval:{startTime:5,endTime:60}}];assert.equal(await service.loadRecap(ctx),null);
});

test('Ending audio analyzes each episodes own tail and needs two independent agreeing references',async()=>{
 const {consensus}=load('src/app/core/audio-fingerprint.ts');const windows=[],data={};let comparisons=0,oneOnly=false;
 const modules={
  './mp4-duration':{readVideoDuration:async()=>1500},
  './audio-fingerprint':{INTRO_AUDIO_VERSION:3,consensus,readAudio:async(url,signal,progress,window)=>{windows.push({url,...window});return {url};},inferRepeated:async()=>{comparisons++;if(oneOnly&&comparisons>1)return null;return {start:1300,end:1390,otherStart:1360,score:.95,coverage:1,temporalContrast:.5};}}
 };
 const {EndingDetectorService}=load('src/app/core/ending-detector.service.ts',{DOMException},modules);
 const store={read:(key,fallback)=>data[key]??fallback,write:(key,value)=>{data[key]=value;return true;}};
 const api={page:async()=>({episodes:[{number:'1'},{number:'2'},{number:'3'}]}),source:async(anime,ep)=>'https://example.com/'+ep.number};
 const service=new EndingDetectorService(store,api),anime={slug:'test',dub:0},episode={number:'1'};
 const ending=await service.detect(anime,episode,1440,new AbortController().signal);assert.equal(ending.start,1300);assert.equal(comparisons,2);
 assert.equal(windows[0].start,1140);assert.equal(windows[0].end,1440);assert.equal(windows[1].start,1200);assert.equal(windows[1].end,1500);
 assert.equal(service.saved(anime,episode,1440).end,1390);assert.equal(service.saved({...anime,dub:1},episode,1440),null);
 comparisons=0;oneOnly=true;assert.equal(await service.detect(anime,{number:'4'},1440,new AbortController().signal),null);
});


test('AniSkip prefetch reuses one request for opening, recap and ending and survives app restart',async()=>{
 let calls=0,resolveFetch;const data={};const rows=[{skipType:'op',episodeLength:1440,interval:{startTime:0,endTime:90}},{skipType:'recap',episodeLength:1440,interval:{startTime:90,endTime:150}},{skipType:'ed',episodeLength:1440,interval:{startTime:1350,endTime:1440}}];
 const {IntroService}=load('src/app/core/intro.service.ts',{AbortController,fetch:()=>{calls++;return new Promise(resolve=>{resolveFetch=()=>resolve({ok:true,status:200,json:async()=>({found:true,results:rows})});});}});
 const store={read:(key,fallback)=>data[key]??fallback,write:(key,value)=>{data[key]=value;return true;}},service=new IntroService(store),anime={id:1,mal_id:10,slug:'test'},episode={number:'1'};
 service.prefetch(anime,episode);const ctx=service.context(anime,episode,1440);
 const jobs=[service.load(ctx),service.loadRecap(ctx),service.loadEnding(ctx)];assert.equal(calls,1);resolveFetch();
 const [op,recap,ed]=await Promise.all(jobs);assert.equal(op.interval.start,0);assert.equal(recap.end,150);assert.equal(ed.end,1440);assert.equal(calls,1);
 const restarted=new IntroService(store);restarted.prefetch(anime,episode);const cached=await restarted.load(ctx);assert.equal(cached.interval.end,90);assert.equal(calls,1);
 assert.equal((await restarted.load({...ctx,duration:1500})).state,'review');
});

test('An early AniSkip opening remains actionable while audio verifies and corrects it',async()=>{
 const {player}=nextEpisodeFixture();let analyses=0,finish;player.detail.anime.awSlug='test';
 const window={start:3,end:93,source:'aniskip'};
 player.introService={context:()=>({mal:10,number:1,duration:1440,key:'test'}),local:()=>null,localSegment:()=>null,load:async()=>({state:'ready',interval:window,message:'ready'}),skipLength:()=>({seconds:90,exactEpisode:true}),loadEnding:async()=>null,loadRecap:async()=>null};
 player.detector={saved:()=>null,notFound:()=>true,supported:()=>true,detect:()=>{analyses++;return new Promise(resolve=>finish=resolve);}};
 const job=player.loadIntro(player.generation);await new Promise(resolve=>setImmediate(resolve));
 try{assert.equal(analyses,1);assert.equal(player.introAnalyzing(),true);assert.equal(player.introAudioState(),'searching');assert.equal(player.activeSkip.kind,'opening');assert.equal(player.intro().end,93);}
 finally{finish?.({start:40,end:130,method:'episodes',lengthSource:'AniSkip'});await job;}
 assert.equal(player.intro().start,40);assert.equal(player.intro().end,130);assert.equal(player.intro().source,'audio');assert.equal(player.intro().basis,'aniskip');assert.equal(player.introAnalyzing(),false);assert.equal(player.introAudioState(),'found');
});

test('An inconclusive early opening analysis keeps the AniSkip interval available',async()=>{
 const {player}=nextEpisodeFixture();player.detail.anime.awSlug='test';const window={start:3,end:93,source:'aniskip'};
 player.introService={context:()=>({mal:10,number:1,duration:1440,key:'test'}),local:()=>null,localSegment:()=>null,load:async()=>({state:'ready',interval:window,message:'ready'}),skipLength:()=>({seconds:90}),loadEnding:async()=>null,loadRecap:async()=>null};
 player.detector={saved:()=>null,supported:()=>true,detect:async()=>{throw Error('Decoder non disponibile');}};
 await player.loadIntro(player.generation);assert.equal(player.intro(),window);assert.equal(player.skipPrompt.window.end,93);assert.match(player.introStatus(),/non confermata/i);assert.equal(player.introAudioState(),'unavailable');
 player.detector.detect=async()=>{throw 'Intro non individuata: nessuna corrispondenza concorde.';};player.detector.rememberNotFound=()=>{};
 await player.loadIntro(player.generation);assert.equal(player.intro(),window);assert.equal(player.introAudioState(),'not-found');
});

test('A saved audio opening preserves whether AniSkip supplied its duration',async()=>{
 const {player}=nextEpisodeFixture();player.detail.anime.awSlug='test';player.introService={context:()=>({mal:10,number:1,duration:1440,key:'test'}),local:()=>null,localSegment:()=>null,loadEnding:async()=>null,loadRecap:async()=>null};
 player.detector={saved:()=>({start:40,end:130,method:'template',lengthSource:'AniSkip'})};await player.loadIntro(player.generation);
 assert.equal(player.intro().source,'fingerprint');assert.equal(player.intro().basis,'aniskip');
});


test('One Piece 100 ending survives sub-second EOF rounding without hiding post-credit content',async()=>{
 const {IntroService}=load('src/app/core/intro.service.ts');const service=new IntroService({read:()=>({}),write:()=>true});
 const row={skipType:'ed',episodeLength:1440.167,interval:{startTime:1325,endTime:1440}};
 service.fetchTimes=async()=>[row];
 for(const duration of [1439.9,1438,1440,1440.167]){
  const result=await service.loadEnding({mal:21,number:100,duration,key:'test'});assert.ok(result,'ending missing for duration '+duration);assert.equal(result.start,1325);assert.equal(result.end,Math.min(1440,duration));
 }
 assert.equal(await service.loadEnding({mal:21,number:100,duration:1430,key:'test'}),null);
 service.fetchTimes=async()=>[{...row,interval:{startTime:1250,endTime:1340}}];
 assert.equal((await service.loadEnding({mal:21,number:100,duration:1439.9,key:'test'})).end,1340);
 const {player}=nextEpisodeFixture();player.state.update(s=>({...s,duration:1439.9,position:1325}));player.ending.set({start:1325,end:1439.9,source:'aniskip'});
 assert.equal(player.activeSkip.kind,'ending');assert.equal(player.showNextEpisode,false);
});


test('One Piece 100 23m44 file keeps the audio-aligned ending even when the reference credits extend beyond EOF',async()=>{
 const {IntroService}=load('src/app/core/intro.service.ts');const service=new IntroService({read:()=>({}),write:()=>true});
 const ctx={mal:21,number:100,duration:1424,key:'one-piece-100'};
 const op={skipType:'op',episodeLength:1440.167,interval:{startTime:.957,endTime:90.957}};
 const ed={skipType:'ed',episodeLength:1440.167,interval:{startTime:1325,endTime:1440}};
 service.fetchTimes=async()=>[op,ed];assert.equal(await service.loadEnding(ctx),null,'duration alone is not an offset');
 const aligned=await service.loadEnding(ctx,{start:.957,end:90.957,source:'audio'});assert.equal(aligned.start,1325);assert.equal(aligned.end,1424);
 const shifted=await service.loadEnding(ctx,{start:0,end:90,source:'fingerprint'});assert.ok(Math.abs(shifted.start-1324.043)<.001);assert.equal(shifted.end,1424);
 service.fetchTimes=async()=>[op,{...ed,interval:{startTime:1250,endTime:1340}}];assert.equal((await service.loadEnding(ctx,{start:.957,end:90.957,source:'audio'})).end,1340,'post-credit tail must stay intact');
 service.fetchTimes=async()=>[op,{...ed,episodeLength:1480}];assert.equal(await service.loadEnding(ctx,{start:.957,end:90.957,source:'audio'}),null);
});


test('AniSkip proposals offer an immediate provisional skip and reject conflicting intervals',async()=>{
 const {IntroService}=load('src/app/core/intro.service.ts');const service=new IntroService({read:()=>({}),write:()=>true});
 const ctx={mal:21,number:100,duration:1424,key:'test'};
 service.fetchTimes=async()=>[{skipType:'op',episodeLength:1440.167,interval:{startTime:.957,endTime:90.957}},{skipType:'recap',episodeLength:1440.105,interval:{startTime:124,endTime:156}},{skipType:'ed',episodeLength:1440.167,interval:{startTime:1325,endTime:1440}}];
 const proposal=await service.proposals(ctx);assert.equal(proposal.ending.end,1440);assert.equal(proposal.recap.start,124);
 assert.equal(await service.loadEnding(ctx),null);
 const {player}=nextEpisodeFixture();player.skipProposals.set(proposal);player.state.update(s=>({...s,position:1325}));assert.equal(player.activeSkip.kind,'ending');assert.equal(player.activeSkip.provisional,true);
 service.fetchTimes=async()=>[{skipType:'op',episodeLength:1440,interval:{startTime:0,endTime:90}},{skipType:'op',episodeLength:1440,interval:{startTime:20,endTime:110}}];assert.equal((await service.proposals(ctx)).opening,null);
});


test('Previous episode is bounded by available episodes and saves current playback before opening',async()=>{
 const {player,saved}=nextEpisodeFixture();assert.equal(player.previousEpisode,null);
 player.episode=player.detail.episodes[1];player.state.update(s=>({...s,episode:2,position:300}));let opened=null;
 player.open=async(detail,episode)=>{assert.equal(saved.length,1);opened=episode;};
 await player.previous();assert.equal(opened.number,'1');assert.equal(saved[0][2],300);
 player.detail.episodes[0].public=0;assert.equal(player.previousEpisode,null);opened=null;await player.previous();assert.equal(opened,null);
 player.detail.episodes.shift();assert.equal(player.previousEpisode,null);
});

test('Skipping removes control focus and leaves video alone even when another skip segment starts immediately',async()=>{
 const {player,document}=nextEpisodeFixture();let blurred=0;
 player.engine='html5';player.video={currentTime:0};player.recap.set({start:0,end:60,source:'aniskip'});player.intro.set({start:60,end:150,source:'aniskip'});
 document.activeElement={closest:()=>true,blur(){blurred++;document.activeElement=null;}};
 await player.skipCurrentSegment();assert.equal(player.state().position,60);assert.equal(player.controls(),false);assert.equal(blurred,1);assert.equal(player.skipPrompt,null);assert.equal(player.showNextEpisode,false);
 player.showControls();assert.equal(player.controls(),true);assert.equal(player.skipPrompt.kind,'opening');clearTimeout(player.controlTimer);clearTimeout(player.skipQuietTimer);
});


function audioSwitchFixture(metadata=false){
 const document={activeElement:null,documentElement:{classList:{toggle(){}}},body:{classList:{toggle(){}}}};
 const {PlaybackService}=load('src/app/core/playback.service.ts',{document,AbortController,setInterval,clearInterval},metadata?{'./mp4-duration':{readVideoDuration:async()=>1500}}:{});const saved=[];
 const sub={anime:{id:10,mal_id:100,awSlug:'test-sub',dub:0,title:'Test'},episodes:[{id:'s1',number:'1',public:1},{id:'s2',number:'2',public:1}],related:[],count:2};
 const dub={...sub,anime:{...sub.anime,id:99,awSlug:'test-dub',dub:1},episodes:[{id:'d1',number:'1',public:1}]};
 const local={history:()=>({}),settings:()=>({resume:false,autonext:false}),isSeen:()=>false,watchCoverage:Object.assign(()=>({}),{set(){}}),watchKey:()=> 'mal:100:1',write(){},progress:(...args)=>saved.push(args)};
 const sourceCalls=[];const api={source:async(anime,episode)=>{sourceCalls.push({slug:anime.awSlug,number:episode.number});return 'https://example.com/'+anime.awSlug+'.mp4';},match:async()=>({matches:[sub,dub]})};
 const player=new PlaybackService(api,local,{},{prefetch(){}},{},{queue(){}},{},{});player.detail=sub;player.episode=sub.episodes[0];player.source='https://example.com/test-sub.mp4';player.audioOptions.set([sub,dub]);player.state.set({opened:true,playing:false,buffering:false,error:'',position:420,duration:1440,title:'Test',episode:1});
 const prepared=[];player.prepare=async(url,position,id,paused,exact)=>{prepared.push({url,position,paused,exact});player.state.update(s=>({...s,position,duration:1500,playing:!paused,buffering:false}));};
 return {player,sub,dub,saved,prepared,sourceCalls};
}

test('Audio source switch preserves exact seconds and pause even with resume disabled and a different catalog ID',async()=>{
 const {player,prepared,saved}=audioSwitchFixture();let changed;player.onAudioChanged=detail=>changed=detail;
 await player.switchAudio('dub');assert.equal(player.audioLanguage(),'dub');assert.equal(player.state().position,420);assert.equal(player.state().playing,false);
 assert.equal(prepared[0].position,420);assert.equal(prepared[0].exact,true);assert.equal(prepared[0].paused,true);assert.equal(changed.anime.id,10);assert.equal(changed.anime.awSlug,'test-dub');assert.equal(player.episode.id,'d1');assert.ok(saved.length>=2);
 player.close(false);
});

test('Missing audio episode or failed URL lookup does not replace the current video',async()=>{
 const {player,dub,prepared}=audioSwitchFixture();player.episode=player.detail.episodes[1];assert.equal(player.audioAvailable('dub'),false);await player.switchAudio('dub');assert.equal(prepared.length,0);assert.equal(player.detail.anime.awSlug,'test-sub');
 player.episode=player.detail.episodes[0];player.data.source=async()=>{throw Error('offline');};await player.switchAudio('dub');assert.equal(prepared.length,0);assert.equal(player.state().position,420);assert.equal(player.audioLanguage(),'sub');assert.equal(player.state().error,'');assert.match(player.audioNotice(),/attuale/);
});

test('Failed replacement restores previous source and timestamp without resetting to episode start',async()=>{
 const {player,prepared}=audioSwitchFixture();const prepare=player.prepare;player.prepare=async(url,...args)=>{if(url.includes('test-dub'))throw Error('new source too short');return prepare(url,...args);};
 await player.switchAudio('dub');assert.equal(player.audioLanguage(),'sub');assert.equal(player.state().position,420);assert.equal(player.state().playing,false);assert.equal(prepared[0].url,'https://example.com/test-sub.mp4');assert.match(player.audioNotice(),/ripristinata/);assert.equal(player.selectMenu(),'language');player.close(false);
});

test('Closing during language lookup does not reopen playback when the network finishes',async()=>{
 const {player,prepared}=audioSwitchFixture();let finish;player.data.source=()=>new Promise(resolve=>finish=resolve);const pending=player.switchAudio('dub');player.close(false);finish('https://example.com/new.mp4');await pending;assert.equal(prepared.length,0);assert.equal(player.state().opened,false);
});


test('Version alignment translates timestamps only for compatible opening boundaries',()=>{
 const {audioPosition}=load('src/app/core/audio-position.ts');const from={start:60,end:150,source:'audio'},to={start:90,end:180,source:'aniskip'};
 assert.equal(audioPosition(420,from,to).position,450);assert.equal(audioPosition(420,from,to).aligned,true);
 assert.equal(audioPosition(30,from,to).position,30);assert.equal(audioPosition(30,from,to).aligned,false);
 assert.equal(audioPosition(420,from,{...to,end:210}).position,420);assert.equal(audioPosition(420,from,null).aligned,false);
});

test('SUB to DUB uses the known opening offset and rollback restores the original rather than translated timestamp',async()=>{
 const {player,prepared}=audioSwitchFixture(true);player.intro.set({start:60,end:150,source:'audio'});
 player.introService={prefetch(){},context:()=>({mal:100,number:1,duration:1500,key:'dub'}),local:()=>null,load:async()=>({state:'ready',interval:{start:90,end:180,source:'aniskip'}})};player.detector={saved:()=>null};
 await player.switchAudio('dub');assert.equal(prepared[0].position,450);assert.equal(player.state().position,450);player.close(false);
 const retry=audioSwitchFixture(true),p=retry.player;p.intro.set({start:60,end:150,source:'audio'});p.introService=player.introService;p.detector=player.detector;
 const prepare=p.prepare;p.prepare=async(url,...args)=>{if(url.includes('test-dub'))throw Error('failed');return prepare(url,...args);};
 await p.switchAudio('dub');assert.equal(retry.prepared[0].position,420);assert.equal(p.state().position,420);p.close(false);
});

test('Player retries temporary connection failures without retrying unrelated errors',async()=>{
 const source=readFileSync('src/app/core/playback.service.ts','utf8');const method=source.slice(source.indexOf(' private async prepareWithConnectionRetry('),source.indexOf(' private async prepare('));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{},setTimeout:callback=>callback()};vm.runInNewContext(js,context);const player=new context.exports.Fixture();let attempts=0;
 Object.assign(player,{generation:1,patch(){},prepare:async()=>{attempts++;if(attempts<3)throw 'PLAYER_ERROR_CONNECTION_FAILED';}});await player.prepareWithConnectionRetry('url',42,1);assert.equal(attempts,3);
 attempts=0;player.prepare=async()=>{attempts++;throw Error('unsupported format');};await assert.rejects(player.prepareWithConnectionRetry('url',0,1),/unsupported format/);assert.equal(attempts,1);
 attempts=0;player.prepare=async()=>{attempts++;player.generation=2;throw 'PLAYER_ERROR_CONNECTION_FAILED';};await player.prepareWithConnectionRetry('url',0,1);assert.equal(attempts,1);
});
test('AVPlay source preparation seeks exact seconds and preserves paused playback',async()=>{
 const {player}=audioSwitchFixture();let sought=0,played=0;
 const av={close(){},open(){},setDisplayRect(){},setDisplayMethod(){},setListener(){},prepareAsync:ok=>ok(),getDuration:()=>1500000,seekTo:(ms,ok)=>{sought=ms;ok();},getTotalTrackInfo:()=>[],play:()=>played++};
 player.tv={getAvplay:()=>av,platform:'tizen'};delete player.prepare;player.loadIntro=async()=>{};
 await player.prepare('https://example.com/video.mp4',420,player.generation,true,true);assert.equal(sought,420000);assert.equal(played,0);assert.equal(player.state().position,420);assert.equal(player.state().playing,false);
 await assert.rejects(player.prepare('https://example.com/video.mp4',1501,player.generation,true,true),/termina prima/);
});

test('HTML5 source preparation waits for seeking and preserves exact timestamp while paused',async()=>{
 const {player}=audioSwitchFixture();
 class Video extends EventTarget{duration=1500;paused=true;value=0;playCalls=0;get currentTime(){return this.value;}set currentTime(value){this.value=value;queueMicrotask(()=>this.dispatchEvent(new Event('seeked')));}load(){queueMicrotask(()=>this.dispatchEvent(new Event('loadedmetadata')));}pause(){this.paused=true;}async play(){this.paused=false;this.playCalls++;}}
 const video=new Video();player.video=video;player.tv={getAvplay:()=>null,platform:'browser'};delete player.prepare;player.loadIntro=async()=>{};
 await player.prepare('https://example.com/video.mp4',420,player.generation,true,true);assert.equal(video.currentTime,420);assert.equal(video.playCalls,0);assert.equal(player.state().playing,false);
 await assert.rejects(player.prepare('https://example.com/video.mp4',1501,player.generation,false,true),/termina prima/);
});

test('Playback speed cycles through supported rates and keeps the current rate on failure',async()=>{
 const {player}=nextEpisodeFixture();player.showControls=()=>{};player.engine='html5';player.video={playbackRate:1};
 await player.cyclePlaybackSpeed();assert.equal(player.video.playbackRate,1.5);assert.equal(player.playbackSpeed(),1.5);
 await player.cyclePlaybackSpeed();assert.equal(player.video.playbackRate,2);await player.cyclePlaybackSpeed();assert.equal(player.playbackSpeed(),1);
 assert.equal(player.video.defaultPlaybackRate,1);player.video.playbackRate=1.5;player.onHtmlRateChange();assert.equal(player.playbackSpeed(),1.5);player.video.playbackRate=1;player.onHtmlRateChange();
 let speed=1;player.engine='avplay';player.av={setSpeed:value=>{if(value===2)throw Error('unsupported');speed=value;}};
 await player.cyclePlaybackSpeed();assert.equal(player.playbackSpeed(),1);assert.match(player.speedNotice(),/non è disponibile/);
 player.av.setSpeed=value=>{speed=value;};await player.cyclePlaybackSpeed();assert.equal(speed,2);assert.equal(player.playbackSpeed(),2);
 player.source='https://example.com/video.mp4';player.av.getCurrentTime=()=>420000;let prepared;
 player.prepareWithConnectionRetry=async(...args)=>{prepared=args;player.patch({buffering:false});};
 await player.cyclePlaybackSpeed();assert.equal(prepared[1],420);assert.equal(prepared[3],!player.state().playing);assert.equal(prepared[4],true);assert.equal(player.playbackSpeed(),1);assert.equal(player.speedNotice(),'');
});


test('The immediate AniSkip button updates after analysis while explicit manual disabling remains respected',()=>{
 const {player}=nextEpisodeFixture();player.skipProposals.set({opening:{start:0,end:90,source:'aniskip'},recap:null,ending:null});
 assert.equal(player.skipPrompt.provisional,true);assert.equal(player.skipPrompt.window.end,90);
 player.intro.set({start:10,end:100,source:'audio'});player.state.update(s=>({...s,position:10}));assert.equal(player.skipPrompt.provisional,false);assert.equal(player.skipPrompt.window.end,100);
 player.openingSkipDisabled=true;assert.equal(player.skipPrompt,null);
});

test('After skipping ED, next episode stays available without restoring the control overlay or focus',async()=>{
 const {player,document}=nextEpisodeFixture();player.engine='html5';player.video={currentTime:1250};player.state.update(s=>({...s,position:1250}));player.ending.set({start:1250,end:1340,source:'audio'});
 document.activeElement={closest:()=>true,blur(){document.activeElement=null;}};await player.skipCurrentSegment();
 assert.equal(player.state().position,1340);assert.equal(player.showNextEpisode,true);assert.equal(player.controls(),false);assert.equal(player.endingSkipped(),true);assert.equal(document.activeElement,null);
 player.detail.episodes[1].public=0;assert.equal(player.showNextEpisode,false);clearTimeout(player.skipQuietTimer);
});


test('Alignment rejects recap overlap and explains both the conflict and applied offset',()=>{
 const {alignSkip}=load('src/app/core/skip-alignment.ts');const ctx={mal:1,number:1,duration:1470,key:'test'};
 const op={skipType:'op',episodeLength:1440,interval:{startTime:60,endTime:150}},recap={skipType:'recap',episodeLength:1440,interval:{startTime:0,endTime:50}},ed={skipType:'ed',episodeLength:1440,interval:{startTime:1250,endTime:1340}};
 const opening={start:90,end:180,source:'audio'};
 const good=alignSkip(ctx,'recap',[op,recap,ed],opening);assert.equal(good.state,'aligned');assert.equal(good.offset,30);assert.equal(good.interval.start,30);assert.equal(good.reference.start,0);
 const bad=alignSkip(ctx,'recap',[op,{...recap,interval:{startTime:45,endTime:90}},ed],opening);assert.equal(bad.state,'conflict');assert.equal(bad.interval,null);assert.match(bad.reason,/sovrappone/);
});

test('An independently detected ending disambiguates two otherwise plausible AniSkip editions',()=>{
 const {alignSkip}=load('src/app/core/skip-alignment.ts');const ctx={mal:1,number:1,duration:1470,key:'test'};
 const rows=[{skipType:'op',episodeLength:1440,interval:{startTime:60,endTime:150}},{skipType:'ed',episodeLength:1440,interval:{startTime:1250,endTime:1340}},{skipType:'recap',episodeLength:1440,interval:{startTime:0,endTime:50}},
 {skipType:'op',episodeLength:1470,interval:{startTime:90,endTime:180}},{skipType:'ed',episodeLength:1470,interval:{startTime:1200,endTime:1290}},{skipType:'recap',episodeLength:1470,interval:{startTime:5,endTime:55}}];
 const result=alignSkip(ctx,'recap',rows,{start:90,end:180,source:'audio'},{start:1280,end:1370,source:'audio'});
 assert.equal(result.state,'aligned');assert.equal(result.reference.duration,1440);assert.equal(result.interval.start,30);
});

test('Undo skip restores the exact pre-skip position without crediting the skipped footage',async()=>{
 const {player}=nextEpisodeFixture();player.engine='html5';player.video={currentTime:20};player.state.update(s=>({...s,position:20}));player.recap.set({start:0,end:60,source:'aniskip'});
 await player.skipCurrentSegment();assert.equal(player.state().position,60);assert.equal(player.skipUndoAvailable(),true);
 await player.undoSkip();assert.equal(player.state().position,20);assert.equal(player.skipUndoAvailable(),false);assert.equal(player.controls(),false);assert.equal(player.tracker.watched(),0);clearTimeout(player.skipQuietTimer);
});

test('Undo terminal ending can return from the next episode and is cleared when the player closes',async()=>{
 const {player}=audioSwitchFixture();player.state.update(s=>({...s,position:1400,duration:1440}));player.ending.set({start:1350,end:1440,source:'aniskip'});
 await player.skipCurrentSegment();assert.equal(player.episode.number,'2');assert.equal(player.skipUndoAvailable(),true);
 await player.undoSkip();assert.equal(player.episode.number,'1');assert.equal(player.state().position,1400);assert.equal(player.state().playing,false);assert.equal(player.skipUndoAvailable(),false);
 player.close(false);assert.equal(player.skipUndoAvailable(),false);
});

test('Intro narrow search falls back to the original complete search rather than declaring a false negative',async()=>{
 const {IntroDetectorService}=load('src/app/core/intro-detector.service.ts');const detector=new IntroDetectorService({read:()=>({})},{},{}),passes=[];
 detector.detectPass=async(args,narrow)=>{passes.push(narrow);if(narrow)throw Error('outside narrow window');return {start:80,end:170};};
 const progress=[];const result=await detector.detect({anime:{},episode:{number:'1'},context:{},hint:{start:0,end:90},length:90,onProgress:message=>progress.push(message)});assert.equal(result.start,80);assert.equal(passes.join(','),'true,120,false');assert.deepEqual(progress,['Ricerca 1/3 · preparazione','Ricerca 2/3 · preparazione','Ricerca 3/3 · preparazione']);
 passes.length=0;detector.detectPass=async(args,narrow)=>{passes.push(narrow);if(narrow===true)throw Error('outside narrow window');return {start:80,end:170};};await detector.detect({anime:{},episode:{number:'1'},context:{},hint:{start:0,end:90},length:90});assert.equal(passes.join(','),'true,120');
 passes.length=0;detector.detectPass=async(args,narrow)=>{passes.push(narrow);return {start:0,end:90};};await detector.detect({anime:{},episode:{number:'1'},context:{},hint:{start:0,end:90},length:90});assert.equal(passes.join(','),'true');
});
test('Audio fallback searches the complete opening window even with an incorrect AniSkip hint',async()=>{
 const math=load('src/app/core/audio-fingerprint.ts'),mock={...math,compare:async()=>null,consensus:()=>null};
 const {IntroDetectorService}=load('src/app/core/intro-detector.service.ts',{DOMException},{'./audio-fingerprint':mock});
 const api={page:async()=>({episodes:[{number:'1'},{number:'2'},{number:'3'}]})},detector=new IntroDetectorService({read:()=>({})},api,{reference:async()=>({start:3,end:93})});
 const calls=[];detector.templates=()=>[];detector.load=async(_anime,episode,_signal,hint,_progress,narrow)=>{calls.push({number:episode.number,hint,narrow});return {bytes:0};};
 await assert.rejects(detector.detect({anime:{awSlug:'test'},episode:{number:'1'},context:{mal:10,duration:1440},length:90,hint:{start:3,end:93}}),/Intro non individuata/);
 const current=calls.filter(call=>call.number==='1');assert.equal(current.length,3);assert.equal(current[0].hint.start,3);assert.equal(current[0].narrow,true);assert.equal(current[1].narrow,120);assert.equal(current[2].hint,null);assert.equal(current[2].narrow,false);
 assert.ok(calls.filter(call=>call.narrow===false).every(call=>call.hint===null));
});

test('A verified ending fingerprint needs only the current episode and a narrow audio window',async()=>{
 const math=load('src/app/core/audio-fingerprint.ts'),{packAudio}=load('src/app/core/audio-template.ts',{btoa,atob});let seed=7;
 const random=()=>{const v=Array.from({length:24},()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296-.5;});const n=Math.hypot(...v);return v.map(x=>x/n);};
 const song=Array.from({length:360},random),packed=packAudio({frames:song,origin:0},0,90);assert.ok(packed);
 const data={endingFingerprints:{old:{...packed,version:3,series:'same',dub:0,episode:'1',remaining:50,updated:Date.now()}}},calls=[];
 const {EndingDetectorService}=load('src/app/core/ending-detector.service.ts',{btoa,atob,DOMException},{'./audio-fingerprint':{...math,readAudio:async(url,signal,progress,window)=>{calls.push({url,...window});return {frames:[...Array.from({length:120},random),...song,...Array.from({length:120},random)],origin:1300,step:.25,seconds:150,bytes:0,window};}}});
 const service=new EndingDetectorService({read:(key,f)=>data[key]??f,write:(key,v)=>{data[key]=v;return true;}},{page:async()=>({episodes:[{number:'1'},{number:'2'}]}),source:async(a,e)=>'https://example.com/'+e.number});
 const result=await service.detect({awSlug:'same',dub:0},{number:'2'},1470,new AbortController().signal);
 assert.equal(result.source,'fingerprint');assert.ok(Math.abs(result.start-1330)<1.5);assert.equal(calls.length,1);assert.equal(calls[0].end-calls[0].start,150);
});

test('Explore is experimental and disabled by default while saved preferences are preserved',()=>{
 const values=new Map();
 const localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 const {StorageService}=load('src/app/core/storage.service.ts',{localStorage});
 assert.equal(new StorageService().settings().exploreEnabled,false);
 values.set('autv.settings',JSON.stringify({exploreEnabled:true}));
 assert.equal(new StorageService().settings().exploreEnabled,true);
});

test('Explore accepts a catalog genre with an empty search and renders its filter chips',()=>{
 const source=readFileSync('src/app/pages/explore/explore.page.ts','utf8');
 const method=source.slice(source.indexOf(' activeFilterChips(){'),source.indexOf(' ngOnInit(){'));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{}};vm.runInNewContext(js,context);
 const fixture=new context.exports.Fixture();
 fixture.catalog={genres:()=>[{id:7,name:'Sport'}]};
 fixture.activeFilters={title:false,genres:[7],watch:'never',explored:'never'};
 assert.deepEqual(Array.from(fixture.activeFilterChips()),['Mai visti','Mai esplorati','Genere: Sport']);
 fixture.activeFilters.title='  calcio  ';
 assert.equal(fixture.activeFilterChips()[0],'Ricerca: calcio');
});

test('Explore favorite saves the choice and advances upwards, with undo data',async()=>{
 const source=readFileSync('src/app/pages/explore/explore.page.ts','utf8');
 const method=source.slice(source.indexOf(' async favorite(){'),source.indexOf(' undo(){'));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{}};vm.runInNewContext(js,context);
 const fixture=new context.exports.Fixture(),anime={id:42};let favorite=false,remembered=null,direction=null,saved='';
 Object.assign(fixture,{current:()=>anime,busy:()=>false,actionLocked:false,remember:value=>remembered={anime:value,favorite},storage:{toggleFavorite:()=>favorite=!favorite,isFavorite:()=>favorite},isFavorite:()=>favorite,viewTitle:()=> 'Sport',saved:{set:value=>saved=value},animate:async (value,commit)=>{direction=value;commit?.();},message:{set:()=>{throw Error('unexpected error');}}});
 await fixture.favorite();
 assert.equal(favorite,true);assert.equal(remembered.anime,anime);assert.equal(remembered.favorite,false);assert.equal(direction,'up');assert.match(saved,/Aggiunto ai preferiti/);
});

test('Explore discovery verifies AniList identity, availability and active filters',async()=>{
 const rows=[{id:1,idMal:101,format:'TV',title:{romaji:'First'},relations:{edges:[]}},{id:2,idMal:102,format:'TV',title:{romaji:'Sequel'},relations:{edges:[{relationType:'PREQUEL',node:{type:'ANIME',format:'TV'}}]}},{id:3,idMal:103,format:'TV',title:{romaji:'Unavailable'},relations:{edges:[]}}];
 const fetch=async()=>({ok:true,json:async()=>({data:{Page:{media:rows}}})});const {ExploreDiscoveryService}=load('src/app/core/explore-discovery.service.ts',{fetch,AbortController});
 const catalog={catalog:async(filters)=>({records:filters.title==='First'?[{id:11,anilist_id:1,mal_id:101,dub:0,score:8}]:filters.title==='Unavailable'?[{id:33,anilist_id:3,mal_id:103,dub:0,score:9}]:[],tot:1})};
 const world={match:async anime=>({matches:anime.id===11?[{anime:{dub:0},episodes:[{number:'1',public:1}]}]:[]})};
 const library={progress:()=>({watched:0,remaining:1})},exploration={matches:()=>true};const service=new ExploreDiscoveryService({origin:()=> 'https://anilist.example'},catalog,world,library,exploration);
 const result=await service.page({minScore:7,watch:'never'});assert.deepEqual(Array.from(result.records,a=>a.id),[11]);assert.equal(result.hasMore,true);
 const empty=await service.page({minScore:9.5});assert.equal(empty.records.length,0);
});
test('Explore chooses a fresh random catalog scan after showing each title',()=>{
 const source=readFileSync('src/app/pages/explore/explore.page.ts','utf8');
 const method=source.slice(source.indexOf(' private renewRandomPool()'),source.indexOf(' private fillPool()'));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{},Math:Object.assign(Object.create(Math),{random:()=>0.75})};vm.runInNewContext(js,context);const fixture=new context.exports.Fixture();
 Object.assign(fixture,{deckGeneration:4,pendingBatch:Promise.resolve(),pool:[{id:1}],offset:30,hasMore:false,activeFilters:{randomSeed:123,watch:'never',genres:[4]},deckSeen:new Set(['first'])});fixture.renewRandomPool();
 assert.equal(fixture.deckGeneration,5);assert.equal(fixture.activeFilters.randomSeed,3221225472);assert.equal(fixture.activeFilters.watch,'never');assert.equal(fixture.activeFilters.genres[0],4);assert.equal(fixture.offset,0);assert.equal(fixture.pool.length,0);assert.equal(fixture.hasMore,true);assert.equal(fixture.deckSeen.has('first'),true);
});
test('Explore preloads without duplicating cards or applying a stale batch after restart',async()=>{
 const source=readFileSync('src/app/pages/explore/explore.page.ts','utf8');
 const method=source.slice(source.indexOf(' private fillPool()'),source.indexOf(' private remember('));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{}};vm.runInNewContext(js,context);const fixture=new context.exports.Fixture();let resolveBatch,calls=0;
 Object.assign(fixture,{pool:[{id:2}],deckSeen:new Set(['1']),deckGeneration:0,pendingBatch:null,hasMore:true,offset:0,destroyed:false,activeFilters:{explored:'never'},exploration:{key:anime=>String(anime.id)},artwork:{isContinuation:()=>false},discovery:{page:()=>{calls++;return new Promise(resolve=>resolveBatch=resolve);}},source:{page:()=>{calls++;return new Promise(resolve=>resolveBatch=resolve);}},loadArtwork:async()=>{}});
 const first=fixture.fillPool();assert.equal(fixture.fillPool(),first);resolveBatch({records:[{id:1},{id:2},{id:3}],hasMore:true});await first;
 assert.deepEqual(Array.from(fixture.pool,anime=>anime.id),[2,3]);assert.equal(calls,1);
 const stale=fixture.fillPool();fixture.deckGeneration++;fixture.pool=[];fixture.pendingBatch=null;resolveBatch({records:[{id:4}],hasMore:false});await stale;
 assert.equal(fixture.pool.length,0);assert.equal(fixture.hasMore,true);
});

test('Badge preferences default independently and persist on this device',()=>{
 const values=new Map(),localStorage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 const {StorageService}=load('src/app/core/storage.service.ts',{localStorage});const storage=new StorageService();
 for(const kind of ['audio','newEpisodes','allSeen','favorites','malStatus','menuUpdates'])assert.equal(storage.badgeEnabled(kind),true);
 assert.equal(storage.badgeEnabled('aniskip'),false);
 storage.setBadgeEnabled('favorites',false);storage.setBadgeEnabled('aniskip',true);
 const restored=new StorageService();assert.equal(restored.badgeEnabled('favorites'),false);assert.equal(restored.badgeEnabled('aniskip'),true);assert.equal(restored.badgeEnabled('allSeen'),true);
});

test('Episode badges agree on unwatched updates, versions and later feed pages',async()=>{
 const source=readFileSync('src/app/core/app-facade.service.ts','utf8');
 const methods=source.slice(source.indexOf(' private async refreshEpisodeUpdates()'),source.indexOf(' /** Fetch alternate catalog audio'));
 const js=ts.transpileModule('class Fixture {'+methods+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{}};vm.runInNewContext(js,context);const fixture=new context.exports.Fixture();let updates=[],saved=[],heavySeen=false;
 const favorite={id:1,mal_id:10,dub:0},watched={id:2,mal_id:20,dub:0},historyOnly={id:3,mal_id:30,dub:0},dub={id:4,mal_id:40,dub:1},heavy={id:7632,mal_id:59741,dub:1};
 const history=[{anime:favorite,episode:{number:'3'},completed:true},{anime:watched,episode:{number:'4'},completed:true},{anime:historyOnly,episode:{number:'2'},completed:true},{anime:dub,episode:{number:'1'},completed:true},{anime:heavy,episode:{number:'20'},completed:false}];
 Object.assign(fixture,{episodeUpdateRequest:0,latestEpisodeUpdates:Object.assign(()=>updates,{set:value=>updates=value}),allFavorites:()=>[favorite,watched,dub,heavy],allHistory:()=>history,storage:{history:()=>Object.fromEntries(history.map(row=>[row.anime.id,row])),write:(_key,value)=>{saved=value;}},lib:{isSeen:anime=>anime.id===7632&&heavySeen},catalog:{recentPage:async page=>page===1?{records:[{...favorite,lastEpisode:'4'},{...watched,lastEpisode:'4'},{id:44,mal_id:40,dub:0,lastEpisode:'8'},{id:7632,mal_id:59741,dub:0,lastEpisode:'20',lastEpisodeId:1234}],lastPage:2}:{records:[{...historyOnly,lastEpisode:'3'}],lastPage:2}}});
 await fixture.refreshEpisodeUpdates();
 assert.equal(fixture.hasNewEpisode(favorite),true);assert.equal(fixture.hasNewEpisode(watched),false);assert.equal(fixture.hasNewEpisode(dub),false);
 assert.equal(fixture.hasTrackedNewEpisode(historyOnly),true);assert.equal(fixture.hasTrackedNewEpisode({id:99,mal_id:99,dub:0}),false);
 assert.equal(fixture.hasNewEpisode(heavy),true);assert.equal(fixture.allFavorites().filter(anime=>fixture.hasNewEpisode(anime)).length,2);
 updates=[...saved];fixture.catalog.recentPage=async()=>({records:[],lastPage:1});await fixture.refreshEpisodeUpdates();
 assert.equal(fixture.hasNewEpisode(heavy),true);heavySeen=true;assert.equal(fixture.hasNewEpisode(heavy),false);heavySeen=false;assert.equal(fixture.hasNewEpisode(heavy),true);
});

test('All-seen badge requires every known episode and updates as new episodes arrive',()=>{
 const source=readFileSync('src/app/core/app-facade.service.ts','utf8');
 const methods=source.slice(source.indexOf(' allAvailableEpisodesSeen('),source.indexOf(' /** Fetch alternate catalog audio'));
 const js=ts.transpileModule('class Fixture {'+methods+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const context={exports:{}};vm.runInNewContext(js,context);
 const fixture=new context.exports.Fixture();let updates=[],local=new Set([1,3]),remote=0;
 Object.assign(fixture,{latestEpisodeUpdates:()=>updates,malLibrary:{source:()=>null},mal:{entries:()=>({})},storage:{history:()=>({})},lib:{isSeen:(_anime,episode)=>Number(episode.number)<=remote||local.has(Number(episode.number))}});
 const anime={id:1,mal_id:10,episodes_count:3,status:'Terminato'};
 assert.equal(fixture.allAvailableEpisodesSeen(anime),false);local.add(2);assert.equal(fixture.allAvailableEpisodesSeen(anime),true);
 updates=[{id:1,mal_id:10,lastEpisode:'4'}];assert.equal(fixture.allAvailableEpisodesSeen(anime),false);remote=4;assert.equal(fixture.allAvailableEpisodesSeen(anime),true);
 remote=0;local=new Set([1,2]);updates=[{id:1,mal_id:10,lastEpisode:'2',status:'In Corso'}];assert.equal(fixture.allAvailableEpisodesSeen({...anime,status:'In Corso',episodes_count:12}),true);
 updates=[{id:1,mal_id:10,lastEpisode:'3',status:'In Corso'}];assert.equal(fixture.allAvailableEpisodesSeen({...anime,status:'In Corso',episodes_count:12}),false);
 updates=[];assert.equal(fixture.allAvailableEpisodesSeen({id:9}),false);
});

test('Ascending score and popularity reverse the complete catalog across page boundaries',async()=>{
 const {CatalogOrderService}=load('src/app/core/catalog-order.service.ts');
 const rows=Array.from({length:65},(_,i)=>({id:i+1}));
 const requested=[];
 const catalog={catalog:async(filters,offset)=>{requested.push(filters.order);return {records:rows.slice(offset,offset+30),tot:rows.length};}};
 const service=new CatalogOrderService(catalog);
 for(const [order,providerOrder] of [['score_asc','Valutazione'],['popularity_asc','Popolarità']]){
  requested.length=0;
  const pages=await Promise.all([0,30,60,90].map(offset=>service.page({order},offset)));
  assert.deepEqual(pages.flatMap(p=>Array.from(p.records,x=>x.id)),Array.from({length:65},(_,i)=>65-i));
  assert.ok(requested.every(value=>value===providerOrder));
 }
});

test('Explore Back returns to Home regardless of origin',()=>{
 const source=readFileSync('src/app/pages/explore/explore.page.ts','utf8');
 const method=source.slice(source.indexOf(' exploreBack(){'),source.indexOf(' ngOnDestroy(){'));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{}};vm.runInNewContext(js,context);
 const fixture=new context.exports.Fixture();let origin='catalog',menu=false,action='';
 Object.assign(fixture,{nav:{route:()=>({exploreOrigin:origin}),home:()=>action='home'},exploreMenuOpen:()=>menu,closeExploreMenu:()=>action='close',focusMenu:()=>action='menu'});
 fixture.exploreBack();assert.equal(action,'home');
 origin=undefined;fixture.exploreBack();assert.equal(action,'home');
 menu=true;fixture.exploreBack();assert.equal(action,'home');
});



test('Explore artwork uses verified AniList IDs, batches covers and tolerates failure',async()=>{
 let requests=0;
 const fetch=async(_url,options)=>{requests++;const body=JSON.parse(options.body);assert.deepEqual(Array.from(body.variables.ids),[12,13]);assert.deepEqual(Array.from(body.variables.mal),[22]);return {ok:true,json:async()=>({data:{byId:{media:[{id:12,idMal:10,format:'TV',relations:{edges:[{relationType:'PREQUEL',node:{type:'ANIME',format:'TV'}}]},coverImage:{extraLarge:'https://images.example/large.jpg'}},{id:13,idMal:99,coverImage:{extraLarge:'https://images.example/wrong.jpg'}}]},byMal:{media:[{id:25,idMal:22,format:'TV',relations:{edges:[]},coverImage:{large:'https://images.example/mal.jpg'}}]}}})};};
 const {ExploreArtworkService}=load('src/app/core/explore-artwork.service.ts',{fetch,AbortController});
 const service=new ExploreArtworkService(),rows=[{anilist_id:12,mal_id:10},{anilist_id:13,mal_id:11},{mal_id:22},{id:1}];
 await service.prefetch(rows);
 assert.equal(service.isContinuation(rows[0]),true);assert.equal(service.isContinuation(rows[2]),false);assert.equal(service.get(rows[0]),'https://images.example/large.jpg');assert.equal(service.get(rows[1]),'');assert.equal(service.get(rows[2]),'https://images.example/mal.jpg');assert.equal(service.get(rows[3]),'');
 await service.prefetch([rows[0],rows[2]]);assert.equal(requests,1);
 const offline=load('src/app/core/explore-artwork.service.ts',{fetch:async()=>{throw Error('offline')},AbortController});
 const fallback=new offline.ExploreArtworkService();await fallback.prefetch(rows);assert.equal(fallback.get(rows[0]),'');
});

test('Excluded genres are checked across catalog pages and keep ordering',async()=>{
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');
 const rows=Array.from({length:65},(_,i)=>({id:i+1,title:'Series '+(i+1)}));
 const catalog={domain:()=> 'test',catalog:async(filters,offset)=>{const row=rows.find(a=>a.title===filters.title);const matches=row&&row.id%3===0?[row]:[];return {records:matches.slice(offset,offset+30),tot:matches.length};}};
 const ordered={page:async(_filters,offset)=>({records:rows.slice(offset,offset+30),tot:rows.length})};
 const library={progressKey:()=>'',progress:()=>({watched:0,remaining:1})};
 const exploration={fingerprint:()=>'',matches:()=>true};
 const service=new CatalogProgressService(catalog,library,ordered,exploration),filters={genres:[1],excludedGenres:[2]};
 const pages=await Promise.all([0,30].map(offset=>service.page(filters,offset)));
 const expected=rows.filter(a=>a.id%3!==0).map(a=>a.id);
 assert.deepEqual(pages.flatMap(p=>Array.from(p.records,a=>a.id)),expected);
 assert.equal(pages[1].exact,true);assert.equal(pages[1].hasMore,false);
});

test('Excluded genres also apply to latest episodes and explored titles',async()=>{
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');
 const rows=[{id:1,title:'Keep'},{id:2,title:'Exclude'}];
 const catalog={domain:()=> 'test',recentPage:async()=>({records:rows,lastPage:1}),catalog:async(filters)=>({records:filters.title==='Exclude'?[rows[1]]:[],tot:filters.title==='Exclude'?1:0})};
 const library={progressKey:()=>'',progress:()=>({watched:0,remaining:1})};
 const exploration={fingerprint:()=>'',matches:()=>true,recent:()=>rows.map(anime=>({anime}))};
 const service=new CatalogProgressService(catalog,library,{},exploration);
 for(const filters of [{order:'episode_desc',excludedGenres:[5]},{explored:'seen',excludedGenres:[5]}]){
  const result=await service.page(filters,0);assert.deepEqual(Array.from(result.records,a=>a.id),[1]);
 }
});

test('Genre selection cycles include, exclude and neutral only when enabled',()=>{
 const source=readFileSync('src/app/pages/catalog/catalog.page.ts','utf8');
 const methods=source.slice(source.indexOf('  selectedGenres(){'),source.indexOf('  refreshCatalog(){'));
 const js=ts.transpileModule('class Fixture {'+methods+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{}};vm.runInNewContext(js,context);
 let state={},enabled=true;const fixture=new context.exports.Fixture();
 Object.assign(fixture,{filters:Object.assign(()=>state,{update:fn=>state=fn(state)}),storage:{settings:()=>({excludeGenresEnabled:enabled})}});
 for(const expected of ['include','exclude','neutral']){fixture.toggleGenre(5);assert.equal(fixture.genreState(5),expected);}
 enabled=false;fixture.toggleGenre(5);assert.equal(fixture.genreState(5),'include');fixture.toggleGenre(5);assert.equal(fixture.genreState(5),'neutral');
});

test('Removing a watched episode asks for confirmation only with a connected MAL account',()=>{
 const source=readFileSync('src/app/pages/anime-detail/anime-detail.page.ts','utf8');
 const method=source.slice(source.indexOf('  mark(anime:'),source.indexOf('  cancelUnwatch()'));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{},document:{activeElement:null},setTimeout:()=>0};vm.runInNewContext(js,context);
 const fixture=new context.exports.Fixture(),anime={mal_id:12},ep={number:'6'};let connected=false,choice=null,applied=null;
 Object.assign(fixture,{marking:()=>false,lib:{isSeen:()=>true},mal:{get connected(){return connected;}},unwatch:{set:value=>choice=value},applyMark:(_anime,_ep,value)=>applied=value});
 fixture.mark(anime,ep);assert.equal(applied,false);assert.equal(choice,null);
 connected=true;applied=null;fixture.mark(anime,ep);assert.equal(applied,null);assert.equal(choice.remote,true);
});

test('Latest episodes reuse known genre IDs and preserve positive and negative filters',async()=>{
 const rows=[{id:1,title:'A',genres:[{id:7},{id:8}]},{id:2,title:'B',genres:[{id:7}]},{id:3,title:'C',genres:[{id:9}]}];let calls=0;
 const catalog={domain:()=> 'test',recentPage:async()=>({records:rows,lastPage:1}),catalog:async()=>{calls++;throw Error('Unexpected lookup');}};
 const library={progressKey:()=>'',progress:()=>({watched:0,remaining:1})},exploration={fingerprint:()=>'',matches:()=>true};
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');
 const result=await new CatalogProgressService(catalog,library,{},exploration).page({order:'episode_desc',genres:[7],excludedGenres:[8]},0);
 assert.deepEqual(Array.from(result.records,a=>a.id),[2]);assert.equal(calls,0);
});

test('Latest episodes retry one temporary 503 during genre lookup',async()=>{
 let calls=0;const row={id:1,title:'A'};
 const catalog={domain:()=> 'test',recentPage:async()=>({records:[row],lastPage:1}),catalog:async()=>{calls++;if(calls===1)throw Object.assign(Error('unavailable'),{status:503});return {records:[row],tot:1};}};
 const library={progressKey:()=>'',progress:()=>({watched:0,remaining:1})},exploration={fingerprint:()=>'',matches:()=>true};
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');
 const result=await new CatalogProgressService(catalog,library,{},exploration).page({order:'episode_desc',genres:[7]},0);
 assert.deepEqual(Array.from(result.records,a=>a.id),[1]);assert.equal(calls,2);
});

test('Recent episodes mode restores the prior catalog order when switched off',()=>{
 const source=readFileSync('src/app/pages/catalog/catalog.page.ts','utf8');
 const method=source.slice(source.indexOf('  toggleRecentEpisodes(){'),source.indexOf('  toggleGenre('));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{}};vm.runInNewContext(js,context);const fixture=new context.exports.Fixture();let filters={order:'Valutazione'},expanded='order',searches=0;
 Object.assign(fixture,{filters:()=>filters,vm:{catalogPreviousOrder:false},setFilter:(key,value)=>filters={...filters,[key]:value},expanded:{set:value=>expanded=value},refreshCatalog:()=>{searches++;expanded=null;}});
 fixture.toggleRecentEpisodes();assert.equal(filters.order,'episode_desc');assert.equal(fixture.vm.catalogPreviousOrder,'Valutazione');assert.equal(expanded,null);
 fixture.toggleRecentEpisodes();assert.equal(filters.order,'Valutazione');assert.equal(searches,2);
});


test('Home discovery opens the catalog with the displayed selection seed and clears old filters',()=>{
 const source=readFileSync('src/app/pages/home/home.page.ts','utf8');
 const method=source.slice(source.indexOf(' openDiscover(){'),source.indexOf('  readonly hasNewEpisode='));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{}};vm.runInNewContext(js,context);const fixture=new context.exports.Fixture();
 const selection={order:'random',randomSeed:12345};let filters=null,text='old',page=3,route='';
 Object.assign(fixture,{vm:{homeDiscoverFilters:()=>selection,catalogPreviousOrder:'Valutazione'},filters:{set:value=>filters=value},searchText:{set:value=>text=value},page:{set:value=>page=value},nav:{open:value=>route=value}});
 fixture.openDiscover();assert.equal(filters.order,'random');assert.equal(filters.randomSeed,12345);assert.notEqual(filters,selection);assert.equal(text,'');assert.equal(page,0);assert.equal(route,'catalog');assert.equal(fixture.vm.catalogFocusHint,'results');
});


test('Home shuffle updates its seed with the displayed results and preserves them on failure',async()=>{
 const source=readFileSync('src/app/core/app-facade.service.ts','utf8');
 const method=source.slice(source.indexOf(' async shuffleHomeDiscover(){'),source.indexOf(' private async load('));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{},Math,diverseHomeDiscovery:load('src/app/core/home-discovery.ts').diverseHomeDiscovery};vm.runInNewContext(js,context);
 const signal=value=>Object.assign(()=>value,{set:next=>value=next});
 const fixture=new context.exports.Fixture();let fail=false;
 Object.assign(fixture,{seq:1,homeDiscoverRequest:0,homeDiscoverBusy:signal(false),homeDiscoverMessage:signal(''),homeDiscoverFilters:signal({}),homeDiscover:signal([]),catalogProgress:{page:async()=>{if(fail)throw Error('offline');return {records:[{id:8}]};}}});
 await fixture.shuffleHomeDiscover();const seed=fixture.homeDiscoverFilters().randomSeed;
 assert.equal(fixture.homeDiscoverFilters().order,'random');assert.equal(fixture.homeDiscover()[0].id,8);assert.equal(fixture.homeDiscoverBusy(),false);
 fail=true;await fixture.shuffleHomeDiscover();assert.equal(fixture.homeDiscoverFilters().randomSeed,seed);assert.equal(fixture.homeDiscover()[0].id,8);assert.match(fixture.homeDiscoverMessage(),/Riprova/);
});

test('Home discovery keeps series and audio editions distinct while favoring fresh titles',()=>{
 const {diverseHomeDiscovery,sameDiscoverySeries}=load('src/app/core/home-discovery.ts');
 const naruto={id:1,mal_id:10,title:'Naruto'},narutoDub={id:2,mal_id:10,title:'Naruto (ITA)',dub:1},
  season={id:3,mal_id:11,title:'Naruto Season 2'},other={id:4,title:'Boruto'},
  anime={id:5,title:'Shingeki no Kyojin',title_eng:'Attack on Titan'},alias={id:6,title:'Attack on Titan (SUB ITA)'},
  unrelated={id:7,title:'Naruto SD'};
 assert.equal(sameDiscoverySeries(naruto,narutoDub),true);assert.equal(sameDiscoverySeries(naruto,season),true);
 assert.equal(sameDiscoverySeries(anime,alias),true);assert.equal(sameDiscoverySeries(naruto,other),false);assert.equal(sameDiscoverySeries(naruto,unrelated),false);
 const chosen=diverseHomeDiscovery([naruto,narutoDub,season,other,anime,alias,unrelated],[naruto],20);
 assert.deepEqual(Array.from(chosen,x=>x.id),[4,5,7,1]);
});

test('Home shuffle samples distant catalog batches and keeps the same selection seed',async()=>{
 const source=readFileSync('src/app/core/app-facade.service.ts','utf8');
 const method=source.slice(source.indexOf(' async shuffleHomeDiscover(){'),source.indexOf(' private async load('));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{},Math,diverseHomeDiscovery:load('src/app/core/home-discovery.ts').diverseHomeDiscovery};vm.runInNewContext(js,context);
 const signal=value=>Object.assign(()=>value,{set:next=>value=next}),fixture=new context.exports.Fixture(),calls=[];
 const batch=(offset)=>Array.from({length:30},(_,i)=>({id:offset+i+1,title:'Serie '+(offset+i+1)}));
 Object.assign(fixture,{seq:1,homeDiscoverRequest:0,homeDiscoverBusy:signal(false),homeDiscoverMessage:signal(''),homeDiscoverFilters:signal({}),homeDiscover:signal(batch(0).slice(0,10)),catalogProgress:{page:async(filters,offset)=>{calls.push({offset,seed:filters.randomSeed});return {records:batch(offset),tot:1000,hasMore:true};}}});
 await fixture.shuffleHomeDiscover();assert.deepEqual(calls.map(x=>x.offset),[0,30,120]);assert.ok(calls.every(x=>x.seed===fixture.homeDiscoverFilters().randomSeed));
 assert.equal(fixture.homeDiscover().length,20);assert.ok(fixture.homeDiscover().every(x=>x.id>10));assert.ok(fixture.homeDiscover().some(x=>x.id>120));assert.ok(fixture.homeDiscover().some(x=>x.id>30&&x.id<=60));
});

test('Home shuffle retains successful results when a supplemental batch fails',async()=>{
 const source=readFileSync('src/app/core/app-facade.service.ts','utf8');const method=source.slice(source.indexOf(' async shuffleHomeDiscover(){'),source.indexOf(' private async load('));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{},Math,diverseHomeDiscovery:load('src/app/core/home-discovery.ts').diverseHomeDiscovery};vm.runInNewContext(js,context);
 const signal=value=>Object.assign(()=>value,{set:next=>value=next}),fixture=new context.exports.Fixture();
 Object.assign(fixture,{seq:1,homeDiscoverRequest:0,homeDiscoverBusy:signal(false),homeDiscoverMessage:signal(''),homeDiscoverFilters:signal({}),homeDiscover:signal([]),catalogProgress:{page:async(_filters,offset)=>{if(offset)throw Error('offline');return {records:Array.from({length:30},(_,i)=>({id:i+1,title:'Serie '+i})),tot:1000,hasMore:true};}}});
 await fixture.shuffleHomeDiscover();assert.equal(fixture.homeDiscover().length,20);assert.equal(fixture.homeDiscoverMessage(),'');
});

test('Personal list supports included and excluded genres and minimum personal score',()=>{
 const {filterMalRows}=load('src/app/core/mal-library.ts');
 const rows=[{id:1,title:'A',watched:1,total:12,status:'watching',score:8,anime:{genres:['Sport','Comedy']}},{id:2,title:'B',watched:1,total:12,status:'watching',score:9,anime:{genres:['Sport']}},{id:3,title:'C',watched:1,total:12,status:'watching',score:0,anime:{genres:['Sport']}}];
 const filters={query:'',status:'',type:'',genres:['Sport'],excludedGenres:['Comedy'],minScore:7,watch:'all',order:'title'};
 assert.deepEqual(Array.from(filterMalRows(rows,filters),r=>r.id),[2]);
 assert.deepEqual(Array.from(filterMalRows(rows,{...filters,minScore:0,excludedGenres:[]}),r=>r.id),[1,2,3]);
});

test('Personal list order supports both directions and a stable random seed',()=>{
 const {filterMalRows}=load('src/app/core/mal-library.ts');
 const rows=Array.from({length:15},(_,i)=>({id:i+1,title:String(i+1).padStart(2,'0'),watched:1,total:12,status:'watching',score:i%10+1,anime:{genres:[]}}));
 const filters={query:'',status:'',type:'',genres:[],watch:'all',order:'title'};
 assert.equal(filterMalRows(rows,filters)[0].title,'01');assert.equal(filterMalRows(rows,{...filters,order:'title_desc'})[0].title,'15');
 const shuffled=filterMalRows(rows,{...filters,order:'random',randomSeed:123}).map(r=>r.id);
 assert.deepEqual(Array.from(shuffled),Array.from(filterMalRows(rows,{...filters,order:'random',randomSeed:123}),r=>r.id));
 assert.notDeepEqual(Array.from(shuffled),Array.from(filterMalRows(rows,{...filters,order:'random',randomSeed:456}),r=>r.id));
});

test('Public service addresses are verified before saving and failures preserve the old endpoint',async()=>{
 let settings={},fail=false,writeFail=false;
 const store={settings:Object.assign(()=>settings,{set:value=>settings=value}),write:key=>key==='settings'?!writeFail:true};
 const fetch=async(url)=>{if(fail)throw Error('offline');return {ok:true,url,json:async()=>url.includes('aniskip')?{found:false}:{data:{Media:{id:1}}}};};
 const {ServiceEndpointsService,normalizeServiceOrigin}=load('src/app/core/service-endpoints.service.ts',{fetch,AbortController});
 const service=new ServiceEndpointsService(store);
 assert.throws(()=>normalizeServiceOrigin('http://example.com'),/HTTPS/);
 assert.throws(()=>normalizeServiceOrigin('https://example.com/private'),/HTTPS/);
 await service.save('anilist','https://graphql.anilist.co');assert.equal(service.origin('anilist'),'https://graphql.anilist.co');
 fail=true;await assert.rejects(service.save('anilist','https://other.example'),/offline/);assert.equal(service.origin('anilist'),'https://graphql.anilist.co');
 fail=false;writeFail=true;await assert.rejects(service.save('anilist','https://other.example'),/salvare/);assert.equal(service.origin('anilist'),'https://graphql.anilist.co');
});

test('AnimeWorld domain changes only after a verified response and are restored on failure',async()=>{
 let saved='',valid=true;
 const storage={read:(_key,fallback)=>fallback,write:(_key,value)=>{saved=value;return true;}};
 const fetch=async(url)=>({ok:true,url,text:async()=>valid?'<title>AnimeWorld</title>':'<title>Other site</title>'});
 const {AnimeWorldService}=load('src/app/core/animeworld.service.ts',{fetch,AbortController});
 const service=new AnimeWorldService(storage);
 await service.setDomain('https://new.example');assert.equal(service.domain(),'https://new.example');assert.equal(saved,'https://new.example');
 valid=false;await assert.rejects(service.setDomain('https://bad.example'),/non riconosciuta/);assert.equal(service.domain(),'https://new.example');assert.equal(saved,'https://new.example');
});

test('AnimeWorld keeps its current address while a new one is being verified',async()=>{
 let finish;const fetch=url=>new Promise(resolve=>{finish=()=>resolve({ok:true,url,text:async()=>'<title>AnimeWorld</title>'});});
 const {AnimeWorldService}=load('src/app/core/animeworld.service.ts',{fetch,AbortController});
 const service=new AnimeWorldService({read:(_key,fallback)=>fallback,write:()=>true});
 const change=service.setDomain('https://new.example');assert.equal(service.domain(),'https://www.animeworld.ac');finish();await change;assert.equal(service.domain(),'https://new.example');
});

test('Escape from diagnostics returns directly even while editing its input',()=>{
 const {remote,document,Input}=remoteFixture();const input=new Input(0,0);input.tvInput=true;input.readOnly=false;document.activeElement=input;
 document.querySelector=selector=>selector==='app-diagnostics-page'?{}:null;let back=0,prevented=false;
 remote.configure({player:()=>false,playerActive:()=>false,back:()=>back++});
 remote.onKey({key:'Escape',preventDefault(){prevented=true;},stopPropagation(){}});
 assert.equal(back,1);assert.equal(prevented,true);
});

test('Minimum-score search keeps scanning sparse pages without discarding existing results',async()=>{
 const source=readFileSync('src/app/core/app-facade.service.ts','utf8');
 const method=source.slice(source.indexOf(' private async continueScoreScan('),source.indexOf(' private async load('));
 const js=ts.transpileModule('class Fixture {'+method+'}\nexports.Fixture=Fixture;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const context={exports:{},setTimeout:fn=>{fn();return 0;}};vm.runInNewContext(js,context);
 const signal=value=>Object.assign(()=>value,{set:next=>value=next}),fixture=new context.exports.Fixture();let calls=0;
 const pages=[{records:[{id:1},{id:2},{id:3}],tot:3,exact:false,hasMore:true},{records:Array.from({length:30},(_,id)=>({id})),tot:31,exact:false,hasMore:true}];
 Object.assign(fixture,{seq:1,catalogScanning:signal(false),catalogScanMessage:signal(''),cards:signal([{id:1}]),total:signal(1),catalogTotalExact:signal(false),catalogHasMore:signal(true),catalogProgress:{page:async()=>pages[calls++]}});
 await fixture.continueScoreScan(1,{minScore:9},0);
 assert.equal(calls,2);assert.equal(fixture.cards().length,30);assert.equal(fixture.total(),31);assert.equal(fixture.catalogScanning(),false);assert.equal(fixture.catalogTotalExact(),false);
});

test('Remote navigation reveals both ends of long settings pages',()=>{
 const calls=[],window={innerHeight:720,innerWidth:1280,scrollTo:options=>calls.push(options.top)};
 const scroll={scrollHeight:2600,scrollTo(){}},view={contains:()=>true,scrollHeight:2600,scrollTo(){}};
 class Element{getBoundingClientRect(){return {left:100,right:300,top:500,bottom:550,width:200,height:50};}closest(selector){return selector==='app-settings-page,app-diagnostics-page'?this:null;}}
 class Input extends Element{};class TextArea extends Element{};
 const document={activeElement:new Element(),scrollingElement:scroll,body:{scrollHeight:2600},querySelector:()=>null,getElementById:()=>view,addEventListener(){}};
 const {RemoteService}=load('src/app/core/remote.service.ts',{document,window,HTMLElement:Element,HTMLInputElement:Input,HTMLTextAreaElement:TextArea,HTMLSelectElement:class{}});
 const remote=new RemoteService({setKeys(){}});remote.focusables=()=>[document.activeElement];
 remote.move('down');remote.move('up');assert.deepEqual(calls,[2600,0]);
});

test('An empty genre field is checked with the provider before filtering recent episodes',async()=>{
 const {CatalogProgressService}=load('src/app/core/catalog-progress.service.ts');const row={id:1,title:'A',genres:[]};let calls=0;
 const catalog={domain:()=> 'test',recentPage:async()=>({records:[row],lastPage:1}),catalog:async()=>{calls++;return {records:[row],tot:1};}};
 const library={progressKey:()=>'',progress:()=>({watched:0,remaining:1})},exploration={fingerprint:()=>'',matches:()=>true};
 const result=await new CatalogProgressService(catalog,library,{},exploration).page({order:'episode_desc',genres:[7]},0);
 assert.deepEqual(Array.from(result.records,a=>a.id),[1]);assert.equal(calls,1);
});
