// Index is the stable rocket ID stored in local saves and leaderboard entries.
export const abilities=[
  '均衡型 · 每 3 枚能源補充護盾',
  '靈活型 · 轉向反應提升 40%',
  '防禦型 · 開局自帶一層護盾',
  '磁吸型 · 自動牽引附近能源',
  '引力型 · 每 12 秒推開附近隕石',
  '時間型 · 險境減速 2 秒，冷卻 12 秒',
  '分身型 · 每局抵消一次致命撞擊',
  '冰凍型 · 每 10 秒凍結近處隕石 2 秒',
  '太陽型 · 每 18 秒清除全場隕石'
];
export function fleetLevel(progress,owned=0){
  let cleared=0;
  while(cleared<8 && progress?.[cleared]>0)cleared++;
  return Math.max(cleared,Math.min(8,owned));
}
export function pilot(id){
  return {id,paused:false,energy:0,rechargeAt:0,lastShieldWave:-1,thinUntil:0,agileUntil:0,shield:id===2?1:0,clone:id===6,slow:0,range:id===3?64:0,turn:id===1 ? .308 : .22,until:0,ready:0,event:'',flash:0};
}
export function pulse(p,rocks,x,y,t){
  const period=({4:12,7:10,8:18})[p.id];
  if(!period||!t||t%period!==0)return rocks;
  p.event=({4:'引力脈衝',7:'冰凍力場',8:'太陽爆發'})[p.id];
  p.flash=t+2;
  return rocks.filter(d=>{
    if(d.energy)return true;
    if(p.id===8)return false;
    if(Math.hypot(d.x-x,d.y-y)<210){
      if(p.id===7)d.frozen=t+2;
      else d.vx=d.x<x?-5:5;
    }
    return true;
  });
}
// A full shield has no reserve. Cooldown uses active flight seconds, not wall time.
export function collectEnergy(p,t){
  if(p.shield||t<p.rechargeAt)return false;
  if(++p.energy===3){
    p.energy=0;
    p.shield=1;
  }
  return true;
}
export function absorb(p,t){
  if(p.shield){
    p.shield=0;
    p.energy=0;
    p.rechargeAt=t+10;
  }else if(p.clone)p.clone=false;
  else return false;
  return true;
}
export function upgrades(p,t){
  const wave=Math.floor(t/30);
  const options=[
    ['清場脈衝','立即清除畫面上的隕石','lightning',rocks=>{rocks.current=rocks.current.filter(d=>d.energy)}],
    ['精準閃避','接下來 12 秒縮小碰撞範圍','retry',()=>{p.agileUntil=t+12}],
    ['稀疏航道','接下來 10 秒隕石出現間隔加長 50%','slowland',()=>{p.thinUntil=t+10}]
  ];
  if(!p.shield&&p.rechargeAt<=t&&wave>p.lastShieldWave+1){
    options.push(['能量護盾','抵擋一次撞擊，下一波不再出現','shield',()=>{
      p.shield=1;
      p.energy=0;
      p.lastShieldWave=wave;
    }]);
  }
  if(p.slow<.35)options.push(['時間扭曲','隕石減速 10%，最多 40%','slowland',()=>p.slow+=.1]);
  if(p.range<120)options.push(['資源磁鐵','增加能源吸附距離','radar',()=>p.range+=40]);
  if(p.turn<.43)options.push(['矢量推進','提升轉向反應','widen',()=>p.turn+=.08]);
  for(let i=options.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [options[i],options[j]]=[options[j],options[i]];
  }
  return options.slice(0,3);
}
export function recordRun(previous={},seconds,day=new Date().toDateString()){
  const best=Math.max(previous.best||0,seconds);
  const bonus=seconds>=60&&previous.daily!==day;
  return {reward:seconds*3+(bonus?300:0),bonus,stats:{best,runs:(previous.runs||0)+1,daily:bonus?day:previous.daily}};
}
