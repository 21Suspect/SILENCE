import * as THREE from 'three';
import { buildHand } from './hand-model';
import { handLibrary, hikerWrist } from './crew-hand';
import { UPPER_ARM } from './crew-arm';
import { wearHikerSkin } from './hiker-skin';
import { throwsShadow } from '../world/body-shadows';

type V = [number, number, number];
type Ring = [height: number, across: number, depth: number, z?: number, x?: number];
const dark = 0x191d1b, canvas = 0x393e34, webbing = 0x292f2a, rubber = 0x202021, tape = 0xc3b89a;
const brass = 0xab8451, fastener = 0x7d8174, leather = 0x503b2e, tread = 0x25231e;
const tau = Math.PI * 2;

// Only the joints need separate draws. Cut the fabric and all trim into the same
// indexed buffer, with folds, seam shading and the crew's colours baked at the vertices.
function pattern() {
  const pos: number[] = [], rgb: number[] = [], index: number[] = [];
  const c = new THREE.Color();
  function point(x: number, y: number, z: number, tone = 1) {
    pos.push(x, y, z); rgb.push(c.r * tone, c.g * tone, c.b * tone);
  }
  function cloth(colour: number, rings: Ring[], count = 12, folds = .022, round = .88) {
    c.setHex(colour);
    const start = pos.length / 3;
    const curve = (x: number) => Math.sign(x) * Math.abs(x) ** round;
    rings.forEach(([y, w, d, z = 0, x = 0], row) => {
      for (let j = 0; j < count; j++) {
        const a = j * tau / count, wrinkle = Math.sin(5 * a + y * 22) + .57 * Math.sin(3 * a - y * 39);
        const size = 1 + folds * wrinkle;
        const seam = row === 0 || row === rings.length - 1 ? .63 : 1;
        point(x + curve(Math.sin(a)) * w * size, y + folds * .18 * Math.sin(2 * a + row), z - curve(Math.cos(a)) * d * size,
          seam * (.94 + 4.8 * folds * wrinkle));
        if (row === 0) continue;
        const i = start + (row - 1) * count, p = i + j, q = i + (j + 1) % count;
        index.push(p, p + count, q, q, p + count, q + count);
      }
    });
    const last = start + (rings.length - 1) * count;
    for (let j = 1; j < count - 1; j++) index.push(start, start + j, start + j + 1, last, last + j + 1, last + j);
  }
  // A ribbon with thickness, also used edge-on for the buckles and shoe laces.
  function strap(colour: number, path: V[], w: number, d = .009, axis: V = [0, 0, 1]) {
    c.setHex(colour);
    const tangent = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
    const ref = new THREE.Vector3(...axis);
    const start = pos.length / 3;
    for (let j = 0; j < path.length; j++) {
      const [x,y,z] = path[j];
      tangent.fromArray(path[Math.min(j + 1, path.length - 1)]).sub(up.fromArray(path[Math.max(j - 1, 0)])).normalize();
      right.crossVectors(tangent, ref).normalize();
      up.crossVectors(right, tangent).normalize();
      for (const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
        point(x + (right.x * a * w + up.x * b * d) / 2, y + (right.y * a * w + up.y * b * d) / 2,
          z + (right.z * a * w + up.z * b * d) / 2, a > 0 ? 1 : .79);
      }
      if (!j) continue;
      for (let k = 0; k < 4; k++) {
        const i = start + (j - 1) * 4, p = i + k, q = i + (k + 1) % 4;
        index.push(p, p + 4, q, q, p + 4, q + 4);
      }
    }
    const last = pos.length / 3 - 4;
    index.push(start, start + 1, start + 2, start, start + 2, start + 3, last, last + 2, last + 1, last, last + 3, last + 2);
  }
  const box = (colour: number, w: number, h: number, d: number, x: number, y: number, z: number) =>
    strap(colour, [[x, y - h / 2, z], [x, y + h / 2, z]], w, d);
  // A rubber eyecup, rolled metal rim and convex lens in the hood's own draw.
  // The lens follows the front of the mask, then curves away at the temple.
  function eyecup(x:number,y:number,w:number,h:number,tilt:number,round:number,rim:number,glass:number){
    const n=20,cos=Math.cos(tilt),sin=Math.sin(tilt);
    const curve=(a:number)=>Math.sign(a)*Math.abs(a)**round;
    const face=(u:number)=>-.197+.05*(Math.abs(u)/.137)**2.5;
    function ring(scale:number,depth:number,colour:number,reflect=false){
      c.setHex(colour);
      const start=pos.length/3;
      for(let j=0;j<n;j++){
        const a=j*tau/n,dx=scale*w*curve(Math.cos(a)),dy=scale*h*curve(Math.sin(a));
        const u=x+dx*cos-dy*sin,v=y+dy*cos+dx*sin;
        const light=reflect?.88+.94*dy/h:.83+.23*Math.sin(a);
        point(u,v,face(u)-depth,light);
        if(scale===1&&depth<0)continue;
        const p=start+j,q=start+(j+1)%n;
        index.push(p-n,p,q-n,q-n,p,q);
      }
    }
    ring(1,-.027,rubber);ring(1.02,.007,0x151918);ring(.96,.016,rim);
    ring(.86,.02,rim);ring(.81,.021,0x151918);ring(.755,.02,glass,true);
    ring(.58,.029,glass,true);ring(.29,.034,0x22302f,true);
    const end=pos.length/3-n;
    for(let i=1;i<n-1;i++)index.push(end,end+i+1,end+i);
    // Two small sky reflections on each pane make the look direction readable.
    const glint=(u:number,v:number):V=>{
      const px=x+u*w,py=y+v*h;
      return [px,py,face(px)-.038+.024*(u*u+v*v)];
    };
    strap(0xc8d7ce,[glint(-.44,.27),glint(-.32,.405),glint(-.16,.455)],.008,.004);
    strap(0x788e89,[glint(.45,-.21),glint(.37,-.34)],.005,.004);
  }
  function finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    g.setIndex(index); g.computeVertexNormals();
    return g;
  }
  return { cloth, strap, box, eyecup, finish, count:()=>index.length };
}

