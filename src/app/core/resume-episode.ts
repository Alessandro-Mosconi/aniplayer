import {Anime,Detail,Episode,SavedProgress} from './models';

export function findHistory(anime:Anime,history:Record<string,SavedProgress>):SavedProgress|undefined{
 const matching=Object.values(history).filter(row=>{
  if(Number(!!row.anime.dub)!==Number(!!anime.dub))return false;
  if(String(anime.id)===String(row.anime.id))return true;
  const keys=['mal_id','anilist_id'] as const,common=keys.filter(key=>Number(anime[key])>0&&Number(row.anime[key])>0);
  if(common.some(key=>Number(anime[key])!==Number(row.anime[key])))return false;
  return common.length>0||!!anime.awSlug&&anime.awSlug===row.anime.awSlug;
 });
 return matching.sort((a,b)=>b.updated-a.updated)[0];
}
export function resumeEpisode(detail:Detail,history:Record<string,SavedProgress>,isSeen:(ep:Episode)=>boolean):Episode|null{
 const episodes=detail.episodes.filter(ep=>ep.public!==0),row=findHistory(detail.anime,history);
 if(!episodes.length)return null;
 if(row&&!row.completed&&!isSeen(row.episode)){
  const current=episodes.find(ep=>String(ep.number)===String(row.episode.number));if(current)return current;
 }
 if(row){const next=episodes.find(ep=>Number(ep.number)>Number(row.episode.number)&&!isSeen(ep));if(next)return next;}
 return episodes.find(ep=>!isSeen(ep))||null;
}
