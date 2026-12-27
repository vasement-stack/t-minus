// T-Minus v6 — with audio
// Copy audio.js to src/audio.js first, then use this as src/App.js

import { useState, useEffect, useRef, createContext, useContext } from "react";
import { MarsField, FIELD_TASKS, FIELD_HELP } from "./MarsField";
import { SFX, Music, initAudio } from "./audio";
import { uploadSurvivalScore, getSurvivalLeaderboard, uploadMissionScore, getMissionLeaderboard } from "./firebase";

const GW = 390, GH = 700;
const ROCKET_SCREEN_X = GW / 2;
const ROCKET_SCREEN_Y = GH * 0.62;

// Global test mode: when true, obstacles are minimal so you can walk through
// the whole game flow. Toggle from the home screen. Turn OFF to see real difficulty/effects.
const TEST = { on: false };

// 以 60fps 為基準的時間倍率：120Hz 螢幕每幀 ≈0.5、60Hz ≈1，讓遊戲速度不受螢幕更新率影響。
// 暫停或切到背景回來時最多算 3 幀，避免物件瞬間跳太遠。
function makeFrameClock(){
  let last=performance.now();
  return ()=>{ const now=performance.now(); const k=Math.min(3,(now-last)/(1000/60)); last=now; return k; };
}
// 「每幀往目標靠近 r」的緩動，換算成跟更新率無關的版本
const easeK=(r,k)=>1-Math.pow(1-r,k);

const C = {
  bg:"#06060F", border:"rgba(255,255,255,0.07)",
  amber:"#F5A623", amberGlow:"#FF8C00",
  green:"#34D399", red:"#EF4444",
  purple:"#7C3AED", purpleL:"#A78BFA",
  blue:"#60A5FA",
  ink:"#E8EDF2", inkDim:"#7A8EA0",
  panel:"rgba(6,9,20,0.88)",
};

const ROCKETS = [
  { id:0, name:"T-1 曙光", aspect:0.444, color:"#E0533B", cost:0,     osc:0.018 },
  { id:1, name:"T-2 蒼隼", aspect:0.429, color:"#4FA3E0", cost:550,   osc:0.024 },
  { id:2, name:"T-3 獵戶", aspect:0.463, color:"#E08A3B", cost:1650,  osc:0.030 },
  { id:3, name:"T-4 巨神", aspect:0.428, color:"#9B6BD6", cost:9900,  osc:0.038 },
  { id:4, name:"T-5 永恆", aspect:0.443, color:"#2DD4BF", cost:35200, osc:0.048 },
];

function RocketImg({rocket,height=120,glow=0,tilt=0,wear=0,style={},thrust="cruise",site=null}){
  const src="/assets/ship7-"+rocket.id+".webp";
  const boost=thrust==="boost";
  const hangar=site==="hangar", warm=site==="launch";
  const mask={maskImage:"url("+src+")",maskSize:"100% 100%",WebkitMaskImage:"url("+src+")",WebkitMaskSize:"100% 100%"};
  const tint=warm?"#ffad59":"#ffcd91";
  return <div style={{position:"relative",height,width:height*rocket.aspect,pointerEvents:"none",transform:"rotate("+tilt+"deg)",...style}}>
    {site&&<div style={{position:"absolute",bottom:"-4%",left:"-40%",width:"180%",height:"10%",background:"radial-gradient(ellipse,#030711df,transparent 67%)",filter:"blur(2px)"}}/>}
    {boost&&<div style={{position:"absolute",left:"-60%",width:"220%",height:"85%",top:"68%",background:"radial-gradient(ellipse,#fff7c3,#ff8514aa 22%,transparent 68%)",mixBlendMode:"screen"}}/>}
    {thrust&&<div style={{position:"absolute",left:"37%",top:"97%",width:"26%",height:boost?"75%":thrust==="brake"?"23%":"36%",background:boost?"linear-gradient(white,#ffd87d,#ff6417,transparent)":"linear-gradient(white,#55cfff,transparent)",clipPath:"polygon(0 0,100% 0,50% 100%)"}}/>}
    <img src={src} alt={rocket.name} draggable={false} style={{width:"100%",height:"100%",filter:site?"brightness("+(0.82-wear*.10)+") saturate(.74) contrast(.94) drop-shadow(1px 0 2px "+tint+"99)":"brightness("+(1-wear*.12)+") drop-shadow(0 0 "+glow+"px "+rocket.color+"88)"}}/>
    {site&&<div style={{...mask,position:"absolute",inset:0,background:"linear-gradient(90deg,#13274999,transparent 48%,"+tint+"80),linear-gradient(0deg,"+(boost?"#fff194":warm?"#fc8b3988":hangar?"#ffac5155":"#ffa24688")+",transparent 40%,#203e6744)"}}/>}
    {wear>0&&<div style={{position:"absolute",inset:0,maskImage:"url("+src+")",maskSize:"100% 100%",WebkitMaskImage:"url("+src+")",WebkitMaskSize:"100% 100%",
      background:["radial-gradient(ellipse at 68% 72%,#160e09ed,transparent 18%)","radial-gradient(ellipse at 33% 49%,#ff9039 1%,#210f06 3%,transparent 20%)","radial-gradient(ellipse at 58% 27%,#ffa549 1%,#311808 4%,transparent 23%)"].slice(0,wear).join(",")}}/>}
  </div>;
}

function wearLevel(uses){ return Math.max(0, Math.min(3, uses|0)); }
const WEAR_LABEL=["全新","輕微戰損","中度戰損","嚴重戰損"];

// Each stage: { name, type }. type maps to one of 4 gameplay engines:
//   "charge" = 蓄力發射 (PreLaunch-style)
//   "tap"    = 時機/連點 (Booster-style)
//   "dodge"  = 衝刺閃避 (debris-style)
//   "land"   = 指針著陸 (orbit-style)
const PLANETS = [
  { id:0, name:"月球", emoji:"🌙", color:"#C0C0C0", unlockRocket:0, baseScore:500, stages:[
    { name:"火箭升空", type:"charge" },
    { name:"推進器分離", type:"tap" },
    { name:"漫步月球", type:"dodge" },
    { name:"建立月球基地", type:"tap" },
    { name:"尋找月球水冰", type:"land" },
  ]},
  { id:1, name:"火星", emoji:"🔴", color:"#EF4444", unlockRocket:1, baseScore:1500, stages:[
    { name:"恐怖七分鐘降落", type:"land" },
    { name:"地下鑽探水源", type:"tap" },
    { name:"遭遇特大沙塵暴", type:"dodge" },
    { name:"太陽能板清理", type:"tap" },
    { name:"奧林帕斯山挑戰", type:"dodge" },
    { name:"尋找遠古生命跡象", type:"tap" },
  ]},
  { id:2, name:"金星", emoji:"🟡", color:"#F59E0B", unlockRocket:1, baseScore:2500, stages:[
    { name:"切入金星軌道", type:"charge" },
    { name:"穿越硫酸雲層", type:"dodge" },
    { name:"高壓著陸抗衡", type:"land" },
    { name:"探測器散熱維護", type:"tap" },
    { name:"火山噴發逃離", type:"dodge" },
    { name:"溫室效應調查", type:"tap" },
    { name:"極限地表逃逸", type:"charge" },
  ]},
  { id:3, name:"木星", emoji:"🟠", color:"#FB923C", unlockRocket:2, baseScore:4500, stages:[
    { name:"強磁場防護", type:"tap" },
    { name:"大紅斑風暴衝浪", type:"dodge" },
    { name:"引力彈弓加速", type:"charge" },
    { name:"冰月亮著陸", type:"land" },
    { name:"穿透厚冰層鑽探", type:"tap" },
    { name:"深海潛艇操控", type:"dodge" },
    { name:"尋找深海熱泉生命", type:"tap" },
    { name:"核心壓力逃離", type:"charge" },
  ]},
  { id:4, name:"土星", emoji:"🪐", color:"#D97706", unlockRocket:3, baseScore:7000, stages:[
    { name:"土星環外圍減速", type:"tap" },
    { name:"冰塊障礙生死時速", type:"dodge" },
    { name:"光環塵埃收集", type:"tap" },
    { name:"穿越泰坦大氣層", type:"dodge" },
    { name:"甲烷湖泊降落", type:"land" },
    { name:"液態甲烷航行", type:"dodge" },
    { name:"尋找碳氫生命", type:"tap" },
    { name:"間歇泉噴發躲避", type:"dodge" },
    { name:"光環核心逃逸", type:"charge" },
  ]},
  { id:5, name:"天王星", emoji:"🔵", color:"#7DD3FC", unlockRocket:3, baseScore:11000, stages:[
    { name:"側向軌道切入", type:"charge" },
    { name:"冰晶風暴穿越", type:"dodge" },
    { name:"鑽石海洋探測", type:"tap" },
    { name:"極低溫能源調配", type:"tap" },
    { name:"天王星環碎石陣", type:"dodge" },
    { name:"降落米蘭達衛星", type:"land" },
    { name:"大峽谷極限滑翔", type:"dodge" },
    { name:"磁場異常修正", type:"tap" },
    { name:"微弱陽光採集", type:"tap" },
    { name:"啟動深空加速", type:"charge" },
  ]},
  { id:6, name:"海王星", emoji:"🔵", color:"#3B82F6", unlockRocket:4, baseScore:16000, stages:[
    { name:"超音速風暴逆風行", type:"dodge" },
    { name:"捕捉大黑斑", type:"land" },
    { name:"高壓鑽石雨收集", type:"tap" },
    { name:"軌道修正偏離", type:"tap" },
    { name:"極寒系統除冰", type:"tap" },
    { name:"降落海衛一", type:"land" },
    { name:"氮氣冰火山躲避", type:"dodge" },
    { name:"微弱光線雷達導航", type:"dodge" },
    { name:"深空通訊天線修復", type:"tap" },
    { name:"冰層塌陷逃生", type:"charge" },
    { name:"折返！目標太陽", type:"charge" },
  ]},
  { id:7, name:"太陽", emoji:"☀️", color:"#FB7185", unlockRocket:4, isBoss:true, baseScore:50000, stages:[
    { name:"耐熱護盾全開", type:"tap" },
    { name:"日冕物質拋射衝刺", type:"dodge" },
    { name:"太陽風暴電磁修復", type:"tap" },
    { name:"太陽能極限充電", type:"tap" },
    { name:"強行進入太陽黑子", type:"land" },
    { name:"測量太陽耀斑", type:"tap" },
    { name:"重力井深淵掙扎", type:"tap" },
    { name:"日珥穿梭", type:"dodge" },
    { name:"光球層穿透", type:"dodge" },
    { name:"量子數據傳輸", type:"tap" },
    { name:"熔毀倒數逃離", type:"charge" },
    { name:"夸父追日", type:"charge" },
  ]},
];

// Cumulative clear-score needed to conquer each planet (and unlock the next).
// Rises with difficulty: moon two 80% passes (160) clears it; later planets need more.
const UNLOCK_THRESHOLD = [150, 180, 210, 250, 290, 330, 380, 999];

// ═══ SKINNING ═══════════════════════════════════════════════════════════════
// Per-planet visual theme: background sky, star tint, and the look of the
// "dodge" obstacles for that planet. Lets the same 4 engines feel different.
// debris.render(d) returns inline style for a falling-hazard chip.
const PLANET_THEME = {
  0: { sky:["#0a0a14","#1a1a26"], star:"#ffffff", debris:{ img:"/assets/obs_moon_rock.png" } },
  1: { sky:["#3a1508","#5a2410"], star:"#ffcaa0", debris:{ img:"/assets/obs_mars_dust.png" } },
  2: { sky:["#3a3000","#5a4a08","#2a2200"], star:"#fff0a0", debris:{ img:"/assets/obs_venus_acid.png" } },
  3: { sky:["#3a2510","#5a3a1a","#2a1a08"], star:"#ffd9a0", debris:{ img:"/assets/obs_jupiter_storm.png" } },
  4: { sky:["#1a1a2e","#2a2a40"], star:"#e0e8ff", debris:{ img:"/assets/obs_saturn_ice.png" } },
  5: { sky:["#0a2a3a","#143a4a"], star:"#c0f0ff", debris:{ img:"/assets/obs_uranus_crystal.png" } },
  6: { sky:["#0a1a4a","#102a5a"], star:"#a0c0ff", debris:{ img:"/assets/obs_neptune_vortex.png" } },
  7: { sky:["#4a1500","#6a2a00","#3a1000"], star:"#ffd060", debris:{ img:"/assets/obs_sun_plasma.png" } },
};
function themeOf(planetId){ return PLANET_THEME[planetId] || PLANET_THEME[0]; }

// Second layer: specific tasks get their own obstacle art (overrides planet default).
const OBSTACLE_SKINS = {
  "遭遇特大沙塵暴": { img:"/assets/task_mars_sandstorm.png" },
  "奧林帕斯山挑戰": { img:"/assets/task_mars_lava_rock.png" },
  "穿越硫酸雲層":   { img:"/assets/task_venus_sulfuric_cloud.png" },
  "火山噴發逃離":   { img:"/assets/task_mars_lava_rock.png" },
  "大紅斑風暴衝浪": { img:"/assets/task_jupiter_red_spot.png" },
  "冰塊障礙生死時速": { img:"/assets/task_saturn_ring_ice.png" },
  "冰晶風暴穿越":   { img:"/assets/task_uranus_ice_blade.png" },
  "天王星環碎石陣": { img:"/assets/task_uranus_dark_rock.png" },
  "超音速風暴逆風行": { img:"/assets/task_neptune_wind_blade.png" },
  "氮氣冰火山躲避": { img:"/assets/task_neptune_nitrogen_ice.png" },
  "日冕物質拋射衝刺": { img:"/assets/task_sun_corona_plasma.png" },
  "光球層穿透":     { img:"/assets/task_sun_granulation.png" },
  "日珥穿梭":       { img:"/assets/task_sun_prominence.png" },
};
// Resolve obstacle art: specific task art > planet default.
function debrisSkinFor(planet, stageName){ return OBSTACLE_SKINS[stageName] || themeOf(planet.id).debris; }

const ITEMS = [
  { id:"radar",       name:"天氣雷達", emoji:"📡", img:"/assets/gear7-radar.webp",         color:C.blue,   desc:"雲層移速 -50%",   effect:"slowCloud"   },
  { id:"shield",      name:"護盾",     emoji:"🛡️", img:"/assets/gear7-shield.webp",        color:C.green,  desc:"閃避多一格 HP",   effect:"extraHp"     },
  { id:"retry",       name:"重試卡",   emoji:"🔄", img:"/assets/gear7-retry.webp",       color:C.amber,  desc:"失敗自動觸發重試", effect:"retry"       },
  { id:"widen",       name:"精準導引", emoji:"🎯", img:"/assets/gear7-widen.webp",     color:C.purpleL,desc:"發射缺口 +40%",   effect:"widenGap"    },
  { id:"lightning",   name:"避雷針",   emoji:"⚡", img:"/assets/gear7-lightning.webp", color:"#F472B6",desc:"免疫閃電一次",    effect:"noLightning" },
  { id:"slowland",    name:"著陸緩速", emoji:"🛬", img:"/assets/gear7-slowland.webp",     color:"#34D399",desc:"著陸指針速度 -60%", effect:"slowLand"    },
];
const MAX_INVENTORY = 10;  // 最多持有道具數
// 每個道具適用的關卡類型（undefined = 全關適用）
const ITEM_STAGE_TYPES = {
  radar:     ["charge"],              // 天氣雷達：只在發射關有效（雲層）
  shield:    ["dodge"],               // 護盾：只在閃避關有效
  // retry 不在這裡：失敗時自動觸發，不需玩家手動選
  widen:     ["charge"],              // 精準導引：只在發射關有效
  lightning: ["charge","dodge"],      // 避雷針：發射關和大氣層閃避關
  slowland:  ["land"],                // 著陸緩速：只在著陸關有效
};
const MAX_AD_PER_DAY = 3; // 每天可看廣告次數

// 今天已看廣告次數（用 localStorage 跨 session 記錄）
function getAdCount() {
  try {
    const raw = localStorage.getItem("tminus_ad");
    if (!raw) return { count:0, date:"" };
    return JSON.parse(raw);
  } catch(e) { return { count:0, date:"" }; }
}
function saveAdCount(count) {
  const date = new Date().toDateString();
  try { localStorage.setItem("tminus_ad", JSON.stringify({ count, date })); } catch(e) {}
}
function todayAdCount() {
  const { count, date } = getAdCount();
  if (date !== new Date().toDateString()) return 0; // 新的一天重置
  return count;
}
function addAdCount() {
  const c = todayAdCount();
  saveAdCount(c + 1);
}

// ─── 玩家暱稱 ────────────────────────────────────────────────────────────────
const PLAYER_NAME_KEY = "tminus_player_name";
function getPlayerName() { try { return localStorage.getItem(PLAYER_NAME_KEY)||""; } catch(e){ return ""; } }
function savePlayerName(n) { try { localStorage.setItem(PLAYER_NAME_KEY, n); } catch(e){} }

function NameInputModal({ onConfirm }) {
  const [name,setName]=useState(getPlayerName());
  return (
    <div style={{ position:"fixed",inset:0,zIndex:200,background:"rgba(0,0,0,0.92)",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"system-ui" }}>
      <div style={{ background:"#0a0f1e",border:"1px solid rgba(255,255,255,0.1)",borderRadius:20,padding:"32px 28px",width:300,textAlign:"center" }}>
        <div style={{ fontSize:32,marginBottom:12 }}>🚀</div>
        <div style={{ fontSize:16,fontWeight:800,marginBottom:6,color:"#E8EDF2" }}>設定你的暱稱</div>
        <div style={{ fontSize:11,color:"rgba(255,255,255,0.4)",marginBottom:20 }}>排行榜將顯示此名稱</div>
        <input value={name} onChange={e=>setName(e.target.value.slice(0,12))} placeholder="輸入暱稱（最多12字）" maxLength={12}
          style={{ width:"100%",background:"rgba(255,255,255,0.06)",border:"1px solid rgba(255,255,255,0.15)",borderRadius:10,padding:"10px 14px",color:"#E8EDF2",fontSize:14,outline:"none",boxSizing:"border-box",marginBottom:16,fontFamily:"system-ui" }}/>
        <button onClick={()=>{ if(name.trim()){ savePlayerName(name.trim()); onConfirm(name.trim()); } }} disabled={!name.trim()}
          style={{ width:"100%",padding:"13px 0",background:name.trim()?"linear-gradient(135deg,#F5A623,#FF8C00)":"rgba(255,255,255,0.1)",border:"none",borderRadius:12,color:name.trim()?"#000":"rgba(255,255,255,0.3)",fontSize:14,fontWeight:800,cursor:name.trim()?"pointer":"not-allowed" }}>
          確認
        </button>
      </div>
    </div>
  );
}

