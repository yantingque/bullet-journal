export function quietUntil(at,prefs={}){
 if(!prefs.quiet||!/^\d{2}:\d{2}$/.test(prefs.start||'')||!/^\d{2}:\d{2}$/.test(prefs.end||'')||prefs.start===prefs.end)return at;
 const d=new Date(at+8*3600000),clock=d.toISOString().slice(11,16),inside=prefs.start<prefs.end?clock>=prefs.start&&clock<prefs.end:clock>=prefs.start||clock<prefs.end;
 if(!inside)return at;const day=d.toISOString().slice(0,10);let end=Date.parse(day+'T'+prefs.end+':00+08:00');if(end<=at)end+=86400000;return end;
}
