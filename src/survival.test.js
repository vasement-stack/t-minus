import {absorb,collectEnergy,abilities,fleetLevel,pilot,pulse,recordRun,upgrades} from './survival';

test('first passes unlock all ships in order and preserve legacy research',()=>{
  const progress={};
  expect(fleetLevel(progress,4)).toBe(4);
  expect(fleetLevel({1:90})).toBe(0);
  for(let id=0;id<8;id++){
    progress[id]=id?60:50;
    expect(fleetLevel(progress)).toBe(id+1);
    expect(abilities[id+1]).toBeTruthy();
  }
});
test('a new run resets turn speed, shields, magnet and clone',()=>{
  expect(pilot(1).turn).toBeGreaterThan(pilot(0).turn);
  expect(pilot(3).range).toBeGreaterThan(0);
  for(const id of [2,6]){
    const p=pilot(id);
    expect(absorb(p,0)).toBe(true);
    expect(absorb(p,0)).toBe(false);
    expect(absorb(pilot(id),0)).toBe(true);
  }
});
test('pulses preserve energy, respect cooldowns and only freeze nearby rocks',()=>{
  let near={x:120,y:100,vx:0},far={x:300,y:500},orb={x:100,y:80,energy:true};
  let rocks=[near,far,orb];
  pulse(pilot(4),rocks,100,100,11);
  expect(near.vx).toBe(0);
  pulse(pilot(4),rocks,100,100,12);
  expect(near.vx).toBeGreaterThan(0);
  pulse(pilot(7),rocks,100,100,10);
  expect(near.frozen).toBe(12);
  expect(far.frozen).toBeUndefined();
  expect(pulse(pilot(8),rocks,100,100,18)).toEqual([orb]);
});
test('energy cannot stockpile while shielded or during the ten-second cooldown',()=>{
  const p=pilot(2);
  for(let i=0;i<100;i++)expect(collectEnergy(p,2)).toBe(false);
  expect(absorb(p,3)).toBe(true);
  for(let t=3;t<13;t++)expect(collectEnergy(p,t)).toBe(false);
  expect(absorb(p,12)).toBe(false);
  expect(p.energy).toBe(0);
  for(let i=0;i<3;i++)collectEnergy(p,13);
  expect(p.shield).toBe(1);
  expect(p.energy).toBe(0);
});
test('shield is unavailable at capacity, on cooldown or immediately after a shield pick',()=>{
  const rand=jest.spyOn(Math,'random').mockReturnValue(0);
  try{
    const p=pilot(0);
    Object.assign(p,{slow:.4,range:150,turn:.5});
    const shield=t=>upgrades(p,t).find(o=>o[0]==='能量護盾');
    shield(30)[3]();
    expect(shield(90)).toBeUndefined();
    expect(absorb(p,34)).toBe(true);
    expect(shield(60)).toBeUndefined();
    expect(shield(90)).toBeTruthy();
    const q=pilot(2);
    absorb(q,25);
    expect(shieldFor(q,30)).toBe(false);
    function shieldFor(state,t){return upgrades(state,t).some(o=>o[0]==='能量護盾')}
    expect(new Set(upgrades(p,60).map(o=>o[0])).size).toBe(3);
  }finally{rand.mockRestore()}
});
test('even maximum energy pickups cannot absorb back-to-back hits indefinitely',()=>{
  for(let id=0;id<9;id++){
    const p=pilot(id);
    const hits=[1,2,3].map(t=>{
      for(let n=0;n<30;n++)collectEnergy(p,t);
      return absorb(p,t);
    });
    expect(hits).toEqual([true,id===6,false]);
  }
});
test('daily bonus once per date, personal best never decreases',()=>{
  const first=recordRun({},75,'day1');
  expect(first.reward).toBe(525);
  const second=recordRun(first.stats,60,'day1');
  expect(second.reward).toBe(180);
  expect(second.stats).toMatchObject({runs:2,best:75});
  expect(recordRun(second.stats,60,'day2').reward).toBe(480);
});
test('late-wave alternatives are temporary and never restore a clone or a shield',()=>{
  const p=pilot(6);
  absorb(p,11);
  Object.assign(p,{slow:.4,range:150,turn:.5,lastShieldWave:9});
  const orb={energy:true},rocks={current:[orb,{energy:false}]};
  for(const option of upgrades(p,300))option[3](rocks);
  expect(rocks.current).toEqual([orb]);
  expect(p).toMatchObject({shield:0,clone:false,agileUntil:312,thinUntil:310});
});
