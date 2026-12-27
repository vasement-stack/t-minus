import {useEffect,useRef,useState} from "react";
import {Music,SFX} from "./audio";
import "./expedition.css";

// [interaction, atlas tile, instrument label]
export const missions={
  "推進器分離":["timing",4,"分離鎖"],
  "探測器散熱維護":["cool",0,"散熱閥"],
  "溫室效應調查":["scan",1,"大氣熱源"],
  "強磁場防護":["power",5,"磁場強度"],
  "穿透厚冰層鑽探":["power",2,"鑽探深度"],
  "尋找深海熱泉生命":["scan",3,"熱泉生物"],
  "土星環外圍減速":["timing",4,"制動脈衝"],
  "光環塵埃收集":["collect",4,"星環微粒"],
  "尋找碳氫生命":["scan",3,"碳氫訊號"],
  "鑽石海洋探測":["scan",3,"結晶訊號"],
  "極低溫能源調配":["power",5,"能源輸出"],
  "磁場異常修正":["wire",6,"磁極校準"],
  "微弱陽光採集":["collect",4,"光子"],
  "高壓鑽石雨收集":["collect",7,"鑽石碎片"],
  "軌道修正偏離":["timing",4,"軌道校正"],
  "極寒系統除冰":["wipe",7,"除冰面積"],
  "深空通訊天線修復":["wire",7,"天線接點"],
  "耐熱護盾全開":["power",5,"護盾功率"],
  "太陽風暴電磁修復":["wire",6,"電磁線路"],
  "太陽能極限充電":["power",8,"電池容量"],
  "測量太陽耀斑":["scan",8,"耀斑熱源"],
  "重力井深淵掙扎":["timing",8,"逃逸脈衝"],
  "量子數據傳輸":["wire",6,"量子通道"]
};
const hints={
  scan:"拖曳準星到亮圈內，保持一秒",
  cool:"按住橘色熱點降溫，依序打開三個閥門",
  wire:"從 1 開始，依序滑過四個接點",
  power:"按住累積進度，過熱前放開冷卻",
  timing:"游標進入亮區時點擊，完成三次",
  wipe:"滑動刮除冰霜，露出八成表面",
  collect:"左右滑動收集器，接住六枚樣本"
};
const points=[[80,326],[275,244],[221,443],[96,456]];
const vents=[[144,385],[219,385],[305,385]];
const samples=[62,194,317,126,245,79,299,182];
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
export function scene(tile){
  const pos=i=>(i*104+2)/212*100+"%";
  return "url(/assets/field11.webp) "+pos(tile%3)+" "+pos(Math.floor(tile/3))+"/312% 312%";
}
export function Expedition({Hud,Ship,rocket,wear,planet,stageName,stageIndex,totalStages,onBack,pausedRef,onComplete,onFail}){
  const [kind,tile,label]=missions[stageName];
  const state=useRef({x:195,y:357,age:0,started:false,id:null,count:0,lock:0,heat:0,progress:0,drop:0,marker:0,done:false});
  const [v,draw]=useState({...state.current});
  const frost=useRef(null);
  useEffect(()=>{
    const s=state.current;
    Music.play("flying");
    if(frost.current){
      const ctx=frost.current.getContext("2d",{willReadFrequently:true});
      ctx.globalCompositeOperation="source-over";
      ctx.fillStyle="#b7e2f6f2";ctx.fillRect(0,0,390,390);
      for(let i=0;i<2600;i++){
        ctx.fillStyle=i%2?"#ffffff66":"#5398ba33";
        ctx.fillRect(Math.random()*390,Math.random()*390,2,Math.random()*8);
      }
      ctx.globalCompositeOperation="destination-out";ctx.lineCap="round";ctx.lineWidth=80;
      s.ctx=ctx;
    }
    let last=performance.now(),frame,finish,sweep=0;
    function tick(now){
      const dt=Math.min(.08,(now-last)/1000);last=now;
      if(!pausedRef.current&&!document.hidden){
        const held=s.id!==null;
        if(s.started)s.age+=dt;
        if(kind==="timing"){sweep+=dt;s.marker=50-50*Math.cos(sweep/.49);if(Math.abs(s.marker-50)>=17)s.hit=false;}
        if(kind==="scan"||kind==="cool"){
          const target=(kind==="scan"?points:vents)[s.count];
          const inside=held&&target&&Math.hypot(s.x-target[0],s.y-target[1])<(kind==="cool"?35:42);
          s.lock=inside?s.lock+dt*(kind==="cool"?1.45:1):0;
          if(s.lock>=1){s.count++;s.lock=0;SFX.uiTap()}
          s.progress=(s.count+s.lock)/3;
        }
        if(kind==="power"){
          s.heat=Math.max(0,s.heat+dt*(held?30:-51));
          if(held)s.progress+=dt/5;
        }
        if(kind==="collect"&&s.started){
          s.drop+=dt*.91;
          const dx=Math.abs(samples[s.index%samples.length]-s.x);
          if(s.drop>=.88&&dx<50){s.count++;s.progress=s.count/6;s.drop=0;SFX.uiTap()}
          if(s.drop>=1||s.drop===0){s.index++;s.drop=0}
        }
        if(kind==="wipe"&&s.dirty){
          const pixels=s.ctx.getImageData(0,0,390,390).data;
          let clear=0;
          for(let i=3;i<pixels.length;i+=4)if(pixels[i]<128)clear++;
          s.progress=clear/(390*390*.8);s.dirty=false;
        }
        if(s.progress>=1||s.age>=18||s.heat>=100){
          s.done=true;
          s.message=s.heat>=100?"系統過熱":s.progress>=1?"任務完成":"任務逾時";
          const won=s.message==="任務完成";
          if(won)SFX.stageComplete();
          finish=setTimeout(()=>won?onComplete({score:420}):onFail({reason:s.message}),550);
        }
        if(s.started||kind==="timing")draw({...s});
      }
      if(!s.done)frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>{cancelAnimationFrame(frame);clearTimeout(finish)};
  },[kind,pausedRef]);
  function move(e){
    const s=state.current;
    if(pausedRef.current||s.done||e.pointerId!==s.id)return;
    const rect=e.currentTarget.getBoundingClientRect();
    const x=clamp((e.clientX-rect.left)*390/rect.width,0,390);
    const y=clamp((e.clientY-rect.top)*700/rect.height,0,700);
    if(kind==="wipe"&&s.ctx){
      s.ctx.beginPath();s.ctx.moveTo(s.first?x:s.x,(s.first?y:s.y)-155);
      s.ctx.lineTo(x+.01,y-155);s.ctx.stroke();s.dirty=true;
    }
    if(kind==="wire"&&s.count<4){
      const [a,b]=points[s.count];
      if(Math.hypot(x-a,y-b)<38){s.count++;s.progress=s.count/4;SFX.uiTap()}
    }
    s.x=x;s.y=y;s.first=false;
  }
  function start(e){
    const s=state.current;
    if(s.done||s.id!==null||pausedRef.current)return;
    s.started=true;s.first=true;s.id=e.pointerId;s.index??=0;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if(kind==="timing"){
      if(Math.abs(s.marker-50)<17&&!s.hit){s.count++;s.progress=s.count/3;s.hit=true;SFX.uiTap()}
    }
    move(e);
  }
  function end(e){
    const s=state.current;
    if(s.id===e.pointerId){s.id=null;s.lock=0}
  }
  const color=kind==="cool"?"#ffb366":"#88f7ff";
  const pct=Math.min(100,Math.floor(v.progress*100));
  const targets=kind==="cool"?vents:points;
  const separation=stageName==="推進器分離";
  const art=separation?"url(/assets/launch-v7.webp) center top/100% auto":scene(tile);
  return <section className="field11" style={{"--signal":color}}>
    <div className="vista" style={{background:art}}/>
    <Hud {...{planet,stageIndex,totalStages,stageName,onBack}} score={Math.floor(pct*4.2)}/>
    <div className="instruments" aria-label={stageName} onPointerDown={start} onPointerMove={move}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <div className="readout">{label}　{kind==="power"||kind==="wipe"?pct+"%":v.count+" / "+(kind==="wire"?4:kind==="collect"?6:3)}</div>
      {kind==="wipe"&&<canvas ref={frost} width={390} height={390}/>}
      {kind==="wire"&&<svg width="390" height="700">
        <polyline points={points.slice(0,v.count).map(p=>p.join(",")).join(" ")} stroke={color} fill="none" strokeWidth="4"/>
      </svg>}
      {["scan","cool","wire"].includes(kind)&&targets.map(([x,y],i)=>{
        if(kind==="scan"&&(i!==v.count||i>=3))return null;
        return <div key={i} className="node" style={{left:x,top:y,opacity:i>v.count ? .5 : 1,
          color:i<v.count?"#87ffbd":color,background:i===v.count?"conic-gradient(#63ffe486 "+v.lock*360+"deg,#06142477 0)":"#11182780"}}>
          {i<v.count?"✓":kind==="wire"?i+1:i===v.count?Math.floor(v.lock*100)+"%":""}
        </div>
      })}
      {kind==="scan"&&<div className="reticle" style={{left:v.x,top:v.y}}>{v.lock>0?"":"＋"}</div>}
      {kind==="power"&&<div className="heat" style={{color:v.heat>74?"#ff8a61":color}}>溫度 {Math.round(v.heat)}°C
        <div style={{width:v.heat+"%"}}/></div>}
      {separation&&<div style={{left:195,top:194,transform:"translateX(-50%)"}}>
        <Ship rocket={rocket} wear={wear} height={188} thrust="boost"/>
        {[-1,1].map(side=><div key={side} className="booster" style={{transform:"translate("+side*(42+v.count*3)+"px,"+(v.count===3?150:0)+"px) rotate("+side*v.count*4+"deg)",opacity:v.count===3?0:1}}/>)}
      </div>}
      {kind==="timing"&&<div className="rail"><b style={{left:v.marker+"%"}}/></div>}
      {kind==="collect"&&<>
        <i style={{left:samples[(v.index||0)%samples.length],top:166+350*v.drop}}/>
        <div className="scoop" style={{left:v.x}}/>
      </>}
      <footer>
        <small>{remainingTime(v)}　·　{pct}%</small>
        <div className="track"><div style={{width:pct+"%"}}/></div>
        {v.message||hints[kind]}
      </footer>
    </div>
  </section>
}
function remainingTime(v){return v.started?Math.max(0,Math.ceil(18-v.age))+" 秒":"觸碰開始"}