function jacket(coat: number) {
  const { cloth, strap, box, finish, count } = pattern();
  cloth(coat, [
    [-.055,.204,.149],[-.042,.216,.158],[-.018,.214,.15],[.08,.197,.138],
    [.117,.174,.113],[.15,.188,.132],[.22,.171,.12],[.295,.193,.14],
    [.39,.205,.152,-.012],[.483,.219,.146,-.012],[.548,.236,.114],[.594,.186,.087],[.62,.12,.099],
  ], 20, .033);
  cloth(webbing, [[.077,.202,.143],[.09,.203,.145],[.127,.189,.124],[.135,.19,.124]], 18, .008);
  box(dark,.082,.046,.017,0,.104,-.143); box(fastener,.046,.019,.011,0,.104,-.152);
  strap(webbing, [[0,-.042,-.16],[0,.076,-.143],[0,.2,-.132],[0,.39,-.17],[0,.48,-.165],[0,.57,-.109]], .018);
  cloth(webbing, [[.54,.166,.141],[.59,.157,.128],[.63,.143,.128],[.664,.132,.122]], 18);
  for (const s of [-1, 1]) {
    strap(dark, [[s*.076,.147,-.129],[s*.153,.267,-.092]], .018);
    box(brass,.014,.028,.007,s*.149,.256,-.099);
    strap(webbing, [[s*.145,.111,-.088],[s*.163,.26,-.092],[s*.128,.397,-.146],[s*.132,.50,-.136],[s*.14,.567,-.092],[s*.133,.61,-.031],[s*.13,.60,.09]],.055,.022);
    strap(fastener,[[s*.122,.386,-.164],[s*.128,.401,-.164]],.049,.011);
    strap(tape, [[s*.13,.456,-.16],[s*.13,.484,-.155]],.036,.01);
    box(webbing,.05,.031,.019,s*.149,.308,-.134);
    box(dark,.012,.084,.013,s*.153,.272,-.128);
  }
  strap(webbing, [[-.14,.363,-.153],[0,.365,-.176],[.14,.36,-.152]],.024,.012);
  box(dark,.045,.031,.017,.031,.364,-.179);
  box(brass,.038,.011,.008,.031,.364,-.19);
  // Keep the pack at the end of the same index buffer. A carrier can take
  // it off to make room for a hurt friend without an extra draw or material.
  const packStart=count();
  // Canvas roll-top, external stash pocket, lash points and crossed shock cord.
  cloth(canvas, [[.064,.136,.083,.194],[.098,.177,.118,.212],[.27,.166,.118,.218],[.48,.179,.121,.207],
    [.552,.158,.096,.201],[.60,.159,.079,.173],[.654,.138,.059,.172]], 16,.021,.64);
  cloth(webbing, [[.536,.17,.112,.205],[.574,.178,.105,.196],[.609,.167,.09,.19]], 16,.016,.65);
  cloth(webbing, [[.125,.103,.038,.325],[.153,.125,.043,.329],[.299,.133,.046,.325],[.354,.123,.039,.316]], 12,.02,.66);
  for (const s of [-1,1]) {
    strap(dark,[[s*.103,.084,.302],[s*.111,.23,.369],[s*.117,.364,.35],[s*.115,.53,.321],[s*.117,.61,.279]],.024);
    strap(fastener,[[s*.114,.378,.348],[s*.114,.409,.344]],.034,.015);
    strap(brass,[[s*.104,.163,.377],[-s*.106,.30,.383]],.006,.005);
    strap(tape,[[s*.108,.432,.337],[s*.108,.493,.33]],.019);
    cloth(webbing,[[.128,.036,.049,.216,s*.181],[.162,.045,.058,.217,s*.18],[.302,.041,.051,.217,s*.181]],10,.014);
  }
  box(tape,.147,.024,.014,0,.308,.368);
  box(leather,.073,.053,.024,0,.481,.336);
  cloth(fastener,[[.29,.032,.032,.218,.181],[.352,.031,.031,.218,.181],[.36,.018,.018,.218,.181]],8,0);
  cloth(dark,[[.359,.022,.022,.218,.181],[.38,.022,.022,.218,.181]],8,0);
  return {geometry:finish(),packStart};
}

