import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

globalThis.location={search:'?seed=7741'};
const { seaCoordinate,dryWaterCell }=await import('../../../game/render/world/water-cells.ts');
const { coastDistance,lakeOutline,LAKE_CENTER,LAKE_RADII }=await import('../../../game/sim/world/coastal-geography.ts');

test('discarded sea cells stay inland of every estuary and coastal margin',()=>{
  let rejected=0,nearest=Infinity;
  assert.equal(Math.fround(seaCoordinate(0)),-16000);
  assert.equal(Math.fround(seaCoordinate(1)),16000);
  for(let i=0;i<80;i++)for(let j=0;j<100;j++){
    const x0=seaCoordinate(i/80),z0=seaCoordinate(j/100),x1=seaCoordinate((i+1)/80),z1=seaCoordinate((j+1)/100);
    if(!dryWaterCell(true,x0,z0,x1,z1))continue;
    rejected++;
    for(let s=0;s<=6;s++)for(let t=0;t<=6;t++)nearest=Math.min(nearest,coastDistance(x0+(x1-x0)*s/6,z0+(z1-z0)*t/6));
  }
  assert.ok(rejected>500,`${rejected} inland cells`);
  assert.ok(nearest>12,`sea extends to within ${nearest} m`);
});

test('trimmed lake cells leave every mouth, side channel and shore overlap intact',()=>{
  const x=i=>LAKE_CENTER.x+(i/26-1)*LAKE_RADII.x*1.4;
  const z=j=>LAKE_CENTER.z+(j/36-1)*LAKE_RADII.z*1.4;
  let rejected=0,nearest=Infinity;
  for(let i=0;i<52;i++)for(let j=0;j<72;j++){
    if(!dryWaterCell(false,x(i),z(j),x(i+1),z(j+1)))continue;
    rejected++;
    for(let s=0;s<=4;s++)for(let t=0;t<=4;t++)nearest=Math.min(nearest,lakeOutline(x(i+s/4),z(j+t/4)));
  }
  assert.ok(rejected>500,`${rejected} dry lake cells`);
  assert.ok(nearest>4,`lake extends to within ${nearest} m`);
});
