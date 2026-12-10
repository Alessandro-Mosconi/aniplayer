import {Component,inject,signal,OnDestroy} from '@angular/core';
import {CommonModule} from '@angular/common';
import {PageBase} from '../../core/page-base';
import {AnimeCardComponent} from '../../components/anime-card.component';
import {Anime} from '../../core/models';
import {ExplorationService} from '../../core/exploration.service';
import {AnimeLoaderComponent} from '../../components/anime-loader.component';
import {selectRecentEpisode} from '../../core/recent-episode';
@Component({selector:'app-home-page',standalone:true,imports:[CommonModule,AnimeCardComponent,AnimeLoaderComponent],templateUrl:'./home.page.html',styleUrl:'./home.page.scss'})
export class HomePage extends PageBase implements OnDestroy {
 readonly exploration=inject(ExplorationService);
 readonly discover=this.vm.homeDiscover;
 readonly continueWatching=this.vm.continueWatching;
 readonly discoverBusy=this.vm.homeDiscoverBusy;readonly discoverMessage=this.vm.homeDiscoverMessage;
 readonly recentLoading=signal(false);readonly recentMessage=signal('');private recentRequest=0;
 ngOnDestroy(){this.recentRequest++;}
 async playRecent(anime:Anime){
  if(this.recentLoading())return;
  if(!anime.lastEpisode){this.openAnime(anime);return;}
  const request=++this.recentRequest;this.recentLoading.set(true);this.recentMessage.set('Cerco episodio '+anime.lastEpisode+' di '+this.viewTitle(anime)+'…');
  try{
   const match=await this.animeworld.match(anime);if(request!==this.recentRequest||this.nav.route().name!=='home')return;
   const selected=selectRecentEpisode(anime,match.matches);
   if(!selected){this.recentMessage.set('Episodio '+anime.lastEpisode+' non disponibile nella stessa versione audio su AnimeWorld. Apri Dettagli per scegliere un episodio.');return;}
   const {detail,episode}=selected;
   this.remote.remember();await this.playback.open(detail,episode,{versions:match.matches});
   if(request===this.recentRequest&&this.playback.state().opened)setTimeout(()=>this.remote.focus(document.querySelector<HTMLElement>('[data-focus="player-skip-segment"]')||document.getElementById('p-close')||undefined),120);
   this.recentMessage.set('');
  }catch{if(request===this.recentRequest)this.recentMessage.set('Impossibile aprire questo episodio. Riprova o apri Dettagli.');}
  finally{if(request===this.recentRequest)this.recentLoading.set(false);}
 }
 shuffleDiscover(){void this.vm.shuffleHomeDiscover();}
 openDiscover(){this.vm.catalogPreviousOrder=false;this.filters.set({...this.vm.homeDiscoverFilters()});this.searchText.set('');this.page.set(0);this.vm.catalogFocusHint='results';this.nav.open('catalog');}
  readonly hasNewEpisode=this.vm.hasNewEpisode.bind(this.vm);
  readonly hasTrackedNewEpisode=this.vm.hasTrackedNewEpisode.bind(this.vm);
 openRecent(){this.vm.catalogPreviousOrder=false;this.filters.set({order:'episode_desc'});this.searchText.set('');this.page.set(0);this.vm.catalogFocusHint='results';this.nav.open('catalog');}
 openExplored(){this.filters.set({explored:'seen'});this.searchText.set('');this.page.set(0);this.vm.catalogFocusHint='results';this.nav.open('catalog');}
 hero(): Anime|null {return this.featured()[0]||this.cards()[0]||null;}
 meta(anime: Anime) {return [anime.date,anime.type,anime.status,Number(anime.score)>0?'★ '+anime.score:null,Number(anime.dub)?'Audio ITA':'SUB ITA'].filter(Boolean).join(' · ');}
 plot(anime: Anime) {const text=String(anime.plot||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();return text.slice(0,280);}
}