function hood(coat: number,index:number) {
  const { cloth, strap, box, eyecup, finish } = pattern();
  cloth(coat, [[-.153,.111,.094,.015],[-.125,.161,.143,.032],[-.085,.146,.16,.026],[.007,.143,.163,.008],
    [.069,.14,.164],[.126,.115,.132],[.156,.084,.085],[.169,.049,.06],[.173,.024,.036]], 20, .026);
  // A dark face opening under the hood, wool neck gaiter and a banded lamp.
  cloth(dark,[[-.128,.079,.052,-.066],[-.093,.111,.064,-.096],[-.02,.124,.056,-.114],
    [.052,.11,.056,-.108],[.09,.075,.045,-.104]],16,.01);
  cloth(0x413b30,[[-.133,.118,.086,-.073],[-.104,.126,.091,-.084],[-.061,.12,.078,-.109],
    [-.043,.121,.078,-.107],[-.026,.117,.072,-.113],[-.012,.094,.068,-.11]],16,.034);
  for(const s of [-1,1]) {
    // The four hikers recognise one another even in silhouette or poor light.
    switch(index%4){
      case 0:eyecup(s*.066,.002+s*.002,.061,.055+s*.003,.05,1,0xc0a066,0x415558);break;
      case 1:eyecup(s*.067,.002-s*.005,.061,.046,.09,.55,0xa0b2a1,0x364e58);break;
      case 2:eyecup(s*.065,.001,.061,.042+s*.002,s*.23,.69,0xb27b51,0x414f56);break;
      default:eyecup(s*.066,.002+s*.006,.06+s*.003,.048+s*.011,-.14,.91,0xaea275,0x374b48);
    }
    strap(0x272923,[[s*.107,.055,-.154],[s*.124,-.037,-.12],[s*.116,-.097,-.119],[s*.087,-.137,-.094]],.013);
    strap(webbing,[[s*.018,-.036,-.193],[s*.08,-.059,-.174],[s*.12,-.076,-.136]],.009,.008);
  }
  box(rubber,.032,.023,.022,0,.008,-.199);
  cloth(0x424337,[[.052,.147,.17],[.089,.147,.174]],20,.006);
  box(rubber,.104,.053,.033,0,.072,-.179);
  box(fastener,.06,.044,.014,0,.073,-.2);
  box(0x383530,.046,.036,.011,0,.073,-.211);
  box(brass,.014,.018,.012,.039,.071,-.201);
  return finish();
}

