import {act,render,fireEvent,screen} from '@testing-library/react';
import App from './App';
jest.mock('./firebase',()=>({getMissionLeaderboard:async()=>[]}));
jest.mock('./audio',()=>({SFX:new Proxy({},{get:()=>()=>{}}),Music:new Proxy({},{get:()=>()=>{}}),initAudio:()=>{}}));
HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>({addColorStop(){}})});
test('launch, locked planet, leaderboard and return',async()=>{
 render(<App/>);
 const click=t=>fireEvent.click(screen.getByText(t));
 click(/準備發射/);
 expect(document.querySelector('.go').disabled).toBe(false);
 expect(document.querySelector('.go').textContent).toContain('月球');
 click('火星');
 expect(document.querySelector('.go').disabled).toBe(true);
 click('月球');
 click(/‹ 基地/);
 click(/準備發射/);
 await act(async()=>{click('排行');});
 expect(document.body.textContent).toContain('月球');
});
test('mission',()=>{
 render(<App/>);
 fireEvent.click(screen.getByText(/準備發射/));
 fireEvent.click(document.querySelector('.go'));
 expect(document.body.textContent).toContain('火箭升空');
});

const save=()=>JSON.parse(localStorage.getItem('tminus_save_v1'));
function enterBay(state){
  localStorage.setItem('tminus_save_v1',JSON.stringify(state));
  render(<App/>);
  fireEvent.click(screen.getByText("研發中心"));
}
test('research unlocks next rocket and persists funds',()=>{
  enterBay({funds:550});
  fireEvent.click(screen.getByText(/研發火箭/));
  expect(save()).toMatchObject({funds:0,maxRocket:1,rocketId:1});
  fireEvent.click(screen.getByLabelText('下一型'));
  expect(document.querySelector('.decision button').disabled).toBe(true);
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
  expect(screen.getByText(/準備發射/)).toBeTruthy();
});
beforeEach(()=>localStorage.clear());
