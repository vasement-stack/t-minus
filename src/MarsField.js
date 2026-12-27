import {useEffect,useRef,useState} from "react";
import {Music,SFX} from "./audio";

export const FIELD_TASKS={"地下鑽探水源":"drill","太陽能板清理":"clean","尋找遠古生命跡象":"scan"};
export const FIELD_HELP={
  drill:"按住鑽探，放開降溫",
  clean:"滑動清除沙塵，恢復 85% 發電效率",
  scan:"拖曳對準化石中心，停留一秒"
};

function prepareDust(canvas){
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const wash=ctx.createLinearGradient(0,0,160,395);
  wash.addColorStop(0,"#d98849e8");
  wash.addColorStop(.6,"#ae582cd9");
  wash.addColorStop(1,"#81391aea");
  ctx.fillStyle=wash;
  ctx.fillRect(0,0,390,395);
  for(let i=0;i<13000;i++){
    ctx.fillStyle=i%2?"#35170830":"#ffd1994a";
    ctx.fillRect(Math.random()*390,Math.random()*395,Math.random()*3,1);
  }
  ctx.globalCompositeOperation="destination-out";
  ctx.lineCap="round";
  ctx.lineWidth=78;
  return ctx;
}

export function MarsField({kind,Hud,stageName,stageIndex,totalStages,planet,onBack,pausedRef,onComplete,onFail}){
  const canvas=useRef(), brush=useRef(null);
  const state=useRef({x:94,y:270,heat:0,progress:0,left:15,down:false,active:false,done:false});
  const [view,update]=useState({...state.current});
  const drill=kind==="drill", clean=kind==="clean";
  useEffect(()=>{
    const s=state.current;
    if(clean)brush.current=prepareDust(canvas.current);
    Music.play("flying");
    let previous=performance.now(),frame,finish;
    function tick(now){
      const dt=Math.min(.1,(now-previous)/1000);
      previous=now;
      if(!pausedRef?.current&&s.active&&!s.done){
        s.left=Math.max(0,s.left-dt);
        if(drill){
          s.heat=Math.max(0,s.heat+dt*(s.down?29:-43));
          if(s.down)s.progress+=dt*17;
        }else if(clean&&s.dirty){
          s.dirty=false;
          const pixels=brush.current.getImageData(0,0,390,395).data;
          let wiped=0;
          for(let i=3;i<pixels.length;i+=4)if(pixels[i]<128)wiped++;
          s.progress=100*wiped/(390*395);
        }else if(!clean){
          s.progress=s.down&&Math.hypot(s.x-200,s.y-396)<46?s.progress+dt*100:0;
        }
        const pass=s.progress>=(clean?85:100);
        if(pass||s.left<=0||s.heat>=100){
          s.done=true;
          const failed=s.heat>=100||!pass;
          if(!failed)SFX.stageComplete();
          Music.fadeOut(.4);
          finish=setTimeout(()=>failed?onFail({reason:s.heat>=100?"鑽頭過熱":"任務逾時"}):onComplete({score:420}),450);
        }
        update({...s});
      }
      if(!s.done)frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>{cancelAnimationFrame(frame);clearTimeout(finish);};
  },[kind]);

  function track(e){
    const s=state.current;
    if(!s.down||s.pointer!==e.pointerId||s.done||pausedRef?.current)return;
    const box=e.currentTarget.getBoundingClientRect();
    const x=(e.clientX-box.left)*390/box.width,y=(e.clientY-box.top)*700/box.height;
    if(clean){
      const ctx=brush.current;
      ctx.beginPath();
      ctx.moveTo(s.first?x-.1:s.x,(s.first?y:s.y)-203);
      ctx.lineTo(x,y-203);
      ctx.stroke();
      s.dirty=true;
    }
    s.x=x;s.y=y;s.first=false;
  }
  function start(e){
    const s=state.current;
    if(s.done||s.down||pausedRef?.current)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    s.pointer=e.pointerId;s.first=true;s.down=true;s.active=true;
    track(e);
  }
  function release(e){
    const s=state.current;
    if(s.pointer===e.pointerId)s.down=false;
  }
  const pct=Math.min(100,Math.floor(view.progress));
  const label=drill?'深度 '+pct+' m　溫度 '+Math.round(view.heat)+'°C':clean?'發電效率 '+pct+'%':'鎖定 '+pct+'%';
  const color=view.heat>75?'#ff8345':'#60ffe3';
  return <section style={{position:"relative",height:700,color:"#fff",fontFamily:"system-ui",background:"url(/assets/mars7.webp) "+(drill?"left":clean?"center":"right")+" center/300% 100%"}}>
    <Hud {...{stageName,stageIndex,totalStages,planet,onBack}} score={0}/>
    <div aria-label={stageName} onPointerDown={start} onPointerMove={track} onLostPointerCapture={release} onPointerUp={release} onPointerCancel={release}
      style={{position:"absolute",inset:0,touchAction:"none",userSelect:"none",cursor:"crosshair"}}>
      {clean?<canvas width={390} height={395} ref={canvas} style={{position:"absolute",top:203,left:0,opacity:.96}}/>:
       drill?<div style={{position:"absolute",top:188,left:186,width:18,height:12+pct*3.47,background:"linear-gradient(90deg,#211611,#dfa35f,#fff1ce,#615140,#302115)",boxShadow:"0 0 0 5px #180a05ab"}}>
        <div style={{position:"absolute",left:-10,bottom:-24,width:38,height:52,background:"repeating-linear-gradient(-32deg,#34251a,#ffcf86 6px,#68513a 10px)",clipPath:"polygon(0 0,100% 0,90% 63%,50% 100%,10% 63%)"}}/>
        {view.down&&<div style={{position:"absolute",bottom:-54,left:-30,width:78,height:65,background:"radial-gradient(#fff,#ff96238f,transparent 67%)"}}/>}
       </div>:
       <div style={{position:"absolute",left:view.x-58,top:view.y-58,width:112,height:112,borderRadius:"50%",border:"2px solid #83fffc",boxShadow:"0 0 15px #19d2eb88",background:"conic-gradient(#58fdf677 "+pct+"%,transparent 0)",textAlign:"center",lineHeight:"112px",fontSize:25}}>＋</div>}
      <div style={{position:"absolute",bottom:0,width:"100%",textAlign:"center",padding:"38px 0 26px",background:"linear-gradient(transparent,#060e19ee)",pointerEvents:"none"}}>
        {label}　{Math.ceil(view.left)} s
        <div style={{margin:"12px auto",height:3,width:275,background:"#ffffff42"}}><div style={{height:"100%",width:(drill?view.heat:pct)+"%",background:color}}/></div>
        {view.done?(view.heat>=100?"鑽頭過熱":pct>=(clean?85:100)?"任務完成":"任務逾時"):FIELD_HELP[kind]}
      </div>
    </div>
  </section>;
}