function sleeve(coat: number, s: number) {
  const { cloth, box, finish } = pattern();
  cloth(coat,[[-.372,.057,.061],[-.321,.077,.075],[-.27,.073,.072],[-.251,.065,.082],
    [-.19,.084,.083],[-.135,.077,.083],[-.066,.084,.094],[.009,.086,.091],[.054,.067,.067],[.071,.034,.039]], 12,.033);
  cloth(tape,[[-.179,.083,.086],[-.152,.082,.09]],12,.008);
  cloth(webbing,[[-.201,.085,.087],[-.189,.085,.083]],12,.003);
  box(webbing,.015,.068,.054,s*.08,-.075,0);
  box(tape,.014,.036,.036,s*.088,-.075,0);
  return finish();
}

function forearm(coat:number, s:number) {
  const {cloth,box,finish}=pattern();
  cloth(coat,[[-.24,.043,.041],[-.222,.056,.054],[-.209,.067,.062],[-.169,.07,.061],[-.14,.06,.056],[-.123,.067,.069],
    [-.065,.077,.07],[.011,.067,.068],[.053,.048,.045]],12,.03);
  cloth(webbing,[[-.26,.033,.042],[-.248,.055,.054],[-.233,.061,.06],[-.218,.064,.061]],12,.005);
  box(rubber,.012,.022,.04,s*.057,-.236,0);
  return finish();
}

function thigh(s:number) {
  const {cloth,box,finish}=pattern();
  cloth(canvas,[[-.463,.056,.069],[-.421,.078,.084],[-.38,.079,.086],[-.312,.081,.088],[-.274,.079,.084],
    [-.246,.087,.096],[-.146,.089,.104],[-.056,.095,.102],[.012,.084,.093],[.05,.061,.084]],12,.028);
  cloth(webbing,[[-.447,.066,.018,-.067],[-.403,.077,.026,-.074],[-.355,.068,.022,-.076]],10,.018);
  box(0x414838,.035,.141,.129,s*.097,-.221,-.006);
  box(webbing,.047,.039,.135,s*.101,-.162,-.008);
  box(fastener,.01,.013,.012,s*.128,-.164,-.004);
  return finish();
}

function lowerLeg() {
  const {cloth,finish}=pattern();
  cloth(canvas,[[-.36,.055,.064],[-.302,.066,.064],[-.251,.065,.076,.008],[-.23,.073,.069,.002],[-.16,.077,.082,.011],
    [-.102,.079,.088,.012],[-.042,.073,.078],[.018,.073,.076],[.043,.061,.062]],12,.035);
  cloth(webbing,[[-.357,.066,.074],[-.323,.067,.074],[-.303,.068,.076]],12,.016);
  return finish();
}

function boot() {
  const {cloth,strap,finish}=pattern();
  cloth(tread,[[-.105,.056,.132,-.047],[-.096,.067,.149,-.054],[-.068,.068,.148,-.055]],14,0,.66);
  cloth(leather,[[-.069,.068,.147,-.053],[-.033,.069,.131,-.046],[.013,.064,.095,-.016],[.067,.063,.068],[.086,.053,.057]],14,.012,.72);
  cloth(rubber,[[-.064,.064,.049,-.152],[-.037,.066,.049,-.142],[-.024,.049,.021,-.138]],10,.008);
  cloth(dark,[[.05,.069,.071],[.072,.066,.072],[.083,.062,.068]]);
  for(let i=0;i<4;i++)strap(0x95836b,[[-.039,-.012+i*.017,-.119+i*.014],[.039,-.007+i*.017,-.116+i*.014]],.006,.006);
  return finish();
}

const coats = [0xb87836,0x45736f,0x99533e,0x858053];
export const jacketColor = (index:number) => coats[Math.max(0,index)%coats.length];

// A roll wrapped in the owner's jacket colour, strapped to the handlebars
// above the lamp. Counting the reflective bands works in poor light.
export function bikeTape(index:number) {
  const {cloth,strap,box,finish}=pattern();
  cloth(jacketColor(index),[[-.168,.034,.034],[-.158,.048,.045],[-.112,.045,.045],[-.093,.042,.041],
    [0,.048,.05],[.093,.043,.041],[.115,.046,.048],[.157,.048,.047],[.168,.034,.034]],14,.025,.78);
  for(let n=0;n<=index;n++){
    const y=(n-index*.5)*.032;
    cloth(tape,[[y-.006,.049,.051],[y+.006,.049,.051]],14,0,.78);
  }
  for(const s of [-1,1]){
    const y=s*.098;
    cloth(webbing,[[y-.011,.046,.046],[y+.011,.046,.046]],14,0,.78);
    strap(leather,[[-.041,y,.014],[-.054,y,-.066],[-.025,y,-.082],[.015,y,-.038]],.007,.019,[0,1,0]);
    box(fastener,.024,.027,.009,-.008,y,.046);
  }
  const mesh = new THREE.Mesh(finish(),new THREE.MeshStandardMaterial({roughness:.83,vertexColors:true}));
  mesh.name='Hiker tape';
  mesh.position.set(0,.238,.029);mesh.rotation.z=-Math.PI/2;mesh.receiveShadow=true;
  return mesh;
}

