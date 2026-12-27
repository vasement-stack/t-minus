import {absorb,abilities,fleetLevel,pilot,pulse,recordRun,upgrades} from './survival';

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
    expect(absorb(p)).toBe(true);
    expect(absorb(p)).toBe(false);
    expect(absorb(pilot(id))).toBe(true);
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
test('each draw presents three different upgrades after capped upgrades',()=>{
  const p=pilot(0);
  Object.assign(p,{slow:.4,range:150,turn:.5});
  const options=upgrades(p);
  expect(new Set(options.map(o=>o[0])).size).toBe(3);
  options.find(o=>o[0]==='能量護盾')[3]();
  options.find(o=>o[0]==='能量護盾')[3]();
  expect(p.shield).toBe(2);
});
test('daily bonus once per date, personal best never decreases',()=>{
  const first=recordRun({},75,'day1');
  expect(first.reward).toBe(525);
  const second=recordRun(first.stats,60,'day1');
  expect(second.reward).toBe(180);
  expect(second.stats).toMatchObject({runs:2,best:75});
  expect(recordRun(second.stats,60,'day2').reward).toBe(480);
});