// ─── 排行榜頁面 ──────────────────────────────────────────────────────────────
function LeaderboardPage({ mode="survival", planetId=0, planetName="", onBack }) {
  const [tab,setTab]=useState(mode==="survival"?"survival":"mission");
  const [selectedPlanet,setSelectedPlanet]=useState(mode==="mission"?{id:planetId,name:planetName,emoji:PLANETS[planetId]?.emoji||""}:null);
  const [scores,setScores]=useState([]);
  const [loading,setLoading]=useState(false);

  useEffect(()=>{
    if(tab==="survival"){
      setLoading(true); setScores([]);
      getSurvivalLeaderboard(10).then(s=>{ setScores(s); setLoading(false); }).catch(()=>setLoading(false));
    } else if(tab==="mission" && selectedPlanet){
      setLoading(true); setScores([]);
      getMissionLeaderboard(selectedPlanet.id,10).then(s=>{ setScores(s); setLoading(false); }).catch(()=>setLoading(false));
    }
  },[tab,selectedPlanet]);

  return (
    <div style={{ background:"#010208",height:"100%",maxHeight:"100%",fontFamily:"system-ui",color:"#E8EDF2",display:"flex",flexDirection:"column",position:"relative",overflow:"hidden" }}>
      <StarsBg density={1.2}/>
      {/* Header */}
      <div style={{ padding:"14px 20px 0",display:"flex",alignItems:"center",gap:10,position:"relative",zIndex:2 }}>
        <button onClick={onBack} style={{ background:"none",border:"none",color:"#7A8EA0",fontSize:22,cursor:"pointer",padding:0 }}>←</button>
        <span style={{ fontWeight:700,fontSize:13,letterSpacing:1,fontFamily:"monospace" }}>排行榜</span>
      </div>
      {/* Tab 切換 */}
      <div style={{ display:"flex",gap:8,padding:"10px 16px",position:"relative",zIndex:2,borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
        <button onClick={()=>{ setTab("survival"); setSelectedPlanet(null); }}
          style={{ flex:1,padding:"8px 0",borderRadius:10,border:`1px solid ${tab==="survival"?"rgba(52,211,153,0.5)":"rgba(255,255,255,0.08)"}`,background:tab==="survival"?"rgba(52,211,153,0.12)":"transparent",color:tab==="survival"?"#34D399":"rgba(255,255,255,0.4)",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"monospace",display:"flex",alignItems:"center",justifyContent:"center",gap:6 }}>
          <img src="/assets/ui_rocket_launch.png" alt="" style={{width:14,height:14,objectFit:"contain"}}/> 生存挑戰
        </button>
        <button onClick={()=>setTab("mission")}
          style={{ flex:1,padding:"8px 0",borderRadius:10,border:`1px solid ${tab==="mission"?"rgba(245,166,35,0.5)":"rgba(255,255,255,0.08)"}`,background:tab==="mission"?"rgba(245,166,35,0.1)":"transparent",color:tab==="mission"?"#F5A623":"rgba(255,255,255,0.4)",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"monospace",display:"flex",alignItems:"center",justifyContent:"center",gap:6 }}>
          <img src="/assets/ui_trophy.png" alt="" style={{width:14,height:14,objectFit:"contain"}}/> 星球任務
        </button>
      </div>

      <div style={{ flex:1,overflowY:"auto",WebkitOverflowScrolling:"touch",padding:"12px 16px 40px",position:"relative",zIndex:2 }}>
        {/* 星球任務：先選星球 */}
        {tab==="mission" && !selectedPlanet && (
          <div>
            <div style={{ fontSize:9,color:"rgba(255,255,255,0.3)",letterSpacing:2,fontFamily:"monospace",marginBottom:12 }}>選擇星球查看排行榜</div>
            {PLANETS.map(p=>(
              <button key={p.id} onClick={()=>setSelectedPlanet(p)}
                style={{ width:"100%",display:"flex",alignItems:"center",gap:12,padding:"12px 14px",marginBottom:8,background:"rgba(255,255,255,0.04)",border:`1px solid ${p.color}33`,borderRadius:12,cursor:"pointer",textAlign:"left" }}>
                <span style={{ fontSize:28 }}>{p.emoji}</span>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:13,fontWeight:700,color:"#E8EDF2" }}>{p.name}</div>
                  <div style={{ fontSize:10,color:"rgba(255,255,255,0.3)",fontFamily:"monospace" }}>{p.stages.length} 段任務</div>
                </div>
                <span style={{ color:p.color,fontSize:14 }}>▶</span>
              </button>
            ))}
          </div>
        )}

        {/* 星球任務：已選星球，顯示返回和榜單 */}
        {tab==="mission" && selectedPlanet && (
          <div>
            <button onClick={()=>{ setSelectedPlanet(null); setScores([]); }}
              style={{ display:"flex",alignItems:"center",gap:6,background:"none",border:"none",color:"rgba(255,255,255,0.4)",fontSize:12,cursor:"pointer",padding:"0 0 12px",fontFamily:"monospace" }}>
              ← {selectedPlanet.emoji} {selectedPlanet.name} 任務榜
            </button>
            {loading&&<div style={{ textAlign:"center",color:"rgba(255,255,255,0.3)",padding:40,fontFamily:"monospace" }}>載入中...</div>}
            {!loading&&scores.length===0&&<div style={{ textAlign:"center",color:"rgba(255,255,255,0.3)",padding:40,fontFamily:"monospace" }}>尚無紀錄</div>}
            {scores.map((s,i)=>(
              <div key={s._id||i} style={{ display:"flex",alignItems:"center",gap:12,padding:"12px 14px",marginBottom:8,background:"rgba(255,255,255,0.04)",border:`1px solid ${i===0?"rgba(245,166,35,0.4)":i===1?"rgba(192,192,192,0.3)":i===2?"rgba(205,127,50,0.3)":"rgba(255,255,255,0.06)"}`,borderRadius:12 }}>
                <div style={{ width:28,textAlign:"center" }}>
                  {i===0?<img src="/assets/ui_gold_medal.png" alt="" style={{width:24,height:24,objectFit:"contain"}}/>:i===1?<img src="/assets/ui_silver_medal.png" alt="" style={{width:24,height:24,objectFit:"contain"}}/>:i===2?<img src="/assets/ui_bronze_medal.png" alt="" style={{width:24,height:24,objectFit:"contain"}}/>:<span style={{fontSize:12,color:"rgba(255,255,255,0.3)",fontFamily:"monospace",fontWeight:900}}>{i+1}</span>}
                </div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:13,fontWeight:700 }}>{s.name}</div>
                  <div style={{ fontSize:10,color:"rgba(255,255,255,0.3)",fontFamily:"monospace",marginTop:2 }}>{s.pct}% 達成</div>
                </div>
                <div style={{ fontSize:16,fontWeight:900,color:"#F5A623",fontFamily:"monospace" }}>{s.score?.toLocaleString()}</div>
              </div>
            ))}
          </div>
        )}

        {/* 生存挑戰榜 */}
        {tab==="survival" && (
          <div>
            {loading&&<div style={{ textAlign:"center",color:"rgba(255,255,255,0.3)",padding:40,fontFamily:"monospace" }}>載入中...</div>}
            {!loading&&scores.length===0&&<div style={{ textAlign:"center",color:"rgba(255,255,255,0.3)",padding:40,fontFamily:"monospace" }}>尚無紀錄</div>}
            {scores.map((s,i)=>(
              <div key={s._id||i} style={{ display:"flex",alignItems:"center",gap:12,padding:"12px 14px",marginBottom:8,background:"rgba(255,255,255,0.04)",border:`1px solid ${i===0?"rgba(245,166,35,0.4)":i===1?"rgba(192,192,192,0.3)":i===2?"rgba(205,127,50,0.3)":"rgba(255,255,255,0.06)"}`,borderRadius:12 }}>
                <div style={{ width:28,textAlign:"center" }}>
                  {i===0?<img src="/assets/ui_gold_medal.png" alt="" style={{width:24,height:24,objectFit:"contain"}}/>:i===1?<img src="/assets/ui_silver_medal.png" alt="" style={{width:24,height:24,objectFit:"contain"}}/>:i===2?<img src="/assets/ui_bronze_medal.png" alt="" style={{width:24,height:24,objectFit:"contain"}}/>:<span style={{fontSize:12,color:"rgba(255,255,255,0.3)",fontFamily:"monospace",fontWeight:900}}>{i+1}</span>}
                </div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:13,fontWeight:700 }}>{s.name}</div>
                  <div style={{ fontSize:10,color:"rgba(255,255,255,0.3)",fontFamily:"monospace",marginTop:2 }}>{s.elapsed}s · Wave {s.wave}</div>
                </div>
                <div style={{ fontSize:16,fontWeight:900,color:"#F5A623",fontFamily:"monospace" }}>{s.score?.toLocaleString()}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── 生存挑戰 ─────────────────────────────────────────────────────────────────
const SURVIVAL_DEBRIS_SKINS=["/assets/obs_moon_rock.png","/assets/obs_mars_dust.png","/assets/obs_jupiter_storm.png","/assets/obs_saturn_ice.png","/assets/obs_sun_plasma.png"];

function SurvivalResult({ score,elapsed,wave,rocket,onBack,onRestart,onShowLeaderboard }) {
  const [name,setName]=useState(getPlayerName());
  const [rank,setRank]=useState(null);
  const [uploading,setUploading]=useState(false);
  const [uploaded,setUploaded]=useState(false);

  const doUpload=()=>{
    if(!name.trim()||uploading)return;
    savePlayerName(name.trim());
    setUploading(true);
    uploadSurvivalScore({ name:name.trim(),score,elapsed,wave,rocketId:rocket?.id??0 })
      .then(r=>{ setRank(r); setUploaded(true); setUploading(false); })
      .catch(()=>{ setUploaded(true); setUploading(false); });
  };

  return (
    <div style={{ position:"absolute",inset:0,zIndex:50,background:"rgba(0,0,0,0.93)",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"system-ui" }}>
      <div style={{ textAlign:"center",padding:"0 24px",width:"100%",maxWidth:320 }}>
        <img src="/assets/ui_explosion.png" alt="" style={{width:80,height:80,objectFit:"contain",marginBottom:8}}/>
        <div style={{ fontSize:22,fontWeight:800,color:"#EF4444",marginBottom:4 }}>火箭墜毀！</div>
        <div style={{ background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:16,padding:"20px 24px",marginBottom:12 }}>
          <div style={{ display:"flex",justifyContent:"space-between",marginBottom:12 }}>
            <div><div style={{ fontSize:9,color:"rgba(255,255,255,0.35)",letterSpacing:1 }}>存活時間</div><div style={{ fontSize:32,fontWeight:900,color:"#34D399",fontFamily:"monospace" }}>{elapsed}s</div></div>
            <div style={{ textAlign:"right" }}><div style={{ fontSize:9,color:"rgba(255,255,255,0.35)",letterSpacing:1 }}>波次</div><div style={{ fontSize:32,fontWeight:900,color:"#F5A623",fontFamily:"monospace" }}>W{wave}</div></div>
          </div>
          <div style={{ borderTop:"1px solid rgba(255,255,255,0.06)",paddingTop:12,marginBottom:12 }}>
            <div style={{ fontSize:9,color:"rgba(255,255,255,0.35)",letterSpacing:1,marginBottom:4 }}>總分</div>
            <div style={{ fontSize:28,fontWeight:900,color:"#E8EDF2",fontFamily:"monospace" }}>{score.toLocaleString()}</div>
          </div>
          {!uploaded ? (
            <div>
              <div style={{ fontSize:10,color:"rgba(255,255,255,0.4)",marginBottom:6,fontFamily:"monospace" }}>輸入名字上傳排行榜</div>
              <div style={{ display:"flex",gap:8 }}>
                <input value={name} onChange={e=>setName(e.target.value.slice(0,12))} placeholder="你的名字" maxLength={12}
                  style={{ flex:1,background:"rgba(255,255,255,0.08)",border:"1px solid rgba(255,255,255,0.15)",borderRadius:8,padding:"8px 10px",color:"#E8EDF2",fontSize:13,outline:"none",fontFamily:"system-ui" }}/>
                <button onClick={doUpload} disabled={!name.trim()||uploading}
                  style={{ padding:"8px 14px",background:name.trim()&&!uploading?"linear-gradient(135deg,#F5A623,#FF8C00)":"rgba(255,255,255,0.1)",border:"none",borderRadius:8,color:name.trim()&&!uploading?"#000":"rgba(255,255,255,0.3)",fontSize:12,fontWeight:800,cursor:name.trim()&&!uploading?"pointer":"not-allowed" }}>
                  {uploading?"...":"立刻留名"}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ fontSize:13,color:"#F5A623",fontWeight:700,fontFamily:"monospace" }}>
              {rank ? `🏆 全球第 ${rank} 名` : "✅ 已上傳"}
            </div>
          )}
        </div>
        <div style={{ display:"flex",gap:10 }}>
          <button onClick={onBack} style={{ flex:1,background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:12,padding:"13px 0",color:"rgba(255,255,255,0.6)",fontSize:13,cursor:"pointer" }}>返回</button>
          <button onClick={onRestart} style={{ flex:1,background:"rgba(52,211,153,0.15)",border:"1px solid rgba(52,211,153,0.4)",borderRadius:12,padding:"13px 0",color:"#34D399",fontSize:13,fontWeight:700,cursor:"pointer" }}>再挑戰</button>
          <button onClick={()=>onShowLeaderboard("survival")} style={{ flex:1,background:"linear-gradient(135deg,#F5A623,#FF8C00)",border:"none",borderRadius:12,padding:"13px 0",color:"#000",fontSize:13,fontWeight:800,cursor:"pointer" }}><img src="/assets/ui_trophy.png" alt="" style={{width:16,height:16,objectFit:"contain",verticalAlign:"middle",marginRight:4}}/> 榜單</button>
        </div>
      </div>
    </div>
  );
}

function Meteor({d}){
  return <div style={{position:"absolute",left:d.x-d.size/2,top:d.y-d.size/2,width:d.size,height:d.size,zIndex:6,pointerEvents:"none"}}>
    <div style={{position:"absolute",bottom:"50%",left:"19%",width:"62%",height:"155%",background:"linear-gradient(transparent,#ffa45275)",filter:"blur(4px)"}}/>
    <div style={{position:"absolute",inset:"-6%",transform:"rotate("+d.rot+"deg)",filter:"drop-shadow(0 3px 3px #100913c9)",background:"url(/assets/rocks7.webp) "+(d.id%2)*100+"% "+(Math.floor(d.id/2)%2)*100+"% /200% 200%"}}/>
  </div>;
}

function Sling({planet,rocket,wear,stageIndex,totalStages,stageName,onBack,onComplete,onFail,activeItem,pausedRef,deficit}){
  const [angle,setAngle]=useState(160);
  const [outcome,setOutcome]=useState("");
  const flight=useRef({angle:160,held:false,done:false});
  const half=activeItem==="widen"?25:18;
  const rate=(activeItem==="radar"?39:78)*(1+.12*deficit);
  function finish(win){
    const f=flight.current;
    if(f.done)return;
    f.done=true;
    setOutcome(win?"成功加速":"錯過軌道窗口");
    if(win)SFX.ignition();else SFX.cloudHit();
    f.timer=setTimeout(()=>win?onComplete({score:300}):onFail("錯過軌道窗口"),720);
  }
  useEffect(()=>{
    const f=flight.current,clk=makeFrameClock();
    Music.play("space");
    function tick(){
      const dt=clk()/60;
      if(f.held&&!pausedRef.current&&!f.done){
        f.angle-=rate*dt;setAngle(f.angle);
        if(f.angle < -half)finish(false);
      }
      if(!f.done)f.frame=requestAnimationFrame(tick);
    }
    tick();
    return ()=>{cancelAnimationFrame(f.frame);clearTimeout(f.timer);};
  },[]);
  function start(e){
    if(flight.current.done||flight.current.held||pausedRef.current)return;
    if(e.pointerId!==undefined)e.currentTarget.setPointerCapture(e.pointerId);
    flight.current.held=true;
  }
  function release(){
    const f=flight.current;
    if(f.held&&!f.done)finish(Math.abs(f.angle)<=half);
  }
  const a=angle*Math.PI/180,arc=half*Math.PI/180;
  return <div style={{position:"absolute",inset:0,background:"url(/assets/space7.webp) left center/200% 100%",color:"white",textAlign:"center"}}>
    <StageHUD {...{planet,stageIndex,totalStages,stageName,onBack}} score={0}/>
    <svg width="390" height="610" style={{pointerEvents:"none"}}>
      <ellipse cx="195" cy="315" rx="161" ry="190" stroke="#82eaff" fill="none" strokeDasharray="3 5"/>
      <path d={`M${195+161*Math.cos(arc)},${315+190*Math.sin(arc)} A161 190 0 0 0 ${195+161*Math.cos(arc)},${315-190*Math.sin(arc)}`} stroke="#55ffc1" strokeWidth="9" fill="none"/>
      <path d="M356 315 Q370 145 168 92" fill="none" stroke="#92ffdc" strokeDasharray="4 6"/>
    </svg>
    <div style={{position:"absolute",left:195+161*Math.cos(a),top:315+190*Math.sin(a),transform:"translate(-50%,-50%) rotate("+angle+"deg)",pointerEvents:"none"}}>
      <RocketImg rocket={rocket} wear={wear} height={77} glow={6}/>
    </div>
    <button style={{position:"absolute",inset:"65px 0 0",width:"100%",touchAction:"none",background:"transparent",border:0,color:"#fffaed",font:"600 17px system-ui",display:"flex",alignItems:"flex-end",justifyContent:"center",paddingBottom:60,userSelect:"none"}}
      onPointerDown={start} onPointerUp={release} onPointerCancel={release}
      onKeyDown={e=>{if(e.key===" "||e.key==="Enter")start(e)}} onKeyUp={e=>{if(e.key===" "||e.key==="Enter")release()}}>
      {outcome||"按住入軌，抵達綠色弧線時放開"}
    </button>
  </div>;
}

function PowerPick({wave,choose}){
  const [pick,setPick]=useState(0);
  const options=[["能量護盾","抵擋一次撞擊","shield"],["時間扭曲","隕石減速 15%","slowland"],["資源磁鐵","擴大能源吸附範圍","radar"]];
  return <div style={{position:"absolute",inset:0,zIndex:48,color:"white",textAlign:"center",background:"linear-gradient(#030e1c66,#021121eb 32%,#061323dd),url(/assets/space7.webp) right center/200% 100%"}}>
    <h2 style={{marginTop:95}}>第 {wave-1} 波完成</h2>
    <p>選擇一項強化 · 持續至下一波結束</p>
    {options.map(([title,description,icon],i)=><button key={title} aria-pressed={pick===i} onClick={()=>setPick(i)} style={{display:"flex",alignItems:"center",margin:"10px auto",gap:26,width:278,height:103,background:"none",color:"white",border:0,textAlign:"left",fontSize:18,cursor:"pointer"}}>
      <img alt="" src={"/assets/gear7-"+icon+".webp"} style={{width:64,padding:6,borderRadius:"50%",outline:pick===i?"2px dashed #5deaf8":"none"}}/>
      <span>{title}<small style={{display:"block",marginTop:6,color:"#b1d4eb",fontSize:14}}>{description}</small></span>
    </button>)}
    <button onClick={()=>choose(pick)} style={{fontSize:20,color:"white",border:0,width:"90%",height:65,cursor:"pointer",background:"radial-gradient(ellipse closest-side,#3f86b277,transparent)"}}>確認強化 〉</button>
  </div>;
}


function SurvivalMode({ rocket,wear=3,onBack,onRestart,onShowLeaderboard }) {
  const power=useRef({paused:false,pick:-1,energy:0,shield:false});
  const [choosing,setChoosing]=useState(false);
  const choose=pick=>{
    power.current={paused:false,pick,energy:power.current.energy,shield:pick===0||!!power.current.earned};
    setChoosing(false);SFX.uiTap();
  };
  const [rocketX,setRocketX]=useState(GW/2);
  const [elapsed,setElapsed]=useState(0);
  const [wave,setWave]=useState(1);
  const [debris,setDebris]=useState([]);
  const [hitFlash,setHitFlash]=useState(false);
  const [dead,setDead]=useState(false);
  const [score,setScore]=useState(0);
  const [finalElapsed,setFinalElapsed]=useState(0);
  const [finalWave,setFinalWave]=useState(1);
  const rocketXRef=useRef(GW/2),targetXRef=useRef(GW/2);
  const debrisRef=useRef([]),nextId=useRef(0);
  const doneRef=useRef(false),elapsedRef=useRef(0),waveRef=useRef(1);
  const frameRef=useRef(null),timerRef=useRef(null),spawnRef=useRef(null),containerRef=useRef(null);

  useEffect(()=>{
    doneRef.current = false; // 確保每次 mount 都重置
    Music.play("flying");
    const getWave=()=>Math.min(10,Math.floor(elapsedRef.current/30)+1);
    const getInterval=()=>Math.max(180,800-getWave()*80);
    const getFallSpeed=()=>2.5+getWave()*0.45;
    const spawn=()=>{
      if(doneRef.current)return;
      if(power.current.paused){spawnRef.current=setTimeout(spawn,150);return;}
      const size=24+Math.random()*32;
      const skin=SURVIVAL_DEBRIS_SKINS[Math.floor(Math.random()*SURVIVAL_DEBRIS_SKINS.length)];
      debrisRef.current.push({ energy:nextId.current%5===3,id:nextId.current++,skin,x:30+Math.random()*(GW-60),y:-size,size,vx:(Math.random()-0.5)*1.8,vy:getFallSpeed()*(0.8+Math.random()*0.5),rot:Math.random()*360,vr:(Math.random()-0.5)*7 });
      spawnRef.current=setTimeout(spawn,getInterval()*(0.6+Math.random()*0.8));
    };
    spawn();
    const clk=makeFrameClock();
    const tick=()=>{
      if(doneRef.current)return;
      const k=clk();
      if(power.current.paused){frameRef.current=requestAnimationFrame(tick);return;}
      rocketXRef.current+=(targetXRef.current-rocketXRef.current)*easeK(0.22,k);
      rocketXRef.current=Math.max(24,Math.min(GW-24,rocketXRef.current));
      setRocketX(rocketXRef.current);
      const rx=rocketXRef.current,ry=ROCKET_SCREEN_Y;
      let hit=false;
      debrisRef.current=debrisRef.current.filter(d=>{
        d.x+=d.vx*k; d.y+=d.vy*k*(power.current.pick===1?.85:1); d.rot+=d.vr*k;
        const dx=d.x-rx,dy=d.y-ry,dist=Math.sqrt(dx*dx+dy*dy);
        if(d.energy){
          if(power.current.pick===2&&dist<145)d.x+=(rx-d.x)*easeK(.14,k);
          if(dist<(power.current.pick===2?83:34)){
            const p=power.current;
            if(++p.energy>=3){p.earned=true;p.shield=true;p.energy=0;}
            SFX.uiTap();return false;
          }
          return d.y<GH+60;
        }
        if(dist<d.size*0.5+22&&!d.hit){ d.hit=true; hit=true; return false; }
        return d.y<GH+60;
      });
      setDebris([...debrisRef.current]);
      if(hit&&power.current.shield){power.current.earned=false;power.current.shield=false;hit=false;SFX.cloudHit();}
      if(hit){
        doneRef.current=true;
        cancelAnimationFrame(frameRef.current); clearInterval(timerRef.current); clearTimeout(spawnRef.current);
        SFX.missionFail(); setHitFlash(true);
        const fe=elapsedRef.current,fw=Math.floor(fe/30)+1;
        setFinalElapsed(fe); setFinalWave(fw); setScore(Math.round(fe*10+Math.min(10,fw)*50));
        setTimeout(()=>setDead(true),600);
        return;
      }
      frameRef.current=requestAnimationFrame(tick);
    };
    frameRef.current=requestAnimationFrame(tick);
    timerRef.current=setInterval(()=>{
      if(power.current.paused||doneRef.current)return;
      elapsedRef.current+=1; setElapsed(elapsedRef.current);
      const w=Math.floor(elapsedRef.current/30)+1;
      if(elapsedRef.current%30===0){power.current.paused=true;setChoosing(true); waveRef.current=w; setWave(w); SFX.stageComplete(); }
    },1000);
    return()=>{
      doneRef.current=true;
      cancelAnimationFrame(frameRef.current);
      clearInterval(timerRef.current);
      clearTimeout(spawnRef.current);
      debrisRef.current=[];
      elapsedRef.current=0;
      waveRef.current=1;
    };
  },[]);

  const setTargetFromClientX=(clientX)=>{
    const el=containerRef.current; if(!el)return;
    const rect=el.getBoundingClientRect();
    targetXRef.current=Math.max(24,Math.min(GW-24,(clientX-rect.left)*(GW/rect.width)));
  };
  const onTouchStart=(e)=>{ e.preventDefault(); setTargetFromClientX(e.touches[0].clientX); };
  const onTouchMove=(e)=>{ e.preventDefault(); if(e.touches[0]) setTargetFromClientX(e.touches[0].clientX); };
  if(choosing)return <PowerPick wave={Math.floor(elapsed/30)+1} choose={choose}/>;
  const waveColor=wave<=3?"#34D399":wave<=6?"#F5A623":"#EF4444";

  return (
    <div ref={containerRef}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove}
      onMouseDown={e=>setTargetFromClientX(e.clientX)}
      onMouseMove={e=>{ if(e.buttons) setTargetFromClientX(e.clientX); }}
      style={{ position:"relative",width:GW,maxWidth:"100%",height:GH,overflow:"hidden",userSelect:"none",fontFamily:"system-ui",touchAction:"none",background:"linear-gradient(180deg,#06060F,#0a1020)",margin:"0 auto" }}>
      <div style={{position:"absolute",inset:0,background:"url(/assets/space7.webp) right center/200% 100%"}}/>
      {hitFlash&&<div style={{ position:"absolute",inset:0,background:"rgba(239,68,68,0.35)",zIndex:30,pointerEvents:"none" }}/>}
      {debris.map(d=>d.energy?<div key={d.id} style={{position:"absolute",left:d.x-9,top:d.y-9,width:18,height:18,borderRadius:"50%",boxShadow:"0 0 12px #fdaf31",background:"#ffb32d",color:"#372100",textAlign:"center"}}>ϟ</div>:<Meteor key={d.id} d={d}/>)}
      <div style={{position:"absolute",bottom:32,width:"100%",textAlign:"center",color:"#ffe6ad"}}>能源 {power.current.energy} / 3 · 集滿獲得護盾</div>
      {power.current.shield&&<div style={{position:"absolute",left:rocketX-76,top:ROCKET_SCREEN_Y-76,width:152,height:152,border:"1px solid #77ffef",borderRadius:"50%",boxShadow:"inset 0 0 28px #50f9ffaa",zIndex:7}}/>}
      <div style={{ position:"absolute",left:rocketX,top:ROCKET_SCREEN_Y-58,transform:"translateX(-50%)",zIndex:8 }}>
        <RocketImg rocket={rocket} wear={wear} height={130} glow={14}/>
      </div>
      <div style={{ position:"absolute",top:0,left:0,right:0,padding:"10px 16px",background:"linear-gradient(180deg,rgba(0,0,0,0.7),transparent)",zIndex:20,display:"flex",alignItems:"center",gap:10 }}>
        <button onClick={onBack} style={{ background:"none",border:"none",color:"rgba(255,255,255,0.45)",fontSize:20,cursor:"pointer",padding:0 }}>←</button>
        <div style={{ flex:1 }}>
          <div style={{ fontSize:15,color:"#fff",letterSpacing:2,fontFamily:"monospace" }}>生存挑戰</div>
          <div style={{ fontSize:11,color:waveColor,fontWeight:700,fontFamily:"monospace" }}>第 {Math.floor(elapsed/30)+1} 波{wave>=7?" 💀":wave>=4?" 🔥":""}</div>
        </div>
        <div style={{ textAlign:"right" }}>
          <div style={{ fontSize:28,fontWeight:900,color:"#34D399",fontFamily:"monospace",lineHeight:1 }}>{elapsed}s</div>
          <div style={{ fontSize:9,color:"rgba(255,255,255,0.3)",fontFamily:"monospace" }}>存活時間</div>
        </div>
      </div>
      {dead&&<SurvivalResult score={score} elapsed={finalElapsed} wave={finalWave} rocket={rocket}
        onBack={onBack} onRestart={onRestart} onShowLeaderboard={onShowLeaderboard}/>}
    </div>
  );
}