// Wrap the two rack stays, the three handles and the raised cap of jerrycan.glb.
function rackStraps(){
  const {strap,box,finish}=pattern();
  for(const s of [-1,1]){
    const x=s*.059,top=s>0?.517:.526;
    strap(0x5c4d2e,[[x,-.018,-.064],[x,.015,-.09],[x,.433,-.092],[x,top-.009,-.045],
      [x,top,0],[x,top-.009,.045],[x,.435,.092],[x,.22,.094],[x,.016,.09],[x,-.018,.067],
      [x,-.018,-.064]],.008,.026,[1,0,0]);
    box(fastener,.038,.049,.015,x,.215,.099);
    box(webbing,.023,.024,.016,x,.214,.102);
  }
  return finish();
}

export function hikerModel(index:number,hands?:ReturnType<typeof handLibrary>) {
  const library=hands??handLibrary(buildHand);
  const coat = jacketColor(index);
  const root = new THREE.Group(), fabric = new THREE.MeshStandardMaterial({roughness:.79,vertexColors:true,alphaHash:true});
  const lamp = new THREE.MeshBasicMaterial({color:0xffe6af,alphaHash:true});
  root.name = 'Hiker ' + (index+1); root.rotation.order='YXZ';
  const geometry: THREE.BufferGeometry[] = [];
  function piece(parent:THREE.Object3D, name:string, g:THREE.BufferGeometry,x=0,y=0,z=0,mat:THREE.Material=fabric) {
    geometry.push(g);
    const m=new THREE.Mesh(g,mat);m.name=name;m.position.set(x,y,z);m.receiveShadow=true;parent.add(m);
    return m;
  }
  const coatMesh=jacket(coat);
  const torso=piece(root,'Field jacket',coatMesh.geometry);
  const head=piece(torso,'Hood',hood(coat,index),0,.722,-.018);
  const light=piece(head,'Headlamp',new THREE.CylinderGeometry(.017,.017,.009,14).rotateX(Math.PI/2),0,.073,-.219,lamp);
  const sides=[-1,1].map(s=>{
    const leg=piece(root,'Thigh',thigh(s),s*.1); leg.rotation.order='ZXY';
    const calf=piece(leg,'Gaiter',lowerLeg(),0,-.412);
    const foot=piece(calf,'Boot',boot(),0,-.411);
    const arm=piece(torso,'Shoulder',sleeve(coat,s),s*.219,.52);
    const elbow=piece(arm,'Forearm',forearm(coat,s),0,-UPPER_ARM);
    const hold=hikerWrist(torso,{s,arm,elbow},library);
    return {s,leg,calf,foot,arm,elbow,wrist:hold.pivot,glove:hold.glove,hold};
  });
  // The clothes proper go over these pieces as soon as they have loaded; `dressed` tells whoever patches materials (body-cam.ts).
  let dressed: ((material:THREE.MeshStandardMaterial)=>void)|undefined, clothes:THREE.MeshStandardMaterial|undefined;
  const skin=wearHikerSkin({root,torso,head,sides},coat,index,material=>{clothes=material;dressed?.(material);});
  let packed=true;const noShadow=throwsShadow({root,torso,head,sides,packed:()=>packed});
  return { root, torso, head, light, sides, onDressed(use:(material:THREE.MeshStandardMaterial)=>void){dressed=use;if(clothes)use(clothes);},
    attachStraps:()=>piece(root,'Rack straps',rackStraps()),
    pack(worn:boolean){packed=worn;torso.geometry.setDrawRange(0,worn?Infinity:coatMesh.packStart);skin.pack(worn);},
    opacity(value:number){ fabric.opacity=value;lamp.opacity=value;skin.opacity(value);root.visible=value>0; },
    dispose(){noShadow();skin.dispose();root.removeFromParent();for(const g of geometry)g.dispose();if(!hands)library.dispose();fabric.dispose();lamp.dispose();} };
}
