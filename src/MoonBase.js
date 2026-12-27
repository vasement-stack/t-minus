import {useEffect,useRef,useState} from 'react';
import {SFX,Music} from './audio';

const rocks=[[97,351],[190,315],[283,372]];
const steps=['滑過三塊月岩，清出基地用地','拖曳居住艙到發光區域','點擊左側支架展開太陽能板','點擊右側天線接通能源','基地已上線'];
function Part({id,x,y,size,style={}}){
  return <div style={{position:'absolute',pointerEvents:'none',left:x-size/2,top:y-size/2,width:size,height:size,
    background:'url(/assets/modules8.webp) '+(id%2?'right':'left')+' '+(id>1?'bottom':'top')+'/200% 200%',
    filter:'drop-shadow(5px 7px 4px #05081188)',...style}}/>;
}

export function MoonBase({Hud,pausedRef,onComplete,...props}){
  const [step,setStep]=useState(0),[cleared,setCleared]=useState(0),[drag,setDrag]=useState(null);
  const active=useRef(null),mask=useRef(0),callback=useRef(onComplete);
  callback.current=onComplete;
  useEffect(()=>{Music.play('space')},[]);
  useEffect(()=>{
    if(step!==4)return;
    const timer=setTimeout(()=>{Music.fadeOut(.6);callback.current({score:420})},2200);
    return ()=>clearTimeout(timer);
  },[step]);
  function advance(n){SFX.uiTap();setStep(n)}
  function handle(e){
    if(pausedRef?.current||step>1)return;
    const box=e.currentTarget.getBoundingClientRect();
    const x=(e.clientX-box.left)*390/box.width,y=(e.clientY-box.top)*700/box.height;
    if(e.type==='pointerdown'){
      if(active.current!==null||y<100||(step===1&&Math.hypot(x-195,y-515)>78))return;
      active.current=e.pointerId;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    if(active.current!==e.pointerId)return;
    if(e.type==='pointerup')active.current=null;
    if(step===0){
      rocks.forEach(([a,b],i)=>{
        if(Math.hypot(x-a,y-b)<46&&!(mask.current&(1<<i))){
          mask.current|=1<<i;
          setCleared(mask.current);
          SFX.uiTap();
          if(mask.current===7)setStep(1);
        }
      });
    }else if(e.type==='pointerup'){
      setDrag(null);
      if(Math.hypot(x-195,y-337)<78)advance(2);
    }else setDrag([x,y]);
  }
  const done=step===4;
  return <div style={{position:'absolute',inset:0,overflow:'hidden',touchAction:'none',color:'white',textAlign:'center',userSelect:'none'}}>
    <style>{'.moonTool{position:absolute;width:100px;height:120px;top:304px;border:none;background:radial-gradient(ellipse,#89edff66,transparent 70%);cursor:pointer}.moonTool:focus-visible{outline:2px solid white}'}</style>
    <div onPointerDown={handle} onPointerMove={handle} onPointerUp={handle} onPointerCancel={()=>{active.current=null;setDrag(null)}}
      style={{position:'absolute',inset:0,background:'url(/assets/base8.webp) center/100% 100%',transform:done?'scale(1)':'scale(1.09)',transition:'transform 2s ease-out'}}>
      {step===0&&rocks.map(([x,y],i)=>cleared&(1<<i)?null:<Part key={i} id={2} x={x} y={y} size={75}/>)}
      {step===1&&<div style={{position:'absolute',left:113,top:354,width:160,height:42,borderRadius:'50%',border:'2px dashed #abfaff',boxShadow:'inset 0 0 26px #63faff77'}}/>}
      {step>0&&<Part id={0} x={step===1?drag?.[0]??195:195} y={step===1?drag?.[1]??515:337} size={step===1&&!drag?132:185}/>}
      {step>=2&&<Part id={1} x={80} y={361} size={112} style={{transform:step===2?'scaleX(.24)':'none',transition:'transform .55s'}}/>}
      {step===2&&<button className="moonTool" style={{left:30}} aria-label="展開太陽能板" onClick={()=>advance(3)}/>}
      {step>=3&&<Part id={3} x={309} y={343} size={122}/>}
      {step===3&&<button className="moonTool" style={{left:259}} aria-label="接通能源" onClick={()=>advance(4)}/>}
      {[80,158,195,230,309].map((x,i)=><span key={x} style={{position:'absolute',left:x,top:i===4?314:365,width:5,height:4,borderRadius:5,background:'#fffde1',boxShadow:'0 0 8px 3px #ffbe5b,0 0 28px 10px #ffb45188',opacity:done?1:0,transition:'opacity .3s '+i*.19+'s'}}/>)}
    </div>
    <div aria-live="polite" style={{position:'absolute',bottom:0,width:'100%',padding:'60px 0 35px',background:'linear-gradient(transparent,#020a18)',pointerEvents:'none'}}>
      <small style={{color:'#ffda99',letterSpacing:3}}>{['01 整地','02 搭建','03 供電','04 啟動','月球基地'][step]}</small>
      <div style={{marginTop:10,fontSize:17}}>{steps[step]}</div>
    </div>
    <Hud {...props} score={done?420:0}/>
  </div>
}