// ─── Stars ────────────────────────────────────────────────────────────────────
function StarsBg({ density=1 }) {
  const ref=useRef(null);
  useEffect(()=>{
    const c=ref.current; if(!c)return;
    c.width=GW; c.height=GH;
    const ctx=c.getContext("2d");
    const g=ctx.createLinearGradient(0,0,0,GH);
    g.addColorStop(0,"#010407"); g.addColorStop(0.5,"#040A18");
    g.addColorStop(0.85,"#081520"); g.addColorStop(1,"#0A1A0D");
    ctx.fillStyle=g; ctx.fillRect(0,0,GW,GH);
    const n=Math.floor(200*density);
    for(let i=0;i<n;i++){
      const x=Math.random()*GW,y=Math.random()*GH*.88,r=Math.random()*1.3+.2,a=Math.random()*.55+.1;
      ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2);
      ctx.fillStyle=`rgba(215,228,248,${a})`; ctx.fill();
    }
  },[density]);
  return <canvas ref={ref} style={{ position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none" }}/>;
}

// ─── Scrolling star background (gives sense of motion during flight) ──────────
// Stars drift DOWNWARD continuously, so the rocket feels like it's climbing.
function ScrollingStars({ speed=1, density=1, tint="#d7e4f8" }) {
  const ref=useRef(null), frame=useRef(null);
  // Parse tint hex → rgb for star color
  const rgb=(()=>{ const h=tint.replace("#",""); return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)]; })();
  useEffect(()=>{
    const c=ref.current; if(!c)return;
    c.width=GW; c.height=GH;
    const ctx=c.getContext("2d");
    const n=Math.floor(160*density);
    // 3 parallax layers — far stars slow, near stars fast
    const stars=Array.from({length:n},()=>{
      const layer=Math.random();
      return {
        x:Math.random()*GW,
        y:Math.random()*GH,
        r:0.3+layer*1.4,
        a:0.15+layer*0.5,
        spd:(0.4+layer*1.8), // parallax: bigger/brighter = faster
      };
    });
    const draw=()=>{
      ctx.clearRect(0,0,GW,GH);
      stars.forEach(s=>{
        s.y+=s.spd*speed;
        if(s.y>GH){ s.y=-2; s.x=Math.random()*GW; }
        ctx.beginPath(); ctx.arc(s.x,s.y,s.r,0,Math.PI*2);
        ctx.fillStyle=`rgba(${rgb[0]},${rgb[1]},${rgb[2]},${s.a})`; ctx.fill();
      });
      frame.current=requestAnimationFrame(draw);
    };
    draw();
    return()=>cancelAnimationFrame(frame.current);
  },[speed,density,tint]);
  // Stars only — backdrop is provided by the parent (planet sky), so transparent here.
  return (
    <canvas ref={ref} style={{ position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none" }}/>
  );
}

// ─── Decorative floating clouds (background only, no collision) ───────────────
const CLOUD_IMGS = ["/assets/cloud_round.png","/assets/cloud_elongated.png","/assets/cloud_irregular.png","/assets/cloud_irregular-2.png"];
function FloatingClouds({ speed=1, count=4 }) {
  const [clouds,setClouds]=useState([]);
  const cloudsRef=useRef([]), frame=useRef(null);
  useEffect(()=>{
    cloudsRef.current=Array.from({length:count},(_,i)=>({
      id:i,
      img:CLOUD_IMGS[Math.floor(Math.random()*CLOUD_IMGS.length)],
      x:Math.random()*GW,
      y:Math.random()*GH,
      w:90+Math.random()*120,
      spd:0.3+Math.random()*0.7,
      op:0.12+Math.random()*0.22, // faint, so it doesn't clash with gameplay
    }));
    setClouds([...cloudsRef.current]);
    const tick=()=>{
      cloudsRef.current=cloudsRef.current.map(c=>{
        let y=c.y+c.spd*speed;
        if(y>GH+60){ y=-80; c.x=Math.random()*GW; }
        return {...c,y};
      });
      setClouds([...cloudsRef.current]);
      frame.current=requestAnimationFrame(tick);
    };
    frame.current=requestAnimationFrame(tick);
    return()=>cancelAnimationFrame(frame.current);
  },[speed,count]);
  return (
    <div style={{ position:"absolute",inset:0,pointerEvents:"none",zIndex:2,overflow:"hidden" }}>
      {clouds.map(c=>(
        <img key={c.id} src={c.img} alt="" draggable={false}
          style={{ position:"absolute",left:c.x-c.w/2,top:c.y,width:c.w,opacity:c.op,filter:"blur(0.3px)" }}/>
      ))}
    </div>
  );
}

// ─── Smoke plume particle system (engine exhaust / launch billows) ───────────
// Emits soft grey puffs + warm core. Use during launch and stage transitions.
function SmokePlume({ x=GW/2, y=GH-110, intensity=1, spread=1, big=false }) {
  const ref=useRef(null), frame=useRef(null), parts=useRef([]);
  useEffect(()=>{
    const c=ref.current; if(!c)return;
    c.width=GW; c.height=GH;
    const ctx=c.getContext("2d");
    let alive=true;
    const spawn=()=>{
      const count=big?3:2;
      for(let i=0;i<count*intensity;i++){
        parts.current.push({
          x:x+(Math.random()-.5)*22*spread,
          y:y+(Math.random()-.5)*8,
          vx:(Math.random()-.5)*1.6*spread,
          vy:(0.6+Math.random()*1.4),  // drift downward (exhaust)
          r:(big?14:9)+Math.random()*(big?22:14),
          life:1,
          decay:0.008+Math.random()*0.012,
          warm:Math.random()<0.3, // some warm-tinted near engine
        });
      }
    };
    const draw=()=>{
      if(!alive)return;
      ctx.clearRect(0,0,GW,GH);
      if(intensity>0) spawn();
      parts.current=parts.current.filter(p=>p.life>0);
      parts.current.forEach(p=>{
        p.x+=p.vx; p.y+=p.vy; p.vy+=0.02; p.r+=0.5; p.life-=p.decay;
        const a=Math.max(0,p.life*0.5);
        const g=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,p.r);
        if(p.warm){
          g.addColorStop(0,`rgba(255,190,90,${a*0.8})`);
          g.addColorStop(0.4,`rgba(220,150,80,${a*0.4})`);
          g.addColorStop(1,`rgba(200,200,200,0)`);
        } else {
          g.addColorStop(0,`rgba(220,222,228,${a})`);
          g.addColorStop(0.5,`rgba(180,184,194,${a*0.5})`);
          g.addColorStop(1,`rgba(170,175,185,0)`);
        }
        ctx.fillStyle=g; ctx.beginPath(); ctx.arc(p.x,p.y,p.r,0,Math.PI*2); ctx.fill();
      });
      frame.current=requestAnimationFrame(draw);
    };
    draw();
    return()=>{ alive=false; cancelAnimationFrame(frame.current); };
  },[x,y,intensity,spread,big]);
  return <canvas ref={ref} style={{ position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none",zIndex:9 }}/>;
}
// 每一小關的結果（失敗或過關），給上方進度條上色用
const StageResultsCtx = createContext([]);
function StageHUD({ stageIndex, totalStages, planet, score, onBack, stageName }) {
  const results = useContext(StageResultsCtx);
  return (
    <div style={{ position:"absolute",top:0,left:0,right:0,padding:"10px 16px 8px",background:"linear-gradient(180deg,rgba(0,0,0,0.6),transparent)",display:"flex",alignItems:"center",gap:10,zIndex:20 }}>
      <button onClick={()=>{ Music.stop(); onBack(); }} style={{ background:"none",border:"none",color:"rgba(255,255,255,0.45)",fontSize:20,cursor:"pointer",padding:0 }}>←</button>
      <div style={{ flex:1 }}>
        <div style={{ display:"flex",gap:3,marginBottom:4 }}>
          {Array.from({length:totalStages},(_,i)=>(
            <div key={i} style={{ flex:1,height:3,borderRadius:2,background:i<stageIndex?(results[i]?.failed?"rgba(224,83,59,0.8)":"rgba(52,211,153,0.7)"):i===stageIndex?C.amber:"rgba(255,255,255,0.12)",transition:"background 0.4s" }}/>
          ))}
        </div>
        {stageName&&<div style={{ fontSize:11,color:C.ink,fontWeight:700 }}>{stageName}</div>}
      </div>
      <div style={{ textAlign:"right" }}>
        <div style={{ fontSize:9,color:"rgba(255,255,255,0.3)",letterSpacing:1,fontFamily:"monospace" }}>{planet.emoji} {planet.name} {stageIndex+1}/{totalStages}</div>
        {score>0&&<div style={{ fontSize:11,color:C.amber,fontFamily:"monospace" }}>★ {score}</div>}
      </div>
    </div>
  );
}

// ─── Obstacle visuals (cloud + lightning) ────────────────────────────────────
function makeLane(id, worldY) {
  const fromLeft=Math.random()>.5, gapW=92+Math.random()*30, gapCenter=62+Math.random()*(GW-124);
  const spd=(0.9+Math.random()*.6)*(fromLeft?1:-1);
  // Lightning is rare now: ~8% (was 25%). Mostly clouds.
  const types=["cloud","cloud","cloud","cloud","cloud","cloud","cloud","cloud","cloud","cloud","cloud","lightning"];
  return { id, worldY, gapCenter, gapW, spd, type:types[Math.floor(Math.random()*types.length)], offset:fromLeft?-GW:GW, fromLeft, passed:false };
}

// Wall of real cloud PNGs with a gap. Clouds are placed left of gapLeft and
// right of gapRight; the gap stays clear (collision logic unchanged).
// Clouds are shown whole (no cropping) and tiled to cover each side.
// Procedural smoke (rocket-exhaust style) — no images. Each strip fills the area
// outside the launch gap with soft, billowing puffs that drift slightly.
// Tint follows the planet so Venus reads yellow-ish, Sun orange, etc.
const SMOKE_TINT = {
  0:"#cfd6e0", 1:"#e8b894", 2:"#e8d488", 3:"#e0b890",
  4:"#cfe4f0", 5:"#bfe8f5", 6:"#aac4f0", 7:"#f5b870",
};
function smokeTint(planetId){ return SMOKE_TINT[planetId] || "#d8dde6"; }
const LANE_CLOUD_IMGS = ["/assets/cloud_round.png","/assets/cloud_round.png","/assets/cloud_irregular.png","/assets/cloud_irregular-2.png"];
function CloudStrip({ screenY, gapLeft, gapRight, opacity=1, planetId=0 }) {
  const H=180;                 // tall enough that puffs (r≤50 + jitter + drift) never clip
  const tint=smokeTint(planetId);
  // Build a stable set of overlapping puffs for each side (so they don't flicker).
  const puffsRef=useRef(null);
  if(puffsRef.current===null){
    const mk=(n)=>Array.from({length:n},()=>({
      r: 28+Math.random()*22,                 // puff radius (max ~50)
      dx: Math.random()*30-15,                // horizontal jitter
      dy: Math.random()*22-11,                // vertical jitter (kept small to avoid clipping)
      o: 0.5+Math.random()*0.45,              // opacity
      ph: Math.random()*Math.PI*2,            // drift phase
      img: LANE_CLOUD_IMGS[Math.floor(Math.random()*LANE_CLOUD_IMGS.length)],
      flip: Math.random()>.5,
    }));
    puffsRef.current={ left:mk(9), right:mk(9) };
  }
  // Gentle continuous drift.
  const [t,setT]=useState(0);
  useEffect(()=>{ let alive=true,raf;
    const loop=()=>{ if(!alive)return; setT(p=>p+0.018); raf=requestAnimationFrame(loop); };
    raf=requestAnimationFrame(loop);
    return()=>{ alive=false; cancelAnimationFrame(raf); };
  },[]);

  // Lay puffs from each gap edge outward to the screen edge. Start a bit beyond the
  // edge (by ~half a puff) so the launch gap reads as clearly open, not smoke-covered.
  const STEP=46;
  const build=(fromX, dir, puffs)=>{
    const out=[]; let x=fromX+dir*22, i=0;
    while(x>-70 && x<GW+70 && i<puffs.length){
      const p=puffs[i];
      out.push({ ...p, key:(dir<0?"L":"R")+i, cx:x+p.dx, drift:Math.sin(t+p.ph) });
      x+=dir*STEP; i++;
    }
    return out;
  };
  const left = gapLeft>16 ? build(gapLeft+4, -1, puffsRef.current.left) : [];
  const right = GW-gapRight>16 ? build(gapRight-4, +1, puffsRef.current.right) : [];
  const all=[...left,...right];
  const cy=H/2;
  return (
    <div style={{ position:"absolute",top:screenY-H/2,left:0,width:GW,height:H,pointerEvents:"none",opacity,overflow:"visible",filter:planetId===0?"brightness(.79) sepia(.24) contrast(.92)":undefined }}>
      {/* 卡通雲圖（跟火箭、背景同風格），位置與碰撞範圍維持原本的雲團排法 */}
      {all.map(p=>{ const w=p.r*2.7; return (
        <img key={p.key} src={p.img} alt="" draggable={false}
          style={{ position:"absolute",left:p.cx-w/2,top:cy+p.dy+p.drift*4-w/2,width:w,height:w,objectFit:"contain",
            opacity:Math.min(1,p.o+0.35),transform:p.flip?"scaleX(-1)":"none",filter:`drop-shadow(0 0 6px ${tint}99)`,pointerEvents:"none" }}/>
      ); })}
    </div>
  );
}

// 閃電：全幅隨機閃現，沒有缺口，碰到就中雷
// onHit(true/false) 通知呼叫端閃電是否活躍
function LightningStrip({ screenY, onHit }) {
  const H = 110;
  const [visible, setVisible] = useState(false);
  const [brightness, setBrightness] = useState(1);
  const [xOff, setXOff] = useState(0);

  useEffect(()=>{
    let alive = true;
    const strike = () => {
      if (!alive) return;
      setXOff((Math.random()-0.5)*60);
      const flashes = 2 + (Math.random()<0.4?1:0);
      let i = 0;
      const doFlash = () => {
        if (!alive || i>=flashes) {
          setVisible(false);
          onHit && onHit(false);
          const cooldown = 900 + Math.random()*1400;
          setTimeout(()=>{ if(alive) strike(); }, cooldown);
          return;
        }
        setVisible(true);
        setBrightness(0.7+Math.random()*0.3);
        onHit && onHit(true);
        const dur = 60 + Math.random()*70;
        setTimeout(()=>{
          if(!alive)return;
          setVisible(false);
          onHit && onHit(false);
          i++;
          setTimeout(doFlash, 80+Math.random()*80);
        }, dur);
      };
      doFlash();
    };
    const initDelay = setTimeout(()=>{ if(alive) strike(); }, 600+Math.random()*800);
    return()=>{ alive=false; clearTimeout(initDelay); };
  },[]);

  if(!visible) return null;
  return (
    <div style={{ position:"absolute",top:screenY-H/2,left:xOff,width:GW,height:H,pointerEvents:"none" }}>
      <svg width={GW} height={H} style={{ overflow:"visible",filter:`drop-shadow(0 0 10px rgba(255,220,40,${brightness})) drop-shadow(0 0 24px rgba(255,200,20,0.6))` }}>
        <polyline points={`${GW*0.1},${H*0.1} ${GW*0.38},${H*0.45} ${GW*0.22},${H*0.5} ${GW*0.55},${H*0.85} ${GW*0.42},${H*0.9} ${GW*0.72},${H*1.05}`}
          fill="none" stroke={`rgba(255,240,160,${brightness})`} strokeWidth={3.5} strokeLinejoin="round"/>
        <polyline points={`${GW*0.38},${H*0.45} ${GW*0.6},${H*0.65} ${GW*0.52},${H*0.7}`}
          fill="none" stroke={`rgba(255,240,160,${brightness*0.7})`} strokeWidth={2} strokeLinejoin="round"/>
        <polyline points={`${GW*0.1},${H*0.1} ${GW*0.38},${H*0.45} ${GW*0.22},${H*0.5} ${GW*0.55},${H*0.85}`}
          fill="none" stroke={`rgba(255,255,255,${brightness*0.9})`} strokeWidth={1.5} strokeLinejoin="round"/>
      </svg>
    </div>
  );
}

// ═══ STAGE 1: Atmosphere dodge ════════════════════════════════════════════════
function Stage1_Atmosphere({ planet, rocket, wear=0, onComplete, onFail, stageIndex, totalStages, onBack, activeItem=null }) {
  const SPACE_ALT=900, CLIMB=3.0;
  const [scrollY,setScrollY]=useState(0), [tilt,setTilt]=useState(0), [lanes,setLanes]=useState([]), [hitFlash,setHitFlash]=useState(null);
  const scrollRef=useRef(0), tiltRef=useRef(0), lanesRef=useRef([]), nextId=useRef(0), flyFrame=useRef(null), slideFrame=useRef(null);

  useEffect(()=>{
    Music.play("flying");
    lanesRef.current=Array.from({length:3},(_,i)=>makeLane(nextId.current++,220+i*220+Math.random()*60));
    setLanes([...lanesRef.current]);
    const slide=()=>{ lanesRef.current=lanesRef.current.map(l=>{ let off=l.offset+l.spd; if(l.fromLeft?off>GW+20:off<-GW-20)off=l.fromLeft?-GW:GW; return{...l,offset:off}; }); setLanes([...lanesRef.current]); slideFrame.current=requestAnimationFrame(slide); };
    slideFrame.current=requestAnimationFrame(slide);
    const fly=()=>{
      scrollRef.current+=CLIMB; setScrollY(scrollRef.current);
      lanesRef.current=lanesRef.current.map(l=>{
        if(l.passed)return l;
        if(scrollRef.current>=l.worldY-28&&scrollRef.current<=l.worldY+28){
          const gsc=l.gapCenter+l.offset,gl=gsc-l.gapW/2,gr=gsc+l.gapW/2;
          const inGap=(GW/2+14)>gl&&(GW/2-14)<gr;
          if(!inGap){
            if(l.type==="lightning"){
              cancelAnimationFrame(flyFrame.current); cancelAnimationFrame(slideFrame.current);
              SFX.lightning(); setHitFlash("lightning");
              setTimeout(()=>{ Music.fadeOut(0.5); onFail("lightning"); },500);
              return{...l,passed:true};
            } else {
              SFX.cloudHit();
              const d=(Math.random()>.5?1:-1)*(12+Math.random()*18);
              tiltRef.current=Math.max(-55,Math.min(55,tiltRef.current+d)); setTilt(tiltRef.current);
              setHitFlash("cloud"); setTimeout(()=>setHitFlash(null),280);
            }
          }
          return{...l,passed:true};
        }
        return l;
      });
      setLanes([...lanesRef.current]);
      if(scrollRef.current>=SPACE_ALT){
        cancelAnimationFrame(flyFrame.current); cancelAnimationFrame(slideFrame.current);
        SFX.stageComplete();
        onComplete({ tilt:tiltRef.current, score:Math.round(500*(1-Math.abs(tiltRef.current)/60)) });
        return;
      }
      flyFrame.current=requestAnimationFrame(fly);
    };
    flyFrame.current=requestAnimationFrame(fly);
    return()=>{ cancelAnimationFrame(flyFrame.current); cancelAnimationFrame(slideFrame.current); };
  },[]);

  const _t2=themeOf(planet.id);
  return (
    <div style={{ position:"relative",width:GW,height:GH,maxWidth:"100%",overflow:"hidden",userSelect:"none",fontFamily:"system-ui",background:`linear-gradient(180deg, ${_t2.sky.join(", ")})` }}>
      {hitFlash==="cloud"&&<div style={{ position:"absolute",inset:0,background:"rgba(200,220,240,0.18)",zIndex:99,pointerEvents:"none" }}/>}
      {hitFlash==="lightning"&&<div style={{ position:"absolute",inset:0,background:"rgba(255,220,30,0.5)",zIndex:99,pointerEvents:"none" }}/>}
      <ScrollingStars speed={2.2} density={0.9} tint={_t2.star}/>
      {lanes.map(lane=>{ const sY=ROCKET_SCREEN_Y-(lane.worldY-scrollRef.current); if(sY<-80||sY>GH+80)return null; const gl=Math.max(0,lane.gapCenter+lane.offset-lane.gapW/2),gr=Math.min(GW,lane.gapCenter+lane.offset+lane.gapW/2); const fade=lane.passed?Math.max(0,1-(scrollRef.current-lane.worldY)/100):1; if(fade<=0)return null; if(lane.type==="lightning")return null; return <CloudStrip key={lane.id} screenY={sY} gapLeft={gl} gapRight={gr} opacity={fade} planetId={planet.id}/>; })}
      {/* 閃電：固定在畫面中段，隨機閃現，測試模式下也出現 */}
      {(()=>{ const sY=GH*0.35; return <LightningStrip key="atm-lt" screenY={sY} onHit={a=>{ if(a&&!scrollRef.current){ return; } }}/>; })()}
      {/* Engine smoke trail */}
      <SmokePlume x={ROCKET_SCREEN_X} y={ROCKET_SCREEN_Y+44} intensity={1} spread={1}/>
      <div style={{ position:"absolute",left:ROCKET_SCREEN_X,top:ROCKET_SCREEN_Y-58,transform:"translateX(-50%)",zIndex:8 }}>
        <RocketImg rocket={rocket} wear={wear} height={130} glow={14} tilt={tilt}/>
      </div>
      <div style={{ position:"absolute",right:14,top:56,bottom:100,width:4,background:"rgba(255,255,255,0.06)",borderRadius:2,zIndex:15 }}>
        <div style={{ position:"absolute",bottom:0,width:"100%",background:`linear-gradient(180deg,${planet.color},${C.amber})`,borderRadius:2,height:`${Math.min(100,(scrollRef.current/SPACE_ALT)*100)}%`,transition:"height 0.1s" }}/>
        <div style={{ position:"absolute",bottom:"100%",right:-12,fontSize:14 }}>{planet.emoji}</div>
      </div>
      {Math.abs(tilt)>28&&<div style={{ position:"absolute",top:"30%",left:"50%",transform:"translateX(-50%)",background:"rgba(239,68,68,0.15)",border:"1px solid rgba(239,68,68,0.4)",borderRadius:16,padding:"4px 14px",zIndex:10,fontSize:11,color:C.red,fontFamily:"monospace",whiteSpace:"nowrap" }}>⚠ 偏斜 {Math.abs(Math.round(tilt))}°</div>}
      <StageHUD stageIndex={stageIndex} totalStages={totalStages} planet={planet} score={0} onBack={onBack}/>
      <div style={{ position:"absolute",bottom:16,left:"50%",transform:"translateX(-50%)",fontSize:11,color:"rgba(255,255,255,0.25)",fontFamily:"monospace",whiteSpace:"nowrap" }}>閃避雲朵，衝出大氣層</div>
    </div>
  );
}

// ═══ STAGE 2: Booster tap (drains if idle, separation animation on success) ══
// ── Tap-stage "context": same fast-tap gameplay, but the on-screen subject,
// labels and wording change with the task so it reads correctly. ──
const TAP_CONTEXTS = {
  thrust:  { kindImg:"thrust",  verb:"瘋狂連點！", meterLabel:"推進燃燒", hint:"燃燒值會一直下降，停手就失敗",   doneLabel:"推進器分離！", c1:"#F5A623", c2:"#E0533B", showRocket:true,  showBoosters:true },
  drill:   { kindImg:"drill",   verb:"全力鑽探！", meterLabel:"鑽探進度", hint:"鑽頭會卡住，停手就前功盡棄",     doneLabel:"鑽探完成！",   c1:"#C89B5A", c2:"#8A6A35", showRocket:false, showBoosters:false },
  collect: { kindImg:"collect", verb:"快速採集！", meterLabel:"採集進度", hint:"樣本會流失，停手就採不滿",       doneLabel:"採集完成！",   c1:"#4ECDC4", c2:"#2E9E96", showRocket:false, showBoosters:false },
  scan:    { kindImg:"scan",    verb:"持續掃描！", meterLabel:"掃描進度", hint:"訊號會中斷，停手就要重來",       doneLabel:"掃描完成！",   c1:"#6AB8FF", c2:"#2E7AD4", showRocket:false, showBoosters:false },
  repair:  { kindImg:"repair",  verb:"快速搶修！", meterLabel:"修復進度", hint:"系統持續惡化，停手就修不好",     doneLabel:"修復完成！",   c1:"#7ED957", c2:"#3FA535", showRocket:false, showBoosters:false },
  build:   { kindImg:"build",   verb:"全力建造！", meterLabel:"建造進度", hint:"工程會停擺，停手就蓋不完",       doneLabel:"建造完成！",   c1:"#FFB454", c2:"#D4862E", showRocket:false, showBoosters:false },
  clean:   { kindImg:"clean",   verb:"快速清理！", meterLabel:"清理進度", hint:"灰塵持續堆積，停手就清不乾淨",   doneLabel:"清理完成！",   c1:"#9AD4E0", c2:"#5A9AAE", showRocket:false, showBoosters:false },
  charge:  { kindImg:"charge",  verb:"全力供能！", meterLabel:"能量",     hint:"能量會一直流失，停手就充不滿",   doneLabel:"能量充滿！",   c1:"#FFD93D", c2:"#F5A623", showRocket:false, showBoosters:false },
};
// Per-task kind. Decided with the user; keyword fallback handles the rest.
const TAP_TASK_KIND = {
  // thrust
  "推進器分離":"thrust", "土星環外圍減速":"thrust", "重力井深淵掙扎":"thrust", "軌道修正偏離":"thrust",
  // build
  "建立月球基地":"build",
  // clean
  "太陽能板清理":"clean",
  // charge (energy / heating / shields)
  "極低溫能源調配":"charge", "太陽能極限充電":"charge", "極寒系統除冰":"charge", "耐熱護盾全開":"charge",
  // scan / survey (looking, measuring, data)
  "尋找遠古生命跡象":"scan", "溫室效應調查":"scan", "尋找深海熱泉生命":"scan",
  "尋找碳氫生命":"scan", "鑽石海洋探測":"scan", "測量太陽耀斑":"scan", "量子數據傳輸":"scan",
  // drill
  "地下鑽探水源":"drill", "穿透厚冰層鑽探":"drill",
  // fix keyword traps
  "探測器散熱維護":"repair", "高壓鑽石雨收集":"collect",
};
// Subject art for each tap-stage kind (you generate these; drop into public/assets/).
const TAP_SUBJECT_IMG = {
  drill:"/assets/subj_drill.png", collect:"/assets/subj_collector.png", scan:"/assets/subj_scanner.png",
  repair:"/assets/subj_wrench.png", build:"/assets/subj_crane.png", clean:"/assets/subj_brush.png",
  charge:"/assets/subj_battery.png",
};
function tapKindFor(name){
  if(TAP_TASK_KIND[name]) return TAP_TASK_KIND[name];
  if(/鑽探|鑽/.test(name)) return "drill";
  if(/掃描|測量|數據|傳輸|分析|調查|探測|尋找/.test(name)) return "scan";
  if(/採集|收集/.test(name)) return "collect";
  if(/清理/.test(name)) return "clean";
  if(/建立|建造|搭建/.test(name)) return "build";
  if(/充電|能源/.test(name)) return "charge";
  if(/修復|維護|散熱/.test(name)) return "repair";
  return "collect"; // safe default — never a stray rocket
}

function Stage2_Booster({ planet, rocket, wear=0, underpowered=false, deficit=0, onComplete, onFail, stageName, stageIndex, totalStages, onBack, activeItem=null, pausedRef=null }) {
  const KIND=tapKindFor(stageName||""), CTX=TAP_CONTEXTS[KIND];
  const TIME_LIMIT = TEST.on ? 14 : 12; // seconds to reach 100% or the stage fails
  const [burnPct,setBurnPct]=useState(0), [done,setDone]=useState(false), [shakeX,setShakeX]=useState(0);
  const [timeLeft,setTimeLeft]=useState(TIME_LIMIT);
  const [sep,setSep]=useState(0); // 0→1 separation progress for animation
  const burnRef=useRef(0), drainFrame=useRef(null), shakeRef=useRef(null), doneRef=useRef(false), completedRef=useRef(false), sepStartRef=useRef(null), failedRef=useRef(false), timerRef=useRef(null);

  useEffect(()=>{
    Music.play("flying");
    // Burn DRAINS over real time; tap() handles reaching 100% so drain can't block it.
    let lastT=Date.now();
    // Each tap +7. With a 12s limit, tps needed to hit 100%: moon 3.5 → sun 6.9.
    // moon16 mars20 venus24 jupiter28 saturn32 uranus36 neptune/sun 40 (capped).
    // Underpowered (old rocket on a tougher planet) drains ~30% faster.
    // Penalty compounds per missing rocket tier: 1 tier ≈ +26% drain, more tiers
    // stack multiplicatively so a huge mismatch (T1 → Sun) drains faster than any
    // human can tap. Cap rises with deficit so extreme cases are genuinely unbeatable.
    const penalty = Math.pow(1.26, deficit);
    const cap = deficit>=3 ? 80 : deficit>=2 ? 60 : 44;
    const DRAIN_PER_SEC = TEST.on ? 10 : Math.min(cap, (16 + planet.id*4) * penalty);
    const loop=()=>{
      if(pausedRef?.current){ drainFrame.current=requestAnimationFrame(loop); return; }
      if(!doneRef.current){
        const now=Date.now();
        const dt=(now-lastT)/1000; lastT=now;
        burnRef.current=Math.max(0,burnRef.current-DRAIN_PER_SEC*dt);
        setBurnPct(burnRef.current);
      } else {
        // separation animation, then complete (once)
        const t=Math.min(1,(Date.now()-sepStartRef.current)/1100);
        setSep(t);
        if(t>=1){
          if(!completedRef.current){ completedRef.current=true; onComplete({burnScore:100,score:420}); }
          return;
        }
      }
      drainFrame.current=requestAnimationFrame(loop);
    };
    drainFrame.current=requestAnimationFrame(loop);
    shakeRef.current=setInterval(()=>setShakeX((Math.random()-.5)*6),120);
    // Countdown — must hit 100% before it reaches 0.
    timerRef.current=setInterval(()=>{
      setTimeLeft(t=>{
        if(doneRef.current){ clearInterval(timerRef.current); return t; }
        if(t<=1){
          clearInterval(timerRef.current);
          if(!doneRef.current && !failedRef.current){
            failedRef.current=true; doneRef.current=true;
            cancelAnimationFrame(drainFrame.current); clearInterval(shakeRef.current);
            SFX.cloudHit(); Music.fadeOut(0.5);
            setTimeout(()=>onFail&&onFail({reason:"未在時限內完成"}),300);
          }
          return 0;
        }
        SFX.countdownBeep(t<=4); return t-1;
      });
    },1000);
    return()=>{ cancelAnimationFrame(drainFrame.current); clearInterval(shakeRef.current); clearInterval(timerRef.current); };
  },[]);

  const triggerSeparation=()=>{
    if(doneRef.current)return;
    doneRef.current=true; setDone(true); SFX.boosterSeparate();
    clearInterval(shakeRef.current); clearInterval(timerRef.current);
    sepStartRef.current=Date.now();
  };

  const [bump,setBump]=useState(false), bumpTimer=useRef(null);
  useEffect(()=>()=>clearTimeout(bumpTimer.current),[]);
  const tap=()=>{
    if(doneRef.current)return;
    SFX.boosterTap();
    setBump(true); clearTimeout(bumpTimer.current); bumpTimer.current=setTimeout(()=>setBump(false),80);
    burnRef.current=Math.min(100,burnRef.current+(TEST.on?7:7)); setBurnPct(burnRef.current);
    if(burnRef.current>=100) triggerSeparation(); // check here, before drain can lower it
  };
  const touchedRef=useRef(false);
  const onTouch=(e)=>{ e.preventDefault(); touchedRef.current=true; tap(); };
  const onClickGuarded=(e)=>{ if(touchedRef.current){ touchedRef.current=false; return; } tap(); };

  const _t2=themeOf(planet.id);
  return (
    <div style={{ position:"relative",width:GW,height:GH,maxWidth:"100%",overflow:"hidden",userSelect:"none",fontFamily:"system-ui",background:`linear-gradient(180deg, ${_t2.sky.join(", ")})` }} onClick={onClickGuarded} onTouchStart={onTouch}>
      <ScrollingStars speed={1.6} density={1.1} tint={_t2.star}/>

      {/* Side boosters that separate on success — only for thrust tasks */}
      {CTX.showBoosters && [-1,1].map(side=>(
        <div key={side} style={{
          position:"absolute",
          left:ROCKET_SCREEN_X + side*(20 + sep*120) + shakeX*(done?0:1),
          top:ROCKET_SCREEN_Y-40 + sep*sep*200,
          transform:`translateX(-50%) rotate(${side*sep*55}deg)`,
          opacity:1-sep*0.7, zIndex:7, transition:"none",
        }}>
          <div style={{ width:18,height:68,position:"relative",borderRadius:"9px 9px 5px 5px",
            background:"linear-gradient(90deg,#3a3f4a 0%,#6e7a8a 18%,#c8d0d8 38%,#e8edf2 50%,#c8d0d8 62%,#6e7a8a 82%,#3a3f4a 100%)",
            border:"1.5px solid rgba(20,24,32,0.7)",
            boxShadow:"inset 0 1px 0 rgba(255,255,255,0.4), inset 0 -4px 8px rgba(0,0,0,0.5), 0 2px 6px rgba(0,0,0,0.4)" }}>
            {/* 高光條 */}
            <div style={{ position:"absolute",top:4,left:3,right:3,height:2,borderRadius:1,background:"rgba(255,255,255,0.55)" }}/>
            {/* 中間暗線（模擬接縫） */}
            <div style={{ position:"absolute",top:"40%",left:0,right:0,height:1,background:"rgba(0,0,0,0.25)" }}/>
            {/* 鉚釘感小點 */}
            <div style={{ position:"absolute",top:10,left:"50%",transform:"translateX(-50%)",width:5,height:5,borderRadius:"50%",background:"linear-gradient(135deg,#8a9ab0,#4a5566)",border:"1px solid rgba(0,0,0,0.4)" }}/>
            <div style={{ position:"absolute",top:24,left:"50%",transform:"translateX(-50%)",width:5,height:5,borderRadius:"50%",background:"linear-gradient(135deg,#8a9ab0,#4a5566)",border:"1px solid rgba(0,0,0,0.4)" }}/>
            <div style={{ position:"absolute",top:38,left:"50%",transform:"translateX(-50%)",width:5,height:5,borderRadius:"50%",background:"linear-gradient(135deg,#8a9ab0,#4a5566)",border:"1px solid rgba(0,0,0,0.4)" }}/>
          </div>
          {/* booster flame */}
          {!done&&<div style={{ position:"absolute",bottom:-18,left:"50%",transform:"translateX(-50%)",width:10,height:20,background:"linear-gradient(180deg,#FFD54F,#FF8F00,transparent)",borderRadius:"0 0 50% 50%",filter:"blur(1.5px)" }}/>}
        </div>
      ))}

      {/* Separation smoke burst (thrust only) */}
      {done && CTX.showRocket && <SmokePlume x={ROCKET_SCREEN_X} y={ROCKET_SCREEN_Y+10} intensity={2.5} spread={2.2} big/>}
      {/* Continuous engine smoke (thrust only) */}
      {!done && CTX.showRocket && <SmokePlume x={ROCKET_SCREEN_X} y={ROCKET_SCREEN_Y+50} intensity={1} spread={1}/>}

      {/* Main subject: rocket for thrust, big themed emoji otherwise */}
      {CTX.showRocket ? (
        <div style={{ position:"absolute",left:ROCKET_SCREEN_X+(done?0:shakeX),top:ROCKET_SCREEN_Y-90 - sep*60,transform:"translateX(-50%)",zIndex:8 }}>
          <RocketImg rocket={rocket} wear={wear} height={150} glow={done?22:14}/>
        </div>
      ) : (
        <div style={{ position:"absolute",left:ROCKET_SCREEN_X+(done?0:shakeX),top:ROCKET_SCREEN_Y-70,transform:"translateX(-50%)",zIndex:8,textAlign:"center" }}>
          <img src={TAP_SUBJECT_IMG[KIND]} alt="" draggable={false}
            style={{ width:130,height:130,objectFit:"contain",filter:"drop-shadow(0 6px 10px rgba(0,0,0,0.45))",transform:`scale(${done?1.2:bump?1.1:1}) translateY(${bump?-6:0}px)`,transition:"transform 0.08s" }}/>
        </div>
      )}
      {/* Burn/work glow under subject（只留給火箭當尾焰） */}
      {CTX.showRocket && <div style={{ position:"absolute",left:ROCKET_SCREEN_X-30+shakeX,top:ROCKET_SCREEN_Y+30,width:60,height:Math.round(20+burnPct*.6),background:`radial-gradient(ellipse at top, ${CTX.c1}${Math.round((.3+burnPct/200)*99).toString(16).padStart(2,"0")} 0%, transparent 70%)`,filter:"blur(4px)",zIndex:9,pointerEvents:"none" }}/>}

      {/* Progress meter */}
      {!done && (
        <div style={{ position:"absolute",left:60,right:60,top:"16%",zIndex:15 }}>
          <div style={{ display:"flex",justifyContent:"space-between",fontSize:10,color:C.inkDim,marginBottom:6,fontFamily:"monospace",letterSpacing:1 }}>
            <span>{CTX.meterLabel}</span><span style={{ color:burnPct>60?C.green:burnPct>30?C.amber:C.red }}>{Math.round(burnPct)}%</span>
          </div>
          <div style={{ height:16,background:"rgba(255,255,255,0.06)",borderRadius:8,overflow:"hidden",border:"1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ height:"100%",width:`${burnPct}%`,background:`linear-gradient(90deg,${CTX.c1},${CTX.c2})`,borderRadius:8,boxShadow:`0 0 8px ${CTX.c1}88` }}/>
          </div>
          <div style={{ display:"flex",justifyContent:"space-between",fontSize:9,color:"rgba(255,255,255,0.18)",marginTop:4,fontFamily:"monospace" }}>
            <span>會持續下降</span><span style={{ color:C.inkDim }}>衝到 100% 完成</span>
          </div>
        </div>
      )}

      {/* Countdown — must hit 100% before it runs out */}
      {!done && (
        <div style={{ position:"absolute",top:"23%",left:0,right:0,textAlign:"center",zIndex:16 }}>
          <div style={{ fontSize:9,color:"rgba(255,255,255,0.35)",fontFamily:"monospace",letterSpacing:2 }}>剩餘時間</div>
          <div style={{ fontSize:34,fontWeight:900,fontFamily:"monospace",lineHeight:1,color:timeLeft<=3?C.red:timeLeft<=5?C.amber:C.ink,filter:timeLeft<=3?`drop-shadow(0 0 10px ${C.red})`:"none" }}>{timeLeft}</div>
        </div>
      )}

      {!done && (
        <div style={{ position:"absolute",bottom:80,left:0,right:0,textAlign:"center",zIndex:15 }}>
          <div style={{ fontSize:16,fontWeight:700,color:C.ink,marginBottom:4 }}>{CTX.verb}</div>
          <div style={{ fontSize:11,color:C.inkDim }}>{CTX.hint}</div>
        </div>
      )}
      {done && (
        <div style={{ position:"absolute",top:"30%",left:0,right:0,textAlign:"center",zIndex:30 }}>
          <div style={{ fontSize:20,fontWeight:800,color:C.green,letterSpacing:1 }}>{CTX.doneLabel}</div>
        </div>
      )}
      <StageHUD stageIndex={stageIndex} totalStages={totalStages} planet={planet} score={Math.round(burnPct*4)} onBack={onBack} stageName={stageName}/>
    </div>
  );
}

// ── Per-task dodge descriptions so each stage reads correctly (not always "碎片") ──
const DODGE_TEXT = {
  "漫步月球":         { title:"閃避漂浮月岩",   hint:"滑動操控，避開低重力下漂來的月岩" },
  "遭遇特大沙塵暴":   { title:"穿越火星沙塵暴", hint:"滑動操控，鑽過漫天飛揚的沙塵團" },
  "奧林帕斯山挑戰":   { title:"飛越火山岩流",   hint:"滑動操控，閃過噴飛的火山岩塊" },
  "穿越硫酸雲層":     { title:"穿越硫酸雲層",   hint:"滑動操控，避開腐蝕性的硫酸液滴" },
  "火山噴發逃離":     { title:"火山噴發逃離",   hint:"滑動操控火箭，閃過噴飛的熔岩彈" },
  "大紅斑風暴衝浪":   { title:"大紅斑風暴衝浪", hint:"滑動操控，在狂暴的紅斑亂流中求生" },
  "深海潛艇操控":     { title:"冰海潛航",       hint:"滑動操控潛艇，避開海底冰礁與熱泉" },
  "冰塊障礙生死時速": { title:"土星環冰塊衝刺", hint:"滑動操控，高速閃過環中冰塊" },
  "穿越泰坦大氣層":   { title:"穿越泰坦濃霧",   hint:"滑動操控，鑽過甲烷濃霧與亂流" },
  "液態甲烷航行":     { title:"甲烷湖泊航行",   hint:"滑動操控，避開湖面浮冰與漩渦" },
  "間歇泉噴發躲避":   { title:"閃避間歇泉噴發", hint:"滑動操控，躲開突然噴發的冰泉" },
  "冰晶風暴穿越":     { title:"穿越冰晶風暴",   hint:"滑動操控，閃過鋒利的冰晶刃" },
  "天王星環碎石陣":   { title:"穿越碎石陣",     hint:"滑動操控，鑽過環中飛旋的暗黑岩塊" },
  "大峽谷極限滑翔":   { title:"大峽谷極限滑翔", hint:"滑動操控，貼著峽谷壁高速滑翔" },
  "超音速風暴逆風行": { title:"超音速逆風行",   hint:"滑動操控，頂著超音速狂風前進" },
  "氮氣冰火山躲避":   { title:"閃避氮氣冰火山", hint:"滑動操控，躲開噴發的氮冰碎屑" },
  "微弱光線雷達導航": { title:"黑暗中雷達導航", hint:"滑動操控，在微光中閃避看不清的障礙" },
  "日冕物質拋射衝刺": { title:"日冕拋射衝刺",   hint:"滑動操控，衝過爆發的電漿流" },
  "日珥穿梭":         { title:"日珥火環穿梭",   hint:"滑動操控，鑽過翻騰的火焰環" },
  "光球層穿透":       { title:"穿透光球層",     hint:"滑動操控，避開翻滾的對流胞" },
};
function dodgeTextFor(name){ return DODGE_TEXT[name] || { title:"閃避障礙", hint:"手指按住螢幕左右滑動操控火箭" }; }

// ═══ STAGE 3: Dodge planetary debris — drag finger to steer ══════════════════
function Stage3_Exosphere({ planet, rocket, wear=0, underpowered=false, deficit=0, onComplete, onFail, stageName, stageIndex, totalStages, onBack, activeItem=null, pausedRef=null }) {
  const DODGE_TXT = dodgeTextFor(stageName||"");
  const DURATION = TEST.on ? 12 : Math.round((10 + (120-10)*planet.id/7) * Math.pow(1.30, deficit));
  const [rocketX,setRocketX]=useState(GW/2), [timeLeft,setTimeLeft]=useState(DURATION);
  // HP：T1=1, T2=2...T5=5，護盾+1。用 ref 存計算好的值避免 closure 問題
  const calcMaxHp = ()=> (rocket?.id ?? 0) + 1 + (activeItem==="shield" ? 1 : 0);
  const MAX_HP = calcMaxHp();
  const [debris,setDebris]=useState([]), [hitFlash,setHitFlash]=useState(false);
  const [hp,setHp]=useState(MAX_HP);
  const rocketXRef=useRef(GW/2), targetXRef=useRef(GW/2), draggingRef=useRef(false);
  const debrisRef=useRef([]), nextId=useRef(0), doneRef=useRef(false);
  const hpRef=useRef(MAX_HP);
  const frameRef=useRef(null), timerRef=useRef(null), spawnRef=useRef(null), containerRef=useRef(null);

  useEffect(()=>{
    // 每次 mount 重新計算 HP（解決 Strict Mode / closure 問題）
    const initHp = (rocket?.id ?? 0) + 1 + (activeItem==="shield" ? 1 : 0);
    hpRef.current = initHp;
    setHp(initHp);
    Music.play("space");
    let seconds=DURATION,finish,flash;
    // Base difficulty by planet; TEST mode makes it sparse.
    const baseInterval = TEST.on ? 1600 : Math.max(280, 620-planet.id*48);
    const baseFall = TEST.on ? 1.8 : 3.2+planet.id*0.6;
    // Elapsed-time ramp: by the end of the stage, spawns are ~45% faster and
    // debris falls ~40% quicker — keeps long (2-min) stages escalating.
    const rampNow=()=>{ const p=Math.min(1,1-seconds/DURATION); return p; };

    const spawn=()=>{
      if(doneRef.current)return;
      if(pausedRef.current){spawnRef.current=setTimeout(spawn,150);return;}
      const p=rampNow();
      const size=26+Math.random()*30;
      const fallSpeed=baseFall*(1+p*0.4);
      debrisRef.current.push({
        id:nextId.current++,
        x:30+Math.random()*(GW-60),
        y:-size,
        size,
        vx:(Math.random()-0.5)*1.2,
        vy:fallSpeed*(0.8+Math.random()*0.5),
        rot:Math.random()*360,
        vr:(Math.random()-0.5)*6,
      });
      const spawnInterval=baseInterval*(1-p*0.45);
      spawnRef.current=setTimeout(spawn, spawnInterval*(0.6+Math.random()*0.8));
    };
    spawn();

    const clk=makeFrameClock();
    const tick=()=>{
      if(doneRef.current)return;
      const k=clk();
      if(pausedRef?.current){ frameRef.current=requestAnimationFrame(tick); return; }
      // Rocket eases toward finger
      rocketXRef.current += (targetXRef.current - rocketXRef.current)*easeK(0.22,k);
      rocketXRef.current=Math.max(24,Math.min(GW-24,rocketXRef.current));
      setRocketX(rocketXRef.current);
      // Move debris, check collisions
      const rx=rocketXRef.current, ry=ROCKET_SCREEN_Y;
      debrisRef.current=debrisRef.current.filter(d=>{
        d.x+=d.vx*k; d.y+=d.vy*k; d.rot+=d.vr*k;
        // collision with rocket (rough circle)
        const dx=d.x-rx, dy=d.y-ry, dist=Math.sqrt(dx*dx+dy*dy);
        if(!doneRef.current && dist < d.size*0.5+24 && !d.hit){
          d.hit=true;
          hpRef.current-=1; setHp(hpRef.current);
          SFX.cloudHit(); setHitFlash(true); flash=setTimeout(()=>setHitFlash(false),180);
          if(hpRef.current<=0){
            doneRef.current=true;
            cancelAnimationFrame(frameRef.current); clearInterval(timerRef.current); clearTimeout(spawnRef.current);
            Music.fadeOut(0.5); finish=setTimeout(()=>onFail("debris"),300);
          }
          return false; // remove debris that hit
        }
        return d.y < GH+60; // keep if on screen
      });
      setDebris([...debrisRef.current]);
      frameRef.current=requestAnimationFrame(tick);
    };
    frameRef.current=requestAnimationFrame(tick);

    timerRef.current=setInterval(()=>{
      if(doneRef.current||pausedRef?.current)return;
      setTimeLeft(--seconds);
      if(!seconds){
        doneRef.current=true;
        clearInterval(timerRef.current); clearTimeout(spawnRef.current);cancelAnimationFrame(frameRef.current);
        SFX.stageComplete();onComplete({score:100+hpRef.current*80});
      }else SFX.countdownBeep(seconds<=3);
    },1000);

    return()=>{ clearTimeout(flash);clearTimeout(finish);cancelAnimationFrame(frameRef.current); clearInterval(timerRef.current); clearTimeout(spawnRef.current); };
  },[]);

  // Robust continuous drag: track finger/mouse via the container rect.
  const setTargetFromClientX=(clientX)=>{
    const el=containerRef.current; if(!el)return;
    const rect=el.getBoundingClientRect();
    const localX=(clientX-rect.left)*(GW/rect.width); // scale if CSS-resized
    targetXRef.current=Math.max(24,Math.min(GW-24,localX));
  };
  const onTouchStart=(e)=>{ draggingRef.current=true; setTargetFromClientX(e.touches[0].clientX); };
  const onTouchMove=(e)=>{ if(e.touches[0]) setTargetFromClientX(e.touches[0].clientX); };
  const onTouchEnd=()=>{ draggingRef.current=false; };
  const onMouseDown=(e)=>{ draggingRef.current=true; setTargetFromClientX(e.clientX); };
  const onMouseMove=(e)=>{ if(draggingRef.current) setTargetFromClientX(e.clientX); };
  const onMouseUp=()=>{ draggingRef.current=false; };

  const timeColor=timeLeft>7?C.green:timeLeft>3?C.amber:C.red;
  const theme=themeOf(planet.id);
  const debrisSkin=debrisSkinFor(planet, stageName); // specific task skin > planet default

  return (
    <div ref={containerRef}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
      onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}
      style={{ position:"relative",width:"100%",maxWidth:GW,height:GH,maxHeight:"100%",margin:"0 auto",overflow:"hidden",userSelect:"none",fontFamily:"system-ui",cursor:"grab",touchAction:"none",boxSizing:"border-box",background:`linear-gradient(180deg, ${theme.sky.join(", ")})` }}>
      {planet.id===1?<div style={{position:"absolute",inset:0,background:"linear-gradient(#07101eaf,transparent 32%,#180e1533 64%,#090c19ce),url(/assets/storm7.webp) left center/200% 100%"}}/>:<ScrollingStars speed={3.2} density={1.4} tint={theme.star}/>}
      {hitFlash&&<div style={{ position:"absolute",inset:0,background:"rgba(239,68,68,0.28)",zIndex:30,pointerEvents:"none" }}/>}

      {/* Debris — real obstacle art per planet */}
      {debris.map(d=>planet.id===1?<Meteor key={d.id} d={d}/> :(
        <div key={d.id} style={{ position:"absolute",left:d.x-d.size/2,top:d.y-d.size/2,width:d.size,height:d.size,transform:`rotate(${d.rot}deg)`,zIndex:6,pointerEvents:"none" }}>
          <img src={debrisSkin.img} alt="" draggable={false} style={{ width:"100%",height:"100%",objectFit:"contain",filter:"drop-shadow(0 0 6px rgba(0,0,0,0.4))" }}/>
        </div>
      ))}

      {/* Engine smoke trail */}


      {/* Rocket */}
      <div style={{ position:"absolute",left:rocketX,top:ROCKET_SCREEN_Y-58,transform:"translateX(-50%)",zIndex:8 }}>
        <RocketImg rocket={rocket} wear={wear} height={112} tilt={Math.max(-15,Math.min(15,(targetXRef.current-rocketX)*.16))} glow={6}/>
      </div>

      {/* Timer */}
      <div style={{ position:"absolute",top:60,left:"50%",transform:"translateX(-50%)",textAlign:"center",zIndex:15 }}>
        <div style={{ fontSize:28,fontWeight:900,color:timeColor,fontFamily:"monospace" }}>{timeLeft}</div>
        <div style={{ fontSize:12,color:"#fff",letterSpacing:1 }}>撐住</div>
      </div>

      {/* HP shields = rocket tier */}
      <div style={{ position:"absolute",top:58,right:16,display:"flex",gap:4,zIndex:15 }}>
        {Array.from({length:MAX_HP}).map((_,i)=>(
          <div key={i} style={{ width:14,height:14,borderRadius:"50%",background:i<hp?C.green:"rgba(255,255,255,0.15)",border:`1px solid ${i<hp?"rgba(52,211,153,0.6)":"rgba(255,255,255,0.2)"}`,boxShadow:i<hp?`0 0 6px ${C.green}`:"none" }}/>
        ))}
      </div>

      <div style={{ position:"absolute",bottom:36,left:0,right:0,textAlign:"center",zIndex:15 }}>
        <div style={{ fontSize:13,color:C.ink,fontFamily:"monospace",letterSpacing:1,marginBottom:4,fontWeight:700 }}>{DODGE_TXT.title}</div>
        <div style={{ fontSize:14,color:"#fff",fontFamily:"monospace" }}>{DODGE_TXT.hint}</div>
      </div>

      <StageHUD stageIndex={stageIndex} totalStages={totalStages} planet={planet} score={100+hp*80} onBack={onBack} stageName={stageName}/>
    </div>
  );
}

// Real surface art per planet (rises into view during landing).
const SURFACE_IMG = {
  0:"/surfaces/surface_moon.png", 1:"/surfaces/surface_mars.png", 2:"/surfaces/surface_venus.png",
  3:"/surfaces/surface_jupiter.png", 4:"/surfaces/surface_saturn.png", 5:"/surfaces/surface_uranus.png",
  6:"/surfaces/surface_neptune.png", 7:"/surfaces/surface_sun.png",
};
function PlanetSurface({ planetId, reveal=0 }) {
  if(reveal<=0) return null;
  const img=SURFACE_IMG[planetId]||SURFACE_IMG[0];
  // Surface slab sits at the bottom and rises up as reveal→1.
  const slabH=GH*0.5;
  const top=GH - slabH*reveal*1.1;
  return (
    <img src={img} alt="" draggable={false}
      style={{ position:"absolute",left:"50%",top,transform:"translateX(-50%)",width:GW*1.15,height:"auto",zIndex:3,pointerEvents:"none",filter:"drop-shadow(0 -4px 12px rgba(0,0,0,0.4))" }}/>
  );
}

function FlightArt({planet,landing=false}){
  const moon=planet.id===0;
  return <>
    <style>{'.flightConsole{position:absolute;bottom:0;width:100%;box-sizing:border-box;padding:42px 24px 22px;text-align:center;color:white;background:linear-gradient(transparent,#020919ee);z-index:12}.flightConsole button{font:600 18px system-ui;letter-spacing:2px;border:none;width:100%;height:55px;color:#fff7e4;cursor:pointer;background:radial-gradient(ellipse closest-side,#499fc96b,transparent);touch-action:manipulation}'}</style>
    {moon?<div style={{position:"absolute",inset:0,background:"url(/assets/flight-v7.jpg) "+(landing?"right":"left")+" center/200% 100% no-repeat"}}/>:<>
      <StarsBg/>
      <div style={{position:"absolute",inset:0,background:"linear-gradient(transparent,"+planet.color+"44)"}}/>
      <PlanetSurface planetId={planet.id} reveal={0.66}/>
    </>}
  </>;
}
function Stage4_Orbit({ planet, rocket, wear=0, deficit=0, onComplete, onFail, stageName, stageIndex, totalStages, onBack, activeItem=null, pausedRef=null }) {
  // phases: "intro" (press to begin) → "landing" (marker sweeps, tap in green) → done
  const [phase,setPhase]=useState("intro");
  const [marker,setMarker]=useState(0);     // 0–100 sweeping position
  const [descend,setDescend]=useState(0);    // rocket lowers toward planet 0→1
  const [result,setResult]=useState(null);   // "perfect"|"ok"|"hard"
  const markerRef=useRef(0), dirRef=useRef(1), doneRef=useRef(false), frameRef=useRef(null), descRef=useRef(0);

  // Green landing zone (center). Width shrinks on harder planets.
  const ZONE_C=50, ZONE_HALF= TEST.on ? Math.max(9,18-planet.id*1.4) : Math.max(3, (12 - planet.id*1.0) / Math.pow(1.22,deficit));
  const ZONE_MIN=ZONE_C-ZONE_HALF, ZONE_MAX=ZONE_C+ZONE_HALF;
  // Marker speed scales with planet difficulty
  const SWEEP_BASE = TEST.on ? (0.9+planet.id*0.22) : (1.6 + planet.id*0.42) * Math.pow(1.15,deficit);
  const SWEEP = activeItem==="slowland" ? SWEEP_BASE*0.4 : SWEEP_BASE; // slowland 道具降速 60%

  const finish=useRef(null);
  useEffect(()=>{ Music.play("space"); return ()=>{cancelAnimationFrame(frameRef.current);clearTimeout(finish.current);}; },[]);

  const beginLanding=()=>{
    if(phase!=="intro")return;
    SFX.ignition();
    setPhase("landing");
    const clk=makeFrameClock();
    const tick=()=>{
      if(doneRef.current)return;
      const k=clk();
      if(pausedRef?.current){ frameRef.current=requestAnimationFrame(tick); return; }
      markerRef.current+=dirRef.current*SWEEP*k;
      if(markerRef.current>=100){ markerRef.current=100; dirRef.current=-1; }
      if(markerRef.current<=0){ markerRef.current=0; dirRef.current=1; }
      setMarker(markerRef.current);
      frameRef.current=requestAnimationFrame(tick);
    };
    frameRef.current=requestAnimationFrame(tick);
  };

  const attemptLand=()=>{
    if(phase!=="landing"||doneRef.current||pausedRef?.current)return;
    doneRef.current=true;
    cancelAnimationFrame(frameRef.current);
    const m=markerRef.current;
    const inZone=m>=ZONE_MIN&&m<=ZONE_MAX;
    let res, score;
    if(inZone){
      const precision=1-Math.abs(m-ZONE_C)/ZONE_HALF;
      res= precision>0.5 ? "perfect" : "ok";
      score= res==="perfect" ? 500 : 320;
      SFX.landingConfirmed();
    } else {
      res="hard"; score=120;
      SFX.cloudHit();
    }
    setResult(res);
    // Descent animation
    const start=Date.now();
    const dur= res==="hard"?700:1200;
    const desc=()=>{
      const t=Math.min(1,(Date.now()-start)/dur);
      descRef.current=t; setDescend(t);
      if(t>=1){
        finish.current=setTimeout(()=>{ Music.fadeOut(0.8); onComplete({ score, landing:res }); },400);
        return;
      }
      frameRef.current=requestAnimationFrame(desc);
    };
    desc();
  };

  // Marker color
  const inZoneNow=marker>=ZONE_MIN&&marker<=ZONE_MAX;

  const _t4=themeOf(planet.id);
  return (
    <div style={{ position:"relative",width:GW,height:GH,maxWidth:"100%",overflow:"hidden",userSelect:"none",fontFamily:"system-ui",background:`linear-gradient(180deg, ${_t4.sky.join(", ")})` }}
      >
      <FlightArt planet={planet} landing/>
      {descend>0.65 && <SmokePlume x={GW/2} y={482} intensity={1} spread={1.3}/>}
      <div style={{position:"absolute",inset:"60px 0 0",zIndex:5}} onClick={attemptLand}>
        <div style={{position:"absolute",top:172+121*(1-(1-descend)**2),width:"100%",display:"flex",justifyContent:"center"}}>
          <RocketImg rocket={rocket} wear={wear} height={127} glow={8} thrust={phase==="landing"&&descend<1?"brake":null}/>
        </div>
        <div style={{position:"absolute",top:125,right:26,color:"#fff",fontSize:14}}>高度　{Math.round(32*(1-descend)**2)} m</div>
        {!result&&<div className="flightConsole">
          {phase==="intro"?<button onClick={beginLanding}>開始降落 〉</button>:<>
            <div style={{position:"relative",height:12,margin:"0 15px 12px",borderBottom:"2px solid #fff",background:"repeating-linear-gradient(90deg,#fff9 0 1px,transparent 1px 5%)"}}>
              <div style={{position:"absolute",left:ZONE_MIN+"%",width:ZONE_HALF*2+"%",height:12,background:"#32e6a5aa",boxShadow:"0 0 13px #39eab8"}}/>
              <div style={{position:"absolute",left:marker+"%",width:3,height:29,top:-9,background:inZoneNow?"#aaffcc":"#fff"}}/>
            </div>
            <button onClick={attemptLand}>對準綠區，點擊著陸</button>
          </>}
        </div>}
      </div>

      {/* Result flash */}
      {result && (
        <div style={{ position:"absolute",top:"32%",left:0,right:0,textAlign:"center",zIndex:30 }}>
          <div style={{ fontSize:20,fontWeight:800,color:result==="hard"?C.amber:C.green,letterSpacing:1 }}>
            {result==="perfect"?"完美著陸！":result==="ok"?"成功著陸":"粗糙著陸"}
          </div>
        </div>
      )}

      <StageHUD stageIndex={stageIndex} totalStages={totalStages} planet={planet} score={0} onBack={onBack} stageName={stageName}/>
    </div>
  );
}

// ═══ Stage ready countdown ═══════════════════════════════════════════════════
// 連點、閃避這種一進畫面就計時的小關，先給 3 秒看說明，順便把圖片先載好。
function StageReady({ stage, children }) {
  const needs = stage?.type==="tap" || stage?.type==="dodge";
  const [n,setN]=useState(needs?3:0);
  useEffect(()=>{
    if(n<=0) return;
    SFX.countdownBeep(false);
    const t=setTimeout(()=>setN(x=>x-1),1000);
    return()=>clearTimeout(t);
  },[n]);
  if(n<=0) return children;
  let title, hint, img=null;
  if(stage.type==="tap"){
    const kind=tapKindFor(stage.name||""), ctx=TAP_CONTEXTS[kind]||{};
    title=ctx.verb||"連點！"; hint=ctx.hint||"點越快越好，停手進度會往下掉"; img=TAP_SUBJECT_IMG[kind]||null;
    if(FIELD_TASKS[stage.name]){title=stage.name;hint=FIELD_HELP[FIELD_TASKS[stage.name]];img=null;}
  } else {
    const d=dodgeTextFor(stage.name||""); title=d.title; hint=d.hint;
  }
  return (
    <div style={{ position:"relative",width:"100%",maxWidth:GW,height:GH,maxHeight:"100%",overflow:"hidden",background:"#05060f",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"system-ui",color:C.ink,textAlign:"center",padding:24,boxSizing:"border-box" }}>
      <StarsBg density={1.2}/>
      <div style={{ position:"relative",zIndex:2,display:"flex",flexDirection:"column",alignItems:"center" }}>
        <div style={{ fontSize:12,color:C.inkDim,letterSpacing:2,fontFamily:"monospace",marginBottom:10 }}>{stage.name}</div>
        {img&&<img src={img} alt="" draggable={false} style={{ width:120,height:120,objectFit:"contain",marginBottom:10 }}/>}
        <div style={{ fontSize:22,fontWeight:800,marginBottom:6 }}>{title}</div>
        <div style={{ fontSize:13,color:C.inkDim,marginBottom:18 }}>{hint}</div>
        <div style={{ fontSize:72,fontWeight:900,color:C.amber,fontFamily:"monospace",lineHeight:1 }}>{n}</div>
      </div>
    </div>
  );
}

// ═══ Mission result ════════════════════════════════════════════════════════════
// Each sub-stage contributes score (0 if failed). The big stage passes only if
// total score reaches ≥60% of the maximum possible — otherwise it fails with no funds.
const STAGE_MAX_SCORE = { charge:300, tap:420, dodge:420, land:500 };
const PASS_RATIO = 0.60;
// 月球是新手關，門檻放寬到 50%；其他星球維持 60%。
const passRatioFor = (planet)=> planet?.id===0 ? 0.50 : PASS_RATIO;
// 任務獎金：過關 = 基本 45% + 表現最多 18%；失敗也給基本獎金的兩成當保底。
const missionFunds = (planet, ratio, passed)=> passed
  ? Math.round(planet.baseScore*0.45 + ratio*planet.baseScore*0.18)
  : Math.round(planet.baseScore*0.09);
export function MissionResult({ progress=0,planet, rocket, stages, stageResults, onFinish, onBack }) {
  // Theoretical max = sum of each stage's ceiling.
  // 閃避關得分 = 100 + 剩餘 HP×80，HP 上限看火箭等級，所以滿分也照火箭算
  const stageMax = (st)=> st.type==="dodge" ? 100 + ((rocket?.id ?? 0) + 1)*80 : (STAGE_MAX_SCORE[st.type]||300);
  const maxScore = stages.reduce((s,st)=>s+stageMax(st), 0);
  const gotScore = stageResults.reduce((s,r)=>s+(r.failed?0:(r.score||0)), 0);
  const ratio = maxScore>0 ? Math.min(1, gotScore/maxScore) : 0;
  const pct = Math.round(ratio*100);
  const passRatio = passRatioFor(planet);
  const passed = ratio >= passRatio;
  // Funds tuned so each rocket tier takes several passes: moon~2 for T2, jupiter~4 for T4.
  // Base reward by planet + a smaller performance bonus. failed runs receive a consolation reward.
  const funds = missionFunds(planet, ratio, passed);
  const failed = !passed;

  const [missionName,setMissionName]=useState(getPlayerName());
  const [upload,setUpload]=useState("idle");
  const left=useRef(false);
  const grade=!passed?"未達標":ratio===1?"SSS":ratio>=.95?"S":ratio>=.85?"A":ratio>=.75?"B":"C";
  const total=progress+(passed?pct:0);
  const goal=UNLOCK_THRESHOLD[planet.id];
  const leave=destination=>{
    if(left.current)return;
    left.current=true;
    SFX.stopSuccess();
    onFinish(funds,passed,pct,destination);
  };
  async function submit(){
    const name=missionName.trim();
    if(!name||upload==="sending"||upload==="done")return;
    setUpload("sending");
    savePlayerName(name);
    const ok=await uploadMissionScore({name,planetId:planet.id,score:gotScore,pct,rocketId:rocket.id});
    setUpload(ok?"done":"error");
  }
  useEffect(()=>{
    if(failed)SFX.missionFail();
    else SFX.missionSuccess();
    return ()=>Music.stop();
  },[]);
  return <main className="report7">
    <style>{`
      .report7{position:absolute;inset:0;isolation:isolate;text-align:center;font:15px system-ui;color:#fff9ea;background:#030b16;overflow:hidden}
      .report7:after{content:"";position:absolute;inset:0;background:linear-gradient(#020a15aa,transparent 14%,#031021e8 28%,#031021d9 65%,transparent 80%,#030b17 92%);z-index:-1}
      .report7 button{color:inherit;min-height:44px;font:inherit;cursor:pointer;border:0;background:none}
      .report7 button:disabled{opacity:.6}
      .report7 ol{padding:0;margin:8px 30px;max-height:174px;overflow-y:auto;scrollbar-width:thin}
      .report7 li{display:flex;align-items:center;justify-content:space-between;height:29px;font-variant-numeric:tabular-nums}
      .report7 footer{position:absolute;bottom:9px;width:100%}
      .report7 footer button{display:block;margin:auto}
      .report7 .retry{font-weight:650;font-size:20px;letter-spacing:3px;width:90%;background:radial-gradient(ellipse closest-side,#347bab88,transparent)}
    `}</style>
    <div style={{position:"absolute",inset:0,zIndex:-2}}>
      {planet.id===1?<div style={{height:"100%",background:"url(/assets/storm7.webp) right center/200% 100%"}}/>:<><StarsBg/><PlanetSurface planetId={planet.id} reveal={.48}/></>}
    </div>
    <h1 style={{fontSize:23,letterSpacing:3,margin:"20px 0 6px"}}>{planet.name}任務{passed?"完成":"結束"}</h1>
    <div style={{fontSize:18,color:"#ffd580",letterSpacing:6}}>{!passed?"☆☆☆":ratio>=.85?"★★★":ratio>=.75?"★★☆":"★☆☆"}</div>
    <div style={{fontSize:27,margin:"4px 0"}}><b style={{fontSize:passed?44:26,color:passed?"#ffda8b":"#ffc09a"}}>{grade}</b>　{pct}%</div>
    <div style={{fontSize:13,color:"#c1e9ff"}}>{gotScore} / {maxScore} 分　·　通關門檻 {Math.round(passRatio*100)}%{stages.length>6?"　↕ 滑動明細":""}</div>
    <ol aria-label="任務成績">{stageResults.map((r,i)=><li key={i}>
      <span>{stages[i].name}</span><span style={{color:r.failed?"#ffab94":"#fff"}}>{r.failed?"失敗":r.score||0} / {stageMax(stages[i])}</span>
    </li>)}</ol>
    <b style={{color:"#ffdb86",fontSize:19}}>獎金 +${funds.toLocaleString()}</b>
    <div style={{margin:"10px 30px 5px"}}>{planet.name}探索　{planet.isBoss?total+" 點":total>=goal?"已征服":total+" / "+goal}</div>
    {!planet.isBoss&&<div style={{margin:"0 30px",height:3,background:"#859bb066"}}><div style={{height:3,width:Math.min(100,total/goal*100)+"%",background:"#59eafa"}}/></div>}
    {passed&&<div style={{marginTop:7}}>
      {upload==="done"?<span>已上傳排行榜</span>:<>
        <input aria-label="排行榜名字" placeholder="排行榜名字" maxLength={12} value={missionName} onChange={e=>setMissionName(e.target.value)} style={{width:124,fontSize:16,color:"white",border:0,borderBottom:"1px solid #90cbea",background:"#041328aa",padding:6}}/>
        <button disabled={!missionName.trim()||upload==="sending"} onClick={submit}>{upload==="sending"?"上傳中…":upload==="error"?"失敗，重試":"上傳排名 〉"}</button>
      </>}
    </div>}
    <footer><button className="retry" onClick={()=>leave("mission")}>再次挑戰 〉</button><button onClick={()=>leave("planets")}>返回星圖</button></footer>
  </main>;
}

// ═══ Pre-launch ════════════════════════════════════════════════════════════════
function makeLaneSimple(id,planetId,deficit=0){
  if(TEST.on){ // easy: one wide centered clear gap, slow
    const fromLeft=Math.random()>.5;
    return{id,laneY:100+Math.random()*340,gapCenter:GW/2,gapW:260,spd:(0.4+Math.random()*.2)*(fromLeft?1:-1),type:"cloud",offset:fromLeft?-GW:GW,fromLeft};
  }
  const fromLeft=Math.random()>.5;
  // Underpowered rocket → narrower gap (harder to thread) and faster clouds.
  const gapW=Math.max(70, 170 - deficit*26);        // each missing tier shrinks the gap
  const gapCenter=90+Math.random()*(GW-180);
  // SPEED is the difficulty knob: later planets = faster clouds = shorter launch window.
  const baseSpd=(1.3 + planetId*0.7) * Math.pow(1.18, deficit); // mismatch speeds clouds up
  const spd=(baseSpd + Math.random()*0.4)*(fromLeft?1:-1);
  // A little lightning only on the harder half
  const type = "cloud"; // 閃電改由獨立 LightningStrip 元件處理
  return{id,laneY:100+Math.random()*340,gapCenter,gapW,spd,type,offset:fromLeft?-GW:GW,fromLeft};
}

function ChargeStage({ planet, rocket, wear=0, deficit=0, inventory, stageName, stageIndex, totalStages, onComplete, onFail, onBack, activeItem=null, pausedRef=null }) {
  const results = useContext(StageResultsCtx);
  const [phase,setPhase]=useState("wait"), [lanes,setLanes]=useState([]), [windowOpen,setWindowOpen]=useState(false), [flash,setFlash]=useState(false);
  const phaseRef=useRef("wait"), lanesRef=useRef([]), nextId=useRef(0), slideRef=useRef(null), windowRef=useRef(false);
  const lightningActiveRef=useRef(false);
  const finish=useRef(null);
  const clearLane=l=>Math.abs(l.gapCenter+l.offset-GW/2)<l.gapW/2+14;

  useEffect(()=>{
    Music.play("prelaunch");
    // ONE cloud lane. Difficulty = cloud speed (scales with planet), not count.
    const count=1;
    lanesRef.current=Array.from({length:count},(_,i)=>makeLaneSimple(nextId.current++,planet.id,deficit));
    lanesRef.current.forEach(l=>{l.laneY=168;});
    // 道具：精準導引 → 缺口加寬 40%
    if(activeItem==="widen") lanesRef.current=lanesRef.current.map(l=>({...l,gapW:Math.min(GW*0.7,l.gapW*1.4)}));
    // 道具：天氣雷達 → 雲速降低 50%
    if(activeItem==="radar") lanesRef.current=lanesRef.current.map(l=>({...l,spd:l.spd*0.5}));
    setLanes([...lanesRef.current]);
    const clk=makeFrameClock();
    const slide=()=>{ const k=clk(); if(!pausedRef?.current){ lanesRef.current=lanesRef.current.map(l=>{ let off=l.offset+l.spd*k; const past=l.fromLeft?off>GW+20:off<-GW-20; if(past)off=l.fromLeft?-GW:GW; return{...l,offset:off}; }); } const all=lanesRef.current.every(clearLane)&&(!lightningActiveRef.current||activeItem==="lightning"); if(all&&!windowRef.current){ windowRef.current=true; SFX.windowOpen(); } if(!all) windowRef.current=false; setWindowOpen(all); setLanes([...lanesRef.current]); slideRef.current=requestAnimationFrame(slide); };
    slideRef.current=requestAnimationFrame(slide);
    return()=>{ cancelAnimationFrame(slideRef.current); clearTimeout(finish.current); };
  },[]);

  // You can ALWAYS launch. If the path is blocked, you crash and fail.
  const handleLaunch=()=>{
    if(phaseRef.current!=="wait"||pausedRef?.current||!lanesRef.current.length)return;
    // Is the center blocked by any obstacle right now?
    let blocked=null;
    blocked=lanesRef.current.find(l=>!clearLane(l));
    if(!blocked&&lightningActiveRef.current&&activeItem!=="lightning")blocked={type:"lightning"};
    if(blocked){
      // Launched into an obstacle — crash and fail the stage.
      cancelAnimationFrame(slideRef.current);
      if(blocked.type==="lightning"){ SFX.lightning(); } else { SFX.cloudHit(); }
      setFlash(true);
      phaseRef.current="crashed"; setPhase("crashed");
      finish.current=setTimeout(()=>{ Music.fadeOut(0.6); onFail&&onFail({reason:blocked.type==="lightning"?"遭雷擊":"撞上雲層"}); },900);
      return;
    }
    // Clear path — launch!
    cancelAnimationFrame(slideRef.current);
    SFX.ignition();
    phaseRef.current="igniting"; setPhase("igniting");
    finish.current=setTimeout(()=>{ Music.fadeOut(0.6); onComplete({result:"success",score:300}); },1900);
  };

  return (
    <div style={{ position:"relative",width:GW,height:GH,maxWidth:"100%",overflow:"hidden",background:"#010407",userSelect:"none",fontFamily:"system-ui" }}>
      {flash&&<div style={{ position:"absolute",inset:0,background:"rgba(255,220,30,0.45)",zIndex:99,pointerEvents:"none" }}/>}
      <FlightArt planet={planet} />
      <div style={{position:"absolute",top:55,left:"50%",height:240,borderLeft:"2px dashed "+(windowOpen?"#78ffd4":"#fff7")}}/>
      {phase==="wait"&&lanes.map(l=>{ const gl=Math.max(0,l.gapCenter+l.offset-l.gapW/2),gr=Math.min(GW,l.gapCenter+l.offset+l.gapW/2); if(l.type==="lightning")return null; return <CloudStrip key={l.id} screenY={l.laneY} gapLeft={gl} gapRight={gr} planetId={planet.id}/>; })}
      {/* 閃電：planet>=4 才出現，隨機閃現，按發射時若活躍則中雷 */}
      {planet.id>=4&&phase==="wait"&&<LightningStrip key="charge-lt" screenY={GH*0.38} onHit={a=>{ lightningActiveRef.current=a; }}/>}

      {planet.id===0&&phase==="wait"&&<div style={{position:"absolute",top:490,left:136,width:118,height:69,background:"linear-gradient(#170e11da,transparent)",clipPath:"polygon(29% 0,71% 0,98% 100%,2% 100%)",filter:"blur(5px)",opacity:.7}}/>}
      <style>{'@keyframes ascent7{from{transform:translateY(0)}to{transform:translateY(-640px)}}'}</style>
      {phase!=="crashed"&&<div style={{position:"absolute",top:planet.id===0?309:297,left:0,width:GW,zIndex:6,display:"flex",justifyContent:"center",animation:phase==="igniting"?"ascent7 1.65s cubic-bezier(.55,0,.85,.55) forwards":"none"}}>
        <RocketImg rocket={rocket} wear={wear} site={planet.id===0?"launch":null} height={192} glow={windowOpen?12:5} thrust={phase==="igniting"?"boost":null}/>
      </div>}
      {planet.id===0&&<div style={{position:"absolute",left:0,right:0,top:453,height:100,zIndex:7,pointerEvents:"none",background:phase==="igniting"?"radial-gradient(ellipse,#fffccbdb,#ff9d40aa 18%,transparent 64%)":"radial-gradient(ellipse,#ffbc7420,transparent 58%)"}}/>}
      {phase==="igniting" && <SmokePlume x={GW/2} y={494} intensity={3} spread={2.5} big/>}
      <StageHUD {...{stageIndex,totalStages,planet,onBack,stageName}} score={0}/>
      {phase==="wait"&&<div className="flightConsole">
        <div style={{color:windowOpen?"#7affd6":"#ffd698"}}>{windowOpen?"航道淨空":"等待雲層缺口移至中央"}</div>
        <button onClick={handleLaunch}>點火升空 〉</button>
      </div>}
    </div>
  );
}

// ─── 失敗轉場提示（顯示 1.5 秒後自動進下一關）─────────────────────────────
function FailBanner({ stageName, reason, onDone, onRetry=null }) {
  useEffect(()=>{
    // 有重試卡時不自動消失，等玩家選擇
    if(onRetry) return;
    const t = setTimeout(onDone, 1500);
    return ()=> clearTimeout(t);
  },[onRetry]);
  const label = reason==="lightning"?"⚡ 遭雷擊！" : reason==="debris"?"💥 被擊中！" : reason==="撞上雲層"?"☁️ 撞上雲層！" : reason==="遭雷擊"?"⚡ 遭雷擊！" : reason==="未在時限內完成"?"⏱ 時間到！" : "✗ 任務失敗";
  return (
    <div style={{ position:"absolute",inset:0,zIndex:50,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.78)",fontFamily:"system-ui" }}>
      <div style={{ background:"rgba(239,68,68,0.12)",border:"1px solid rgba(239,68,68,0.4)",borderRadius:20,padding:"28px 36px",textAlign:"center",maxWidth:280 }}>
        <img src="/assets/ui_cracked_shield.png" alt="" style={{width:60,height:60,objectFit:"contain",marginBottom:10}}/>
        <div style={{ fontSize:18,fontWeight:800,color:"#EF4444",marginBottom:6 }}>{label}</div>
        <div style={{ fontSize:12,color:"#7A8EA0",marginBottom:14 }}>{stageName}</div>
        {onRetry ? (
          // 有重試卡：顯示選擇
          <div style={{ display:"flex",flexDirection:"column",gap:10,marginTop:8 }}>
            <button onClick={onRetry}
              style={{ background:"rgba(245,166,35,0.18)",border:"1px solid rgba(245,166,35,0.5)",borderRadius:12,padding:"11px 0",color:"#F5A623",fontSize:13,fontWeight:800,cursor:"pointer",fontFamily:"monospace" }}>
              🔄 使用重試卡重來
            </button>
            <button onClick={onDone}
              style={{ background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:12,padding:"9px 0",color:"rgba(255,255,255,0.4)",fontSize:12,cursor:"pointer" }}>
              放棄，繼續下一關
            </button>
          </div>
        ) : (
          <>
            <div style={{ fontSize:11,color:"rgba(255,255,255,0.35)",fontFamily:"monospace",letterSpacing:1 }}>得 0 分 — 繼續下一關</div>
            <div style={{ marginTop:16,height:3,background:"rgba(255,255,255,0.08)",borderRadius:2,overflow:"hidden" }}>
              <div style={{ height:"100%",background:"#EF4444",borderRadius:2,animation:"failbar 1.5s linear forwards" }}/>
            </div>
          </>
        )}
      </div>
      <style>{`@keyframes failbar { from{width:100%} to{width:0%} }`}</style>
    </div>
  );
}

// ─── 成功轉場（0.8 秒後自動進下一關）────────────────────────────────────────
function SuccessBanner({ stageName, score, onDone }) {
  useEffect(()=>{
    const t = setTimeout(onDone, 900);
    return ()=> clearTimeout(t);
  },[]);
  return (
    <div style={{ position:"absolute",inset:0,zIndex:50,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.7)",fontFamily:"system-ui" }}>
      <div style={{ background:"rgba(52,211,153,0.1)",border:"1px solid rgba(52,211,153,0.35)",borderRadius:20,padding:"24px 36px",textAlign:"center",maxWidth:280 }}>
        <div style={{ fontSize:11,color:"rgba(52,211,153,0.6)",letterSpacing:3,fontFamily:"monospace",marginBottom:8 }}>STAGE CLEAR</div>
        <div style={{ fontSize:16,fontWeight:700,color:"#34D399",marginBottom:4 }}>{stageName}</div>
        {score>0&&<div style={{ fontSize:13,color:"rgba(245,166,35,0.8)",fontFamily:"monospace" }}>+{score}</div>}
        <div style={{ marginTop:14,height:2,background:"rgba(52,211,153,0.15)",borderRadius:1,overflow:"hidden" }}>
          <div style={{ height:"100%",background:"#34D399",borderRadius:1,animation:"successbar 0.9s linear forwards" }}/>
        </div>
      </div>
      <style>{`@keyframes successbar { from{width:100%} to{width:0%} }`}</style>
    </div>
  );
}


function Mission({ progress=0,planet, rocket, wear=0, inventory={}, onUseItem, onFinish, onBack }) {
  const stages=planet.stages;
  const [stageIdx,setStageIdx]=useState(0);
  const [stageResults,setStageResults]=useState([]);
  const [showResult,setShowResult]=useState(false);
  const [failBanner,setFailBanner]=useState(null);
  const [successBanner,setSuccessBanner]=useState(null);
  const pendingSuccessRef=useRef(null);
  const pendingFailRef=useRef(null);
  // 道具選擇：每關開始前可選一個道具使用
  const [activeItem,setActiveItem]=useState(null); // 本關使用的道具 id
  const [retryKey,setRetryKey]=useState(0); // 增加此值強制 remount 當前 stage
  const [showItemPicker,setShowItemPicker]=useState(false);
  const [paused,setPaused]=useState(false);
  const pausedRef=useRef(false); // RAF closure 用 ref 才能即時讀到最新值
  const setPausedSync=(v)=>{ pausedRef.current=v; setPaused(v); };
  const itemCount = Object.values(inventory).reduce((a,b)=>a+b,0);

  const completeStage=(result)=>{
    const curIdx = stageIdx;
    const stageName = stages[curIdx]?.name||"";
    const score = result?.score||0;
    // 最後一關直接進結算，不顯示 banner
    if(curIdx+1>=stages.length){
      setStageResults(prev=>[...prev,{...result}]);
      setShowResult(true);
      return;
    }
    // 中間關：顯示成功 banner，消失後推進
    pendingSuccessRef.current=()=>{
      setStageResults(prev=>[...prev,{...result}]);
      setActiveItem(null);
      setStageIdx(curIdx+1);
      setSuccessBanner(null);
      SFX.stageComplete();
    };
    setSuccessBanner({ stageName, score });
  };
  const retryStage=()=>{
    onUseItem&&onUseItem("retry");
    setActiveItem(null);
    setFailBanner(null);
    setRetryKey(k=>k+1); // 強制 remount 當前 stage
  };

  const failStage=(reason)=>{
    const curIdx = stageIdx;
    const reasonStr = typeof reason==="string"?reason:reason?.reason||"";
    const hasRetry = (inventory["retry"]||0) > 0;
    setActiveItem(null);
    pendingFailRef.current = ()=>{
      setStageResults(prev=>[...prev,{failed:true,reason,score:0}]);
      const next=curIdx+1;
      if(next>=stages.length){ setShowResult(true); }
      else { setStageIdx(next); }
      setFailBanner(null);
    };
    setFailBanner({ stageName: stages[curIdx]?.name||"", reason: reasonStr, hasRetry, curIdx });
  };

  if(showResult) return <MissionResult progress={progress} planet={planet} rocket={rocket} stages={stages} stageResults={stageResults} onFinish={onFinish} onBack={onBack}/>;

  const stage=stages[stageIdx];
  const k=`${planet.id}-${stageIdx}-${retryKey}`; // retryKey 讓重試卡也能強制 remount
  // How many tiers below the recommended rocket is the player flying? 0 = adequate.
  // Each missing tier ramps difficulty so an extreme mismatch (e.g. T1 → Sun) is
  // effectively impossible, while a 1-tier gap is merely hard.
  const deficit = Math.max(0, planet.unlockRocket - (rocket?.id ?? 0));
  const underpowered = deficit > 0;
  // 當前關卡適用的道具（stage 已定義，可安全使用）
  const applicableItems = ITEMS.filter(it=>{
    if(stage.name==="引力彈弓加速"&&it.id==="lightning")return false;
    if(!(inventory[it.id]>0)) return false;
    const types = ITEM_STAGE_TYPES[it.id];
    return !types || types.includes(stage?.type);
  });
  const p={ planet,rocket,wear,inventory,stage,stageName:stage.name,stageIndex:stageIdx,totalStages:stages.length,underpowered,deficit,onBack,onComplete:completeStage,onFail:failStage,activeItem,pausedRef };

  // TEST MODE: instant-win helpers so you can race to the final stage/planet
  // without playing every sub-stage. Each gives full marks for the stage(s).
  const skipStage=()=>{ completeStage({ score: STAGE_MAX_SCORE[stage.type]||300, perfect:true }); };
  const winAll=()=>{
    const results=stages.map(st=>({ score: STAGE_MAX_SCORE[st.type]||300, perfect:true }));
    setStageResults(results); setShowResult(true);
  };
  const testBar = TEST.on ? (
    <div style={{ position:"absolute",bottom:8,left:8,right:8,zIndex:40,display:"flex",gap:8 }}>
      <button onClick={skipStage} style={{ flex:1,padding:"9px 0",background:"rgba(52,211,153,0.18)",border:"1px solid rgba(52,211,153,0.5)",borderRadius:10,color:C.green,fontSize:11,fontFamily:"monospace",fontWeight:700,cursor:"pointer" }}>⏭ 跳過本關</button>
      <button onClick={winAll} style={{ flex:1,padding:"9px 0",background:"rgba(245,166,35,0.18)",border:"1px solid rgba(245,166,35,0.5)",borderRadius:10,color:C.amber,fontSize:11,fontFamily:"monospace",fontWeight:700,cursor:"pointer" }}>⏯ 秒過整關(滿分)</button>
    </div>
  ) : null;

  // Route by engine type
  const StageEl =
    stage.name==="引力彈弓加速" ? <Sling key={k} {...p}/> :
    planet.id===1 && FIELD_TASKS[stage.name] ? <MarsField key={k} {...p} Hud={StageHUD} kind={FIELD_TASKS[stage.name]}/> :
    stage.type==="charge" ? <ChargeStage key={k} {...p}/> :
    stage.type==="tap"    ? <Stage2_Booster key={k} {...p}/> :
    stage.type==="dodge"  ? <Stage3_Exosphere key={k} {...p}/> :
    stage.type==="land"   ? <Stage4_Orbit key={k} {...p}/> :
    <Stage2_Booster key={k} {...p}/>;
  // 道具選擇器（疊在小關畫面上）
  const itemPickerUI = showItemPicker ? (
    <div style={{ position:"absolute",inset:0,zIndex:60,background:"rgba(0,0,0,0.88)",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"system-ui" }}>
      <div style={{ color:"rgba(255,255,255,0.5)",fontSize:11,letterSpacing:2,fontFamily:"monospace",marginBottom:4 }}>選擇道具（本關使用）</div>
      <div style={{ fontSize:9,color:"rgba(255,255,255,0.25)",marginBottom:16,fontFamily:"monospace" }}>只顯示本關有效道具</div>
      <div style={{ display:"flex",flexDirection:"column",gap:10,width:280 }}>
        {applicableItems.length===0 && (
          <div style={{ textAlign:"center",color:"rgba(255,255,255,0.3)",fontSize:12,padding:"20px 0" }}>
            本關沒有適用道具
          </div>
        )}
        {applicableItems.map(it=>(
          <button key={it.id} onClick={()=>{ setActiveItem(it.id); onUseItem&&onUseItem(it.id); setShowItemPicker(false); setPausedSync(false); setRetryKey(k=>k+1); SFX.uiTap(); }}
            style={{ display:"flex",alignItems:"center",gap:12,background:`${it.color}18`,border:`1px solid ${it.color}55`,borderRadius:14,padding:"12px 16px",cursor:"pointer",textAlign:"left" }}>
            <img src={it.img} alt={it.name} style={{ width:36,height:36,objectFit:"contain" }}/>
            <div>
              <div style={{ fontSize:13,fontWeight:700,color:it.color }}>{it.name}</div>
              <div style={{ fontSize:11,color:"rgba(255,255,255,0.45)",marginTop:2 }}>{it.desc}</div>
            </div>
          </button>
        ))}
        <button onClick={()=>{ setShowItemPicker(false); setPausedSync(false); }}
          style={{ background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:12,padding:"10px",color:"rgba(255,255,255,0.4)",fontSize:12,cursor:"pointer" }}>
          不使用道具
        </button>
      </div>
    </div>
  ) : null;

  // 道具提示按鈕（右下角，有道具時顯示）
  const itemHintBtn = (!showItemPicker && applicableItems.length>0 && !activeItem && !showResult && !failBanner) ? (
    <button onClick={()=>{ SFX.uiTap(); setShowItemPicker(true); setPausedSync(true); }}
      style={{ position:"absolute",bottom:145,right:12,zIndex:35,background:"rgba(0,0,0,0.7)",border:"1px solid rgba(255,255,255,0.2)",borderRadius:12,padding:"6px 10px",cursor:"pointer",display:"flex",alignItems:"center",gap:6 }}>
      <span style={{ fontSize:16 }}>🎒</span>
      <span style={{ fontSize:10,color:"rgba(255,255,255,0.6)",fontFamily:"monospace" }}>{itemCount}</span>
    </button>
  ) : null;

  // 已使用道具提示
  const activeItemBadge = activeItem ? (()=>{
    const it = ITEMS.find(i=>i.id===activeItem);
    return it ? (
      <div style={{ position:"absolute",bottom:145,right:12,zIndex:35,background:`${it.color}22`,border:`1px solid ${it.color}55`,borderRadius:12,padding:"6px 10px",display:"flex",alignItems:"center",gap:6 }}>
        <img src={it.img} alt={it.name} style={{ width:16,height:16,objectFit:"contain" }}/>
        <span style={{ fontSize:10,color:it.color,fontFamily:"monospace" }}>{it.name} 生效中</span>
      </div>
    ) : null;
  })() : null;

  return (
    <div style={{ position:"relative",width:"100%",height:"100%" }}>
      <StageResultsCtx.Provider value={stageResults}><StageReady key={k} stage={stage}>{StageEl}</StageReady></StageResultsCtx.Provider>
      {testBar}
      {itemHintBtn}
      {activeItemBadge}
      {itemPickerUI}
      {successBanner && (
        <SuccessBanner
          stageName={successBanner.stageName}
          score={successBanner.score}
          onDone={()=>{ if(pendingSuccessRef.current){ pendingSuccessRef.current(); pendingSuccessRef.current=null; } }}
        />
      )}
      {failBanner && (
        <FailBanner
          stageName={failBanner.stageName}
          reason={failBanner.reason}
          onDone={()=>{ if(pendingFailRef.current){ pendingFailRef.current(); pendingFailRef.current=null; } }}
          onRetry={failBanner.hasRetry ? ()=>retryStage() : null}
        />
      )}
    </div>
  );
}

// ─── Shell screens ─────────────────────────────────────────────────────────────
function Home({ onLaunch, onRnD, onSurvival, onLeaderboard, playerName, funds, rocketId, maxRocket=0, onSelectRocket, launches, rocketUses={}, onReset, inventory={}, onWatchAd, adCount=0 }) {
  const rocket=ROCKETS[rocketId];
  const wear=wearLevel(rocketUses[rocketId]||0);
  const next=ROCKETS[maxRocket+1], pct=next?Math.min(100,(funds/next.cost)*100):100;
  const canPrev=rocketId>0, canNext=rocketId<maxRocket;
  const startedRef=useRef(false);
  const [adCountLocal,setAdCountLocal]=useState(adCount);
  // Try to start music on mount (works if audio already unlocked from a previous screen)
  useEffect(()=>{ Music.play("home"); },[]);
  // Browsers block audio until a user gesture — (re)start music on first tap.
  const kickAudio=()=>{ initAudio(); if(!startedRef.current){ startedRef.current=true; Music.play("home", true); } };
  return (
    <div style={{ position:"relative",width:GW,height:GH,maxWidth:"100%",overflow:"hidden",fontFamily:"system-ui",color:C.ink }}
      onClick={kickAudio} onTouchStart={kickAudio}>

      <StarsBg/>
      <style>{`
        .launch7 {position:absolute;inset:0;text-align:center;background:linear-gradient(transparent 47%,#03102150 59%,#030e1b95 75%),url(/assets/launch-v7.jpg) center/100% 100% no-repeat}
        .launch7 button {font:inherit;color:inherit;background:none;border:0;cursor:pointer;min-height:44px;min-width:44px}
        .launch7 button:disabled {opacity:.18;cursor:default}
        .launch7 button:active:not(:disabled) {color:#63e6ff}
        .launch7 nav {position:absolute;bottom:14px;display:flex;width:100%;justify-content:space-around}
        .launch7 nav button {font-size:14px;letter-spacing:2px}
        .launch7 nav img {display:block;margin:0 auto 6px;width:24px;height:24px;object-fit:contain}

        .launch7 .launch {width:100%;font-size:21px;letter-spacing:4px;font-weight:650;background:radial-gradient(ellipse closest-side,#439ada55,transparent)}
      `}</style>
      <section className="launch7" aria-label="發射基地">

        <div style={{position:"absolute",inset:"16px 20px auto",display:"flex",justifyContent:"space-between",fontSize:13}}>
          <span>發射 {launches} 次</span><strong style={{color:"#ffcf80"}}>${funds.toLocaleString()}</strong>
        </div>
        <div style={{position:"relative",marginTop:51,fontSize:49,fontStyle:"italic",fontWeight:950,letterSpacing:3}}>T-MINUS</div>
        <div style={{letterSpacing:9,fontSize:13}}>火箭倒數</div>
        <div style={{position:"relative",margin:"12px 18px",display:"flex",alignItems:"center",justifyContent:"space-between",fontSize:34}}>
          <button aria-label="上一艘火箭" disabled={!canPrev} onClick={()=>onSelectRocket?.(rocketId-1)}>‹</button>
          <RocketImg rocket={rocket} wear={wear} thrust={null} site="base" height={266} glow={9}/>
          <button aria-label="下一艘火箭" disabled={!canNext} onClick={()=>onSelectRocket?.(rocketId+1)}>›</button>
        </div>
        <div style={{position:"relative"}}>
          <strong style={{fontSize:19,letterSpacing:2}}>{rocket.name}</strong>
          <div style={{fontSize:13,margin:"6px 0",color:wear>=2?"#ffba81":"#bcdaef"}}>{WEAR_LABEL[wear]} · {next ? next.name+" 研發 "+Math.floor(pct)+"%" : "已達最高型號"}</div>
          <button className="launch" onClick={()=>{SFX.uiTap();onLaunch();}}>準備發射  〉</button>
        </div>
        <nav aria-label="基地功能">
          {[[onSurvival,"生存挑戰","rocket_launch"],[onRnD,"研發中心","wrench_gear"],[onLeaderboard,"排行榜","trophy"]].map(([action,label,icon])=>(
            <button key={label} onClick={()=>{SFX.uiTap();action?.();}}><img src={"/assets/ui_"+icon+".png"} alt=""/>{label}</button>
          ))}
        </nav>
      </section>
      <div style={{position:"absolute",left:20,right:20,top:526,maxHeight:92,overflowY:"auto"}}>
        {/* 道具欄 + 看廣告 */}
        <div style={{ marginTop:8,background:"rgba(255,255,255,0.03)",border:`1px solid ${C.border}`,borderRadius:12,padding:"10px 14px" }}>
          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8 }}>
            <div style={{ fontSize:9,color:C.inkDim,letterSpacing:2,fontFamily:"monospace" }}>道具欄 ({Object.values(inventory).reduce((a,b)=>a+b,0)}/{MAX_INVENTORY})</div>
            <button onClick={()=>{ SFX.uiTap(); onWatchAd&&onWatchAd(item=>{ setAdCountLocal(todayAdCount()); }); }}
              style={{ fontSize:10,color:adCountLocal>=MAX_AD_PER_DAY?C.inkDim:C.amber,background:"transparent",border:`1px solid ${adCountLocal>=MAX_AD_PER_DAY?"rgba(255,255,255,0.1)":"rgba(245,166,35,0.4)"}`,borderRadius:8,padding:"3px 10px",cursor:adCountLocal>=MAX_AD_PER_DAY?"not-allowed":"pointer",fontFamily:"monospace" }}>
              <><img src="/assets/ui_play_screen.png" alt="" style={{width:14,height:14,objectFit:"contain",verticalAlign:"middle",marginRight:4}}/> 看廣告換道具 ({MAX_AD_PER_DAY-adCountLocal}次)</>
            </button>
          </div>
          <div style={{ display:"flex",gap:8,flexWrap:"wrap" }}>
            {ITEMS.filter(it=>it.id!=="retry").map(it=>{
              const count=inventory[it.id]||0;
              if(count===0) return null;
              return (
                <div key={it.id} style={{ display:"flex",alignItems:"center",gap:4,background:`${it.color}18`,border:`1px solid ${it.color}44`,borderRadius:8,padding:"4px 8px" }}>
                  <img src={it.img} alt={it.name} style={{ width:18,height:18,objectFit:"contain" }}/>
                  <span style={{ fontSize:10,color:it.color,fontWeight:700 }}>{it.name}</span>
                  {count>1&&<span style={{ fontSize:9,color:C.inkDim }}>×{count}</span>}
                </div>
              );
            })}
            {ITEMS.filter(it=>it.id!=="retry").every(it=>!(inventory[it.id]>0))&&(
              <div style={{ fontSize:10,color:"rgba(255,255,255,0.2)",fontFamily:"monospace" }}>尚無道具，看廣告獲得</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PlanetSelect({ onSelect, onBack, funds, rocketId, isPlanetUnlocked, planetNeedsBetterRocket, maxPlanetCleared, planetProgress={}, onPlanetLeaderboard }) {
  const [id,select]=useState(Math.min(maxPlanetCleared+1,PLANETS.length-1));
  const scroll=useRef(null);
  const x=i=>i%2===0?272:110;
  const y=i=>105+(7-i)*139;
  const target=PLANETS[id];
  const unlocked=isPlanetUnlocked(id);
  const needs=planetNeedsBetterRocket(id);
  const progress=i=>i<=maxPlanetCleared?'已征服 ✓':PLANETS[i].isBoss?'最終挑戰':(planetProgress[i]||0)+' / '+UNLOCK_THRESHOLD[i];
  useEffect(()=>{
    const el=scroll.current;
    el.scrollTop=y(id)-el.clientHeight/2;
  },[id]);
  return <main className="orbit7">
    <style>{`
      .orbit7{position:absolute;inset:0;isolation:isolate;overflow:hidden;color:#fff7e8;font-family:system-ui;background:#030c19}
      .orbit7 button{border:0;background:none;cursor:pointer;color:inherit;min-height:44px;font:inherit}
      .orbit7 button:active{color:#61eafa}
      .orbit7 header,.orbit7 footer{position:absolute;width:100%;display:flex;align-items:center;justify-content:space-between;background:#041121de}
      .orbit7 header{top:0;height:60px;font-size:19px}
      .orbit7 footer{bottom:0;height:128px;flex-direction:column;justify-content:center;gap:4px;background:linear-gradient(transparent,#041121 18%)}
      .orbit7 .chart{position:absolute;inset:60px 0 120px;overflow-y:auto;touch-action:pan-y;scrollbar-width:none;background:radial-gradient(ellipse at 80% 40%,#18538a59,transparent 70%)}
      .orbit7 .world{position:absolute;display:flex;width:260px;align-items:center;gap:14px;text-align:left;font-size:18px;font-weight:700}
      .orbit7 .sphere{width:110px;height:110px;flex:none;border-radius:50%;background-image:url(/assets/worlds-v7.jpg);background-size:300% 300%}
      .orbit7 [aria-pressed=true] .sphere{outline:2px dashed #6ef5ff;outline-offset:5px;box-shadow:0 0 26px #0acaff66}
      .orbit7 small{display:block;color:#b3cede;font-size:13px;margin-top:5px}
      .orbit7 .go{font-size:21px;letter-spacing:3px;width:90%;background:radial-gradient(ellipse closest-side,#448ac059,transparent)}
    `}</style>
    <StarsBg density={2}/>
    <div className="chart" ref={scroll} aria-label="滑動探索航線">
      <div style={{height:y(-1)+90,position:"relative"}}>
        <svg width="390" height="100%" style={{position:"absolute",pointerEvents:"none"}}>
          {PLANETS.map(p=><path key={p.id} d={`M${x(p.id-1)} ${y(p.id-1)} C${x(p.id-1)} ${y(p.id)+36} ${x(p.id)} ${y(p.id)+103} ${x(p.id)} ${y(p.id)}`} fill="none" stroke={isPlanetUnlocked(p.id)?"#5bf5ff":"#73879c"} strokeWidth="3" strokeLinecap="round" strokeDasharray="1 10"/>)}
        </svg>
        <div className="world" style={{top:y(-1)-55,left:x(-1)-55}}><span className="sphere" style={{backgroundPosition:"100% 100%"}}/>地球</div>
        {PLANETS.map(({id:i,name})=><button key={i} className="world" aria-pressed={i===id}
          onClick={()=>{SFX.uiTap();select(i);}}
          style={{padding:0,top:y(i)-55,left:i%2?x(i)-55:x(i)-205,flexDirection:i%2?"row":"row-reverse",textAlign:i%2?"left":"right"}}>
          <span className="sphere" style={{backgroundPosition:(i%3)*50+"% "+Math.floor(i/3)*50+"%",filter:isPlanetUnlocked(i)?"none":"brightness(.52)"}}/>
          <span>{name}<small>{isPlanetUnlocked(i)?progress(i):"尚未解鎖"}</small></span>
        </button>)}
      </div>
    </div>
    <header>
      <button onClick={onBack} style={{width:66}}>‹ 基地</button>
      <b>太陽系探索</b>
      <button style={{width:66,fontSize:14}} onClick={()=>onPlanetLeaderboard(target)}>排行</button>
    </header>
    <footer>
      <div style={{fontSize:14}}>{target.name} · {target.stages.length} 段任務 · {ROCKETS[rocketId].name}</div>
      <small>{unlocked ? (rocketId<target.unlockRocket?"推力不足，建議換用 "+ROCKETS[target.unlockRocket].name:progress(id)) : needs?"需要研發 "+ROCKETS[target.unlockRocket].name:"請先征服 "+PLANETS[id-1]?.name}</small>
      <button className="go" disabled={!unlocked} onClick={()=>{if(unlocked){SFX.uiTap();onSelect(target);}}}>{unlocked?"前往"+target.name+" 〉":"尚未解鎖"}</button>
    </footer>
  </main>;
}

// 修復費用：基礎費 × 火箭等級倍率
// T1最便宜，T5最貴；戰損越重越貴
const REPAIR_BASE = { 1:400, 2:1000, 3:2200 }; // 戰損1/2/3的基礎費
const REPAIR_TIER = [1, 1.4, 2.2, 4.0, 7.5];   // T1~T5 的倍率
function repairCost(rocketId, wear) {
  if(wear<=0) return 0;
  return Math.round((REPAIR_BASE[wear]||1000) * (REPAIR_TIER[rocketId]||1));
}
// 道具購買價格
const ITEM_PRICES = { radar:1200, shield:1500, retry:2000, widen:1200, lightning:1800, slowland:1500 };

function RnD({ onBack, funds, rocketId, rocketUses={}, onUnlock, onRepair, onBuyItem, inventory={} }) {
  const [shop,setShop]=useState(false);
  const last=Math.min(rocketId+1,ROCKETS.length-1);
  const [model,setModel]=useState(()=>rocketUses[rocketId]?rocketId:last);
  const [selected,setSelected]=useState(0);
  const [notice,setNotice]=useState("");
  const rocket=ROCKETS[model], item=ITEMS[selected];
  const owned=model<=rocketId;
  const wear=owned?wearLevel(rocketUses[model]||0):0;
  const count=Object.values(inventory).reduce((sum,n)=>sum+n,0);
  const price=shop?ITEM_PRICES[item.id]:owned?(wear?repairCost(model,wear):0):rocket.cost;
  const blocked=shop&&count>=MAX_INVENTORY?"道具欄已滿":!price?"機體完好":funds<price?"尚差 $"+(price-funds).toLocaleString():"";
  function switchTo(change,value){
    SFX.uiTap();
    setNotice("");
    change(value);
  }
  function confirm(){
    if(blocked)return;
    SFX.uiTap();
    if(shop){
      onBuyItem(item.id,price);
      setNotice("已購入 "+item.name+" ×1");
    }else if(owned){
      onRepair(model,price);
      setNotice("維修完成");
    }else{
      onUnlock(rocket);
      setNotice("已研發並選用 "+rocket.name);
    }
  }
  return <main className={'bay7'+(shop?' stock':'')}>
    <style>{`
      .bay7{position:absolute;inset:0;color:#fff8e8;text-align:center;font:15px system-ui;background:#071324 url(/assets/bay-v7.jpg) left center/200% 100% no-repeat;isolation:isolate}
      .bay7.stock{background-position:right center}
      .bay7:before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(#020b19eb,transparent 20%,transparent 50%,#020d1bc9 66%,#020d1be0)}
      .bay7.stock:before{background:linear-gradient(#020d1be6,#03112270 30%,#03112294 63%,#020d1bf0 85%)}
      .bay7 button{background:none;border:none;min-height:44px;min-width:44px;font:inherit;color:inherit;cursor:pointer;text-shadow:0 1px 6px #010912}
      .bay7 button:active:not(:disabled){color:#74edf9}
      .bay7 header,.bay7 nav,.bay7 .models{display:flex;justify-content:space-between;align-items:center;padding:0 16px}
      .bay7 header{height:64px}
      .bay7 header button{font-size:21px;font-weight:700}
      .bay7 header strong{color:#ffd899}
      .bay7 .models{height:385px;font-size:38px}
      .bay7 .models button:disabled{visibility:hidden}
      .bay7 h2{font-size:21px;letter-spacing:2px;margin:8px 0}
      .bay7 .supplies{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:13px 22px 0}
      .bay7 .supplies button{height:118px;font-size:14px;letter-spacing:1px}
      .bay7 .supplies img{display:block;width:49px;height:49px;object-fit:contain;padding:8px;margin:0 auto 7px;border-radius:50%}
      .bay7 [aria-pressed=true] img{outline:2px dashed #64effa;filter:drop-shadow(0 0 9px #46c8ff77)}
      .bay7 .decision{position:absolute;top:492px;left:0;right:0}
      .bay7 .decision button{font-size:20px;letter-spacing:3px;width:90%;margin-top:5px;background:radial-gradient(ellipse closest-side,#3d90be66,transparent)}
      .bay7 .decision button:disabled{background:none;color:#b6ccda;font-size:16px}
      .bay7 nav{position:absolute;bottom:12px;left:0;right:0;justify-content:space-evenly}
      .bay7 nav button{padding:12px;letter-spacing:2px}
      .bay7 nav button[aria-pressed=true]{color:#60edf9;border-bottom:2px solid}
    `}</style>
    <header>
      <button onClick={()=>shop?switchTo(setShop,false):onBack()}>‹　{shop?"道具欄":"研發中心"}</button>
      <strong>${funds.toLocaleString()}</strong>
    </header>
    {shop?<section>
      <div>持有　{count} / {MAX_INVENTORY}</div>
      <div className="supplies">
        {ITEMS.map((it,i)=><button key={it.id} aria-pressed={selected===i} onClick={()=>switchTo(setSelected,i)}>
          <img src={it.img} alt=""/>{it.name} ×{inventory[it.id]||0}
        </button>)}
      </div>
    </section>:<section>
      <div className="models">
        <button aria-label="上一型" disabled={model===0} onClick={()=>switchTo(setModel,model-1)}>‹</button>
        <RocketImg rocket={rocket} wear={wear} thrust={null} site="hangar" height={334} glow={6}/>
        <button aria-label="下一型" disabled={model===last} onClick={()=>switchTo(setModel,model+1)}>›</button>
      </div>
      <h2>{rocket.name}</h2>
    </section>}
    <div className="decision">
      <div>{shop?item.name+" · "+item.desc:owned?WEAR_LABEL[wear]:"下一代火箭"}</div>
      <div style={{color:"#ffd7a2",height:23,marginTop:5}}>{price>0?(shop?"單價":owned?"維修費用":"研發費用")+" $"+price.toLocaleString():"已擁有"}</div>
      <button disabled={!!blocked} onClick={confirm}>{blocked||(shop?"購買道具 〉":owned?"維修火箭 〉":"研發火箭 〉")}</button>
      <div role="status" style={{fontSize:13,color:"#8ef2dc"}}>{notice}</div>
    </div>
    <nav aria-label="研發功能">
      <button onClick={onBack}>基地</button>
      <button aria-pressed={!shop} onClick={()=>switchTo(setShop,false)}>研發中心</button>
      <button aria-pressed={shop} onClick={()=>switchTo(setShop,true)}>道具欄</button>
    </nav>
  </main>;
}

// ─── Save system (big-stage checkpoints only; localStorage) ─────────────────────
const SAVE_KEY = "tminus_save_v1";
function loadSave(){
  try{
    const raw=localStorage.getItem(SAVE_KEY);
    if(!raw)return null;
    const s=JSON.parse(raw);
    if(typeof s!=="object"||s===null)return null;
    return s;
  }catch(e){ return null; }
}
function writeSave(data){
  try{ localStorage.setItem(SAVE_KEY, JSON.stringify(data)); }catch(e){}
}
function clearSave(){ try{ localStorage.removeItem(SAVE_KEY); }catch(e){} }

// 遊戲畫面固定以 390×700 設計，這裡算出等比縮放倍率，讓任何螢幕都完整塞得下
// （矮螢幕縮小、電腦大螢幕最多放大到 1.4 倍）
function useViewScale(){
  const calc=()=>{
    const vv=window.visualViewport;
    const w=vv?vv.width:window.innerWidth, h=vv?vv.height:window.innerHeight;
    return Math.min(1.4, w/GW, h/GH);
  };
  const [s,setS]=useState(calc);
  useEffect(()=>{
    const on=()=>setS(calc());
    window.addEventListener("resize",on); window.addEventListener("orientationchange",on);
    window.visualViewport&&window.visualViewport.addEventListener("resize",on);
    return()=>{ window.removeEventListener("resize",on); window.removeEventListener("orientationchange",on); window.visualViewport&&window.visualViewport.removeEventListener("resize",on); };
  },[]);
  return s;
}

export default function App() {
  const saved = (typeof window!=="undefined") ? loadSave() : null;
  const [screen,setScreen]=useState("home");
  const [playerName]=useState(getPlayerName());
  const [survivalKey,setSurvivalKey]=useState(0); // 重新挑戰用
  const [leaderboardMode,setLeaderboardMode]=useState("survival");
  const [leaderboardPlanet,setLeaderboardPlanet]=useState(null);
  const [planet,setPlanet]=useState(null);
  const [funds,setFunds]=useState(saved?.funds ?? 0);
  // maxRocket = highest tier OWNED (unlocks via R&D). rocketId = currently SELECTED
  // rocket for missions (can be any 0..maxRocket). Buying a new rocket bumps maxRocket
  // and auto-selects it, but you can switch back to older rockets from the base.
  const [maxRocket,setMaxRocket]=useState(saved?.maxRocket ?? saved?.rocketId ?? 0);
  const [rocketId,setRocketId]=useState(saved?.rocketId ?? 0);
  const [launches,setLaunches]=useState(saved?.launches ?? 0);
  const [rocketUses,setRocketUses]=useState(saved?.rocketUses ?? {}); // {rocketId: timesUsed} → battle damage
  // Cumulative clear-score per planet id: {0: 165, 1: 80, ...}. A planet counts as
  // "cleared" once its total reaches UNLOCK_THRESHOLD[id]. Each pass adds its %.
  const [planetProgress,setPlanetProgress]=useState(saved?.planetProgress ?? {});
  // inventory: { itemId: count } e.g. { radar:1, retry:2 }
  const [inventory,setInventory]=useState(saved?.inventory ?? {});
  const [adCount,setAdCount]=useState(todayAdCount());

  // 看廣告換道具（假廣告，5秒後給道具）
  const watchAd=(onDone)=>{
    if(adCount>=MAX_AD_PER_DAY){ alert("今天廣告次數已用完，明天再來！"); return; }
    const total = Object.values(inventory).reduce((a,b)=>a+b,0);
    if(total>=MAX_INVENTORY){ alert("道具欄已滿（最多10個），先用掉再來！"); return; }
    // 模擬廣告播放（正式上架後換成 AdMob）
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.92);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:system-ui;color:white";
    let sec = 5;
    overlay.innerHTML = `<div style="font-size:14px;color:#7A8EA0;letter-spacing:2px;margin-bottom:12px;font-family:monospace">廣告播放中</div><div id="ad-sec" style="font-size:48px;font-weight:900">${sec}</div><div style="font-size:11px;color:#7A8EA0;margin-top:12px">看完廣告獲得隨機道具</div>`;
    document.body.appendChild(overlay);
    const timer = setInterval(()=>{
      sec--;
      const el = document.getElementById("ad-sec");
      if(el) el.textContent = sec;
      if(sec<=0){
        clearInterval(timer);
        document.body.removeChild(overlay);
        // 給隨機道具
        const available = ITEMS.filter(it=>(inventory[it.id]||0)<1); // 沒有才給
        const pick = available.length>0
          ? available[Math.floor(Math.random()*available.length)]
          : ITEMS[Math.floor(Math.random()*ITEMS.length)];
        const ni = {...inventory, [pick.id]:(inventory[pick.id]||0)+1};
        setInventory(ni);
        addAdCount();
        setAdCount(todayAdCount());
        persist({ inventory:ni });
        onDone && onDone(pick);
      }
    },1000);
  };

  // 使用道具
  const useItem=(itemId)=>{
    if(!inventory[itemId]) return;
    const ni={...inventory,[itemId]:inventory[itemId]-1};
    if(ni[itemId]<=0) delete ni[itemId];
    setInventory(ni);
    persist({ inventory:ni });
  };

  // Persist a snapshot. Called only at big-stage checkpoints (not mid-mission).
  const persist=(over={})=>{
    writeSave({
      funds, maxRocket, rocketId, launches, rocketUses, planetProgress, inventory,
      savedAt: Date.now(), ...over,
    });
  };

  // A planet is "conquered" once accumulated clear-score ≥ its threshold.
  const isPlanetConquered=(pid)=> (planetProgress[pid]||0) >= UNLOCK_THRESHOLD[pid];
  // Highest conquered planet (for gating the next one).
  const maxPlanetCleared = (()=>{ let m=-1; for(let i=0;i<PLANETS.length;i++){ if(isPlanetConquered(i)) m=i; else break; } return m; })();

  const isPlanetUnlocked=(pid)=>{
    const prog = pid===0 || pid<=maxPlanetCleared+1;       // story progress
    const tier = maxRocket >= PLANETS[pid].unlockRocket;    // owns a strong-enough rocket
    return prog && tier;
  };
  // Does the player have progress but lack the rocket? (used to nudge upgrade)
  const planetNeedsBetterRocket=(pid)=> (pid===0||pid<=maxPlanetCleared+1) && maxRocket < PLANETS[pid].unlockRocket;
  const currentWear=wearLevel(rocketUses[rocketId]||0);
  const viewScale=useViewScale();

  return (
    <div style={{ position:"fixed",inset:0,background:"#06060F",display:"flex",alignItems:"center",justifyContent:"center",overflow:"hidden" }}>
    <div style={{ position:"relative",width:GW*viewScale,height:GH*viewScale,flexShrink:0 }}>
    <div style={{ position:"absolute",top:0,left:0,width:GW,height:GH,transform:`scale(${viewScale})`,transformOrigin:"top left",overflow:["leaderboard","planets","rnd"].includes(screen)?"auto":"hidden" }} onClick={initAudio}>
      {screen==="home"&&<Home onLaunch={()=>setScreen("planets")} onRnD={()=>setScreen("rnd")}
        onSurvival={()=>{ setScreen("survival"); }}
        onLeaderboard={()=>{ setLeaderboardMode("survival"); setLeaderboardPlanet(null); setScreen("leaderboard"); }}
        playerName={playerName} funds={funds} rocketId={rocketId} maxRocket={maxRocket} onSelectRocket={(id)=>{ const nid=Math.max(0,Math.min(maxRocket,id)); setRocketId(nid); SFX.uiTap(); persist({ rocketId:nid }); }} launches={launches} rocketUses={rocketUses} inventory={inventory} adCount={adCount} onWatchAd={watchAd} onReset={()=>{ clearSave(); setFunds(0); setMaxRocket(0); setRocketId(0); setLaunches(0); setRocketUses({}); setPlanetProgress({}); setInventory({}); }}/>}
      {screen==="planets"&&<PlanetSelect onSelect={p=>{setPlanet(p);setScreen("mission");}} onBack={()=>setScreen("home")} funds={funds} rocketId={rocketId} isPlanetUnlocked={isPlanetUnlocked} planetNeedsBetterRocket={planetNeedsBetterRocket} maxPlanetCleared={maxPlanetCleared} planetProgress={planetProgress} onPlanetLeaderboard={p=>{ setLeaderboardMode("mission"); setLeaderboardPlanet(p); setScreen("leaderboard"); }}/>}
      {screen==="mission"&&planet&&<Mission key={launches} progress={planetProgress[planet.id]||0} planet={planet} rocket={ROCKETS[rocketId]} wear={currentWear} inventory={inventory} onUseItem={useItem} onFinish={(e,passed,pct,destination)=>{
        const nf=funds+e, nl=launches+1;
        // 只有失敗才戰損，過關不磨損火箭
        const nu=passed ? rocketUses : {...rocketUses,[rocketId]:(rocketUses[rocketId]||0)+1};
        // Only a passing run (≥60%) adds its score toward conquering the planet.
        const np={...planetProgress}; if(passed){ np[planet.id]=(np[planet.id]||0)+(pct||0); }
        setFunds(nf); setLaunches(nl); setRocketUses(nu); setPlanetProgress(np);
        persist({ funds:nf, launches:nl, rocketUses:nu, planetProgress:np }); // checkpoint save
        setScreen(destination);
      }} onBack={()=>setScreen("planets")}/>}
      {screen==="rnd"&&<RnD onBack={()=>setScreen("home")} funds={funds} rocketId={maxRocket} rocketUses={rocketUses} inventory={inventory}
        onUnlock={r=>{ if(funds>=r.cost){ const nf=funds-r.cost; setFunds(nf); setMaxRocket(r.id); setRocketId(r.id); persist({ funds:nf, maxRocket:r.id, rocketId:r.id }); } }}
        onRepair={(rid,cost)=>{ if(funds>=cost){ const nf=funds-cost; const nu={...rocketUses,[rid]:0}; setFunds(nf); setRocketUses(nu); persist({ funds:nf, rocketUses:nu }); } }}
        onBuyItem={(itemId,price)=>{
          const total=Object.values(inventory).reduce((a,b)=>a+b,0);
          if(funds>=price && total<MAX_INVENTORY){
            const nf=funds-price;
            const ni={...inventory,[itemId]:(inventory[itemId]||0)+1};
            setFunds(nf); setInventory(ni); persist({ funds:nf, inventory:ni });
          }
        }}/>}
      {screen==="survival"&&<SurvivalMode key={survivalKey} rocket={ROCKETS[rocketId]} wear={2} playerName={playerName}
        onBack={()=>setScreen("home")}
        onRestart={()=>setSurvivalKey(k=>k+1)}
        onShowLeaderboard={(mode,planet)=>{ setLeaderboardMode(mode); setLeaderboardPlanet(planet||null); setScreen("leaderboard"); }}/>}
      {screen==="leaderboard"&&<LeaderboardPage mode={leaderboardMode} planetId={leaderboardPlanet?.id??0} planetName={leaderboardPlanet?.name||""} onBack={()=>setScreen(leaderboardMode==="survival"&&!leaderboardPlanet?"home":leaderboardPlanet?"planets":"home")}/>}
      
    </div>
    </div>
    </div>
  );
}
