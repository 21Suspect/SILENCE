import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {quickMove,createInventory}=await import('../../game/ui/inventory.ts');
const {ITEM_NAME,ITEM_ICON}=await import('../../game/render/props/objectives-runtime.ts');

test('each visible pickup has an actual image including both lighting supplies',()=>{
  for(const kind of Object.keys(ITEM_NAME)){
    const bytes=readFileSync(new URL('../../public'+ITEM_ICON[kind],import.meta.url));
    assert.ok(bytes.length>1000);
    if(ITEM_ICON[kind].endsWith('webp'))assert.equal(bytes.subarray(8,12).toString(),'WEBP');
    else assert.equal(bytes.subarray(1,4).toString(),'PNG');
  }
});
test('a short click uses the first free pocket or switches with the left hand',()=>{
  const v={hasPack:true,hand:{kind:'wheel'},slots:[{kind:'cord'},null,null]};
  assert.equal(quickMove(v,'hand'),1);
  assert.equal(quickMove(v,0),'hand');
  assert.equal(quickMove(v,1),undefined);
  assert.equal(quickMove({...v,slots:[{kind:'belt'}]},'hand'),undefined);
  assert.equal(quickMove({...v,hasPack:false},'hand'),undefined);
  assert.equal(quickMove({...v,hand:{kind:'jerry'}},0),undefined);
  assert.equal(quickMove({...v,hand:{kind:'jerry'}},'hand'),undefined);
});

test('pocket pebbles update independently of pack slots, even before finding the backpack',t=>{
  const elements=[];
  const make=()=>{
    const el={textContent:'',dataset:{},classList:{add(){},toggle(){}},setAttribute(){},addEventListener(){},removeEventListener(){},
      append(){},appendChild(){},replaceChildren(){},remove(){}};
    elements.push(el);
    return el;
  };
  const doc=globalThis.document, win=globalThis.window;
  t.after(()=>{
    if(doc)globalThis.document=doc;else delete globalThis.document;
    if(win)globalThis.window=win;else delete globalThis.window;
  });
  globalThis.document={head:make(),createElement:make};
  globalThis.window=make();
  let count=0,hasPack=false;
  const inv=createInventory(make(),{read:()=>({hasPack,hand:null,slots:Array(12).fill(null)}),pebbles:()=>count,kits:()=>2,torch:()=>true});
  inv.show();
  const text=()=>elements.map(e=>e.textContent).join(' ');
  assert.match(text(),/Pebbles · 0\/3/);
  assert.match(text(),/Carrying/);
  count=3;inv.refresh();
  assert.match(text(),/Pebbles · 3\/3/);
  hasPack=true;count=2;inv.refresh();
  assert.match(text(),/Pebbles · 2\/3/);
  assert.match(text(),/Pack  ·  0 \/ 12/);
  assert.match(text(),/Crew kits · 2/);
  assert.match(text(),/Right hand · Torch/);
  inv.dispose();
});
