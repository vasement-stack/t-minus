import {MoonBase} from "./MoonBase";
import {act,render,fireEvent,screen} from '@testing-library/react';
import App,{MissionResult} from './App';
jest.mock('./firebase',()=>({getMissionLeaderboard:async()=>[]}));
jest.mock('./audio',()=>({SFX:new Proxy({},{get:()=>()=>{}}),Music:new Proxy({},{get:()=>()=>{}}),initAudio:()=>{}}));
HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>({addColorStop(){}})});
test('launch, locked planet, leaderboard and return',async()=>{
 render(<App/>);
 const click=t=>fireEvent.click(screen.getByText(t));
 click(/星球探索/);
 expect(document.querySelector('.go').disabled).toBe(false);
 expect(document.querySelector('.go').textContent).toContain('月球');
 click('火星');
 expect(document.querySelector('.go').disabled).toBe(true);
 click('月球');
 click(/‹ 基地/);
 click(/星球探索/);
 await act(async()=>{click('排行');});
 expect(document.body.textContent).toContain('月球');
});
test('mission',()=>{
 render(<App/>);
 fireEvent.click(screen.getByText(/星球探索/));
 fireEvent.click(document.querySelector('.go'));
 expect(document.body.textContent).toContain('火箭升空');
});

const save=()=>JSON.parse(localStorage.getItem('tminus_save_v1'));
function enterBay(state){
  localStorage.setItem('tminus_save_v1',JSON.stringify(state));
  render(<App/>);
  fireEvent.click(screen.getByText("研發中心"));
}
test('research sends pilots to exploration without spending funds',()=>{
  enterBay({funds:550});
  fireEvent.click(screen.getByText(/前往星球探索/));
  expect(save().funds).toBe(550);
  expect(document.querySelector('.go').textContent).toContain('月球');
});
test('launch opens survival and prior passes grant ships without losing inventory',()=>{
 localStorage.setItem('tminus_save_v1',JSON.stringify({planetProgress:{0:50,1:60},inventory:{retry:1},funds:456}));
 render(<App/>);
 fireEvent.click(screen.getByLabelText('下一艘火箭'));
 fireEvent.click(screen.getByLabelText('下一艘火箭'));
 expect(save()).toMatchObject({maxRocket:2,rocketId:2,funds:456,inventory:{retry:1}});
 fireEvent.click(screen.getByText(/準備發射/));
 expect(screen.getByText(/護盾 1/)).toBeTruthy();
});
test('repair clears existing damage',()=>{
  enterBay({funds:500,rocketUses:{0:1}});
  fireEvent.click(screen.getByText(/維修火箭/));
  expect(save()).toMatchObject({funds:100,rocketUses:{0:0}});
});
test('inventory preserves other items and stops at capacity',()=>{
  enterBay({funds:6000,inventory:{radar:9}});
  fireEvent.click(screen.getByText("道具欄"));
  expect(document.querySelectorAll('.supplies button')).toHaveLength(6);
  fireEvent.click(screen.getByText(/護盾 ×0/));
  fireEvent.click(screen.getByText(/購買道具/));
  expect(save()).toMatchObject({funds:4500,inventory:{radar:9,shield:1}});
  expect(document.querySelector('.decision button').disabled).toBe(true);
  fireEvent.click(screen.getByText("基地"));
  expect(screen.getByText(/星球探索/)).toBeTruthy();
});
beforeEach(()=>localStorage.clear());

