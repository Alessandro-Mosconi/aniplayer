import {Anime,Detail} from './models';

/** Use only the requested audio edition and the exact available episode. */
export function selectRecentEpisode(anime:Anime,matches:Detail[]){
 const detail=matches.find(item=>Number(!!item.anime.dub)===Number(!!anime.dub));
 const episode=detail?.episodes.find(item=>String(item.number)===String(anime.lastEpisode)&&item.public!==0);
 return detail&&episode?{detail,episode}:null;
}
