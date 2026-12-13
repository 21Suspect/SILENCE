import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

const { gearFallback } = await import('../../../game/render/props/gear-fallback.ts');
const { CARRY } = await import('../../../game/render/props/hand-pose.ts');
const { handSpill, patchHandSpill } = await import('../../../game/render/props/hand-spill.ts');
const { patchInterior } = await import('../../../game/render/props/prop-materials.ts');

test('each fallback uses one draw, rests on its base and reaches its measured grip', () => {
  for (const kind of ['fuse','jerry','backpack','bulbs','cable']) {
    const mesh = gearFallback(kind);
    assert.ok(mesh.isMesh && mesh.geometry.index && !mesh.geometry.groups.length && !Array.isArray(mesh.material));
    assert.equal(mesh.children.length,0);
    const bounds = new THREE.Box3().setFromObject(mesh);
    assert.ok(Math.abs(bounds.min.y)<.001,kind);
    if (kind!=='backpack') {
      const anchor = CARRY[kind].anchor;
      assert.ok(bounds.containsPoint(anchor),kind);
      // The centre of a flat carton edge is far from its corner vertices.
      // Measure against the actual faces, as we do for the gloved fingers.
      const p = mesh.geometry.attributes.position, index = mesh.geometry.index.array;
      const t = new THREE.Triangle(), v = new THREE.Vector3();
      let nearest = Infinity;
      for(let i=0;i<index.length;i+=3) {
        t.a.fromBufferAttribute(p,index[i]);t.b.fromBufferAttribute(p,index[i+1]);t.c.fromBufferAttribute(p,index[i+2]);
        nearest=Math.min(nearest,t.closestPointToPoint(anchor,v).distanceTo(anchor));
      }
      assert.ok(nearest<.034,kind);
    }
    mesh.geometry.dispose(); mesh.material.dispose();
  }
});

test('near-field bounce preserves the hardware shader, room lighting and the draw list', () => {
  const scene = new THREE.Scene(), mesh = gearFallback('jerry'), copy = mesh.clone();
  const material = mesh.material;
  scene.add(mesh,copy);
  const draws = () => {
    const calls = [];
    scene.traverseVisible(o=>{
      if(o.isLight)assert.fail('an extra light affects the world');
      if(o.isMesh)calls.push([o.geometry.uuid,o.material.uuid,o.geometry.groups.length]);
    });
    return calls;
  };
  const initial = draws();
  patchInterior(material);
  patchHandSpill(scene,material);
  patchHandSpill(scene,copy.material);
  const shader = {...THREE.ShaderLib.standard, uniforms:{}};
  material.onBeforeCompile(shader,{});
  assert.equal(shader.uniforms.uHandSpill,handSpill(scene));
  assert.equal((shader.fragmentShader.match(/float handReach=/g)??[]).length,1);
  assert.match(shader.fragmentShader,/vCoat/);
  assert.match(shader.fragmentShader,/uRoomOwn/);
  assert.deepEqual(draws(),initial);
  handSpill(scene).value=1;
  assert.equal(shader.uniforms.uHandSpill.value,1);
  assert.deepEqual(draws(),initial);
  mesh.geometry.dispose(); material.dispose();
});