test('launch control and new rocket asset',()=>{
  render(<App/>);
  expect(screen.getByAltText('T-1 曙光').getAttribute('src')).toBe('/assets/ship7-0.webp');
  fireEvent.click(screen.getByText(/星球探索/));
  fireEvent.click(document.querySelector('.go'));
  fireEvent.click(screen.getByText(/點火升空/));
  expect(screen.queryByText(/點火升空/)).toBeNull();
});
test('Mars landing accepts one timing input',()=>{
  localStorage.setItem('tminus_save_v1',JSON.stringify({rocketId:1,maxRocket:1,planetProgress:{0:150}}));
  render(<App/>);
  fireEvent.click(screen.getByText(/星球探索/));
  fireEvent.click(document.querySelector('.go'));
  expect(screen.getByText(/等待降落指令/)).toBeTruthy();
  expect(document.querySelector(".ground").style.animationPlayState).toBe("running");
  fireEvent.click(screen.getByText(/開始降落/));
  fireEvent.click(screen.getByText(/對準綠區/));
  expect(screen.getByText('粗糙著陸')).toBeTruthy();
  expect(screen.queryByText(/對準綠區/)).toBeNull();
});
test.each([[300,/再次挑戰/,945,true,100,'mission'],[0,/返回星圖/,135,false,0,'planets']])('settles score %i only once',(score,label,funds,passed,pct,destination)=>{
 const finish=jest.fn();
 render(<MissionResult planet={{id:1,name:'火星',baseScore:1500}} rocket={{id:1}} stages={[{name:'發射',type:'charge'}]} stageResults={[{score,failed:!passed}]} onFinish={finish}/>);
 fireEvent.click(screen.getByText(label));
 fireEvent.click(screen.getByText(/返回星圖/));
 expect(finish).toHaveBeenCalledTimes(1);
 expect(finish).toHaveBeenCalledWith(funds,passed,pct,destination);
});
test('lunar construction requires a valid drop, then deploys and connects once',()=>{
  jest.useFakeTimers();
  try{
    const finish=jest.fn();
    const {container}=render(<MoonBase Hud={()=>null} onComplete={finish}/>);
    const field=container.firstChild.firstChild.nextSibling;
    field.getBoundingClientRect=()=>({left:10,top:20,width:195,height:350});
    const pointer=(type,x,y)=>fireEvent(field,new MouseEvent(type,{bubbles:true,clientX:10+x/2,clientY:20+y/2}));
    pointer('pointerdown',97,351);
    pointer('pointermove',190,315);
    pointer('pointerup',283,372);
    pointer('pointerdown',195,515);
    pointer('pointerup',30,400);
    expect(screen.queryByLabelText('展開太陽能板')).toBeNull();
    pointer('pointerdown',195,515);
    pointer('pointerup',195,337);
    fireEvent.click(screen.getByLabelText('展開太陽能板'));
    fireEvent.click(screen.getByLabelText('接通能源'));
    expect(finish).not.toHaveBeenCalled();
    act(()=>jest.advanceTimersByTime(2300));
    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith({score:420});
  }finally{jest.useRealTimers()}
});

test('retired ad data stays untouched and existing items and shield still work',()=>{
  localStorage.setItem('tminus_ad','{"count":2}');
  localStorage.setItem('tminus_save_v1',JSON.stringify({rocketId:2,maxRocket:2,inventory:{shield:3}}));
  render(<App/>);
  expect(screen.queryByText(/廣告/)).toBeNull();
  fireEvent.click(screen.getByLabelText('上一艘火箭'));
  fireEvent.click(screen.getByLabelText('下一艘火箭'));
  expect(save().inventory).toEqual({shield:3});
  expect(localStorage.getItem('tminus_ad')).toBe('{"count":2}');
  fireEvent.click(screen.getByText(/準備發射/));
  expect(document.querySelector('.shield-aura')).toBeTruthy();
});

test('fleet previews locked abilities without changing the save or bypassing exploration',()=>{
  render(<App/>);
  fireEvent.click(screen.getByLabelText('選擇火箭'));
  expect(document.querySelectorAll('.fleet-grid button')).toHaveLength(9);
  fireEvent.click(screen.getByLabelText(/T-9 日冕.*通關太陽.*未解鎖/));
  expect(screen.getByText(/每 18 秒清除全場隕石/)).toBeTruthy();
  expect(screen.queryByText(/立即出戰/)).toBeNull();
  expect(save()).toBeNull();
  fireEvent.click(screen.getByText(/前往星球探索/));
  expect(document.querySelector('.go').textContent).toContain('月球');
});
test('launching from the fleet equips the chosen ship and applies its ability immediately',()=>{
  localStorage.setItem('tminus_save_v1',JSON.stringify({maxRocket:2,rocketId:0,funds:328}));
  render(<App/>);
  fireEvent.click(screen.getByLabelText('選擇火箭'));
  fireEvent.click(screen.getByLabelText(/T-3 獵戶.*通關火星.*已解鎖/));
  expect(save().rocketId).toBe(0);
  fireEvent.click(screen.getByText(/立即出戰/));
  expect(save()).toMatchObject({rocketId:2,funds:328});
  expect(screen.getByAltText('T-3 獵戶')).toBeTruthy();
  expect(screen.getByText(/護盾 1\/1/)).toBeTruthy();
});
