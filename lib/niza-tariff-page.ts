import {rankTariffs,tariffMatches,type TariffPreferences} from "./arancel-smart.ts";
import {similarTariffs,type CatalogTariff} from "./budget-one-step.ts";
export type ReadTariff=CatalogTariff & {hidden?:boolean};
export function tariffPage(all:ReadTariff[],prefs:TariffPreferences,query:string,offset:number,key?:string,onlyFavorites=false,source:"all"|"custom"|"catalog"="all"){
  const eligible=all.filter(t=>(!onlyFavorites||t.favorite)&&(source==="all"||t.key.startsWith(source+":")));
  const matches=eligible.filter(t=>key!==undefined?t.key===key:!query||tariffMatches(query,t.label,t.original,t.key,t.group));
  const approximate=!matches.length&&!!query&&key===undefined;
  const ranked=approximate?similarTariffs(query,eligible,eligible.length):rankTariffs(matches,t=>t.key,prefs,t=>t.price);
  const results=ranked.slice(offset,offset+12).map(({key,label,price,unit,favorite,group,hidden})=>
    ({key,label,price,unit,favorite,group,source:key.startsWith("custom:")?"custom":"catalog",...(hidden?{hidden:true}:{})}));
  const more=offset+results.length<ranked.length;
  return {results,count:ranked.length,more,nextOffset:more?offset+results.length:null,...(approximate&&results.length?{approximate:true}:{})};
}
