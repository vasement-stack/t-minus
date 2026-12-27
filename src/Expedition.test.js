import {act,render,screen,fireEvent} from "@testing-library/react";
import {PLANETS} from "./App";
import {Expedition,missions} from "./Expedition";
import {FIELD_TASKS} from "./MarsField";
jest.mock("./audio",()=>({Music:{play:jest.fn()},SFX:{uiTap:jest.fn(),stageComplete:jest.fn()}}));
test("every interactive mission has a dedicated scene",()=>{
 const names=PLANETS.flatMap(p=>p.stages).filter(s=>s.type==="tap").map(s=>s.name);
 expect(names.sort()).toEqual(["建立月球基地",...Object.keys(FIELD_TASKS),...Object.keys(missions)].sort());
});
beforeEach(()=>jest.useFakeTimers());
afterEach(()=>jest.useRealTimers());
function enter(name){
 const onComplete=jest.fn(),onFail=jest.fn(),pausedRef={current:false};
 render(<Expedition Hud={()=>null} planet={PLANETS[2]} stageName={name} pausedRef={pausedRef} onComplete={onComplete} onFail={onFail}/>);
 const area=screen.getByLabelText(name);
 area.getBoundingClientRect=()=>({width:195,height:350,left:10,top:20});
 function pointer(type,x,y){
   const event=new MouseEvent(type,{bubbles:true,clientX:10+x/2,clientY:20+y/2});
   Object.defineProperty(event,"pointerId",{value:1});
   fireEvent(area,event);
 }
 return {pointer,onComplete,onFail,pausedRef};
}
const wait=ms=>act(()=>jest.advanceTimersByTime(ms));
test("survey locks each signal, pauses and settles only once",()=>{
 const {pointer,onComplete,onFail,pausedRef}=enter("溫室效應調查");
 wait(20000);
 pointer("pointerdown",80,326);wait(1100);
 pausedRef.current=true;wait(20000);pausedRef.current=false;
 pointer("pointermove",275,244);wait(1100);
 pointer("pointermove",222,444);wait(2000);
 expect(onComplete).toHaveBeenCalledTimes(1);
 expect(onComplete).toHaveBeenCalledWith({score:420});
 expect(onFail).not.toHaveBeenCalled();
});
test("cooling needs deliberate contact, random taps time out",()=>{
 const {pointer,onComplete,onFail}=enter("探測器散熱維護");
 pointer("pointerdown",20,50);pointer("pointerup",20,50);wait(19500);
 expect(onComplete).not.toHaveBeenCalled();
 expect(onFail).toHaveBeenCalledTimes(1);
});
test("ice drill needs cooling breaks",()=>{
 const {pointer,onFail}=enter("穿透厚冰層鑽探");
 pointer("pointerdown",200,360);wait(4500);
 expect(onFail).toHaveBeenCalledWith({reason:"系統過熱"});
});
test("the collector catches six moving samples",()=>{
 const {pointer,onComplete}=enter("光環塵埃收集");
 pointer("pointerdown",62,480);
 for(const x of [62,194,317,126,245,79]){
   pointer("pointermove",x,480);
   wait(986);
 }
 wait(700);
 expect(onComplete).toHaveBeenCalledTimes(1);
});
test("three separate timing windows release the locks",()=>{
 const {pointer,onComplete}=enter("土星環外圍減速");
 wait(768);
 for(let i=0;i<3;i++){
   pointer("pointerdown",195,440);pointer("pointerup",195,440);wait(1536);
 }
 expect(onComplete).toHaveBeenCalledTimes(1);
});
test("cooling between drilling cycles completes the stage",()=>{
 const {pointer,onComplete}=enter("穿透厚冰層鑽探");
 for(let n=0;n<2;n++){
   pointer("pointerdown",195,320);wait(2600);
   pointer("pointerup",195,320);wait(1700);
 }
 expect(onComplete).toHaveBeenCalledTimes(1);
});
