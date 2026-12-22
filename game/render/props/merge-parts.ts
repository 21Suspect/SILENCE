import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MERGE_PARTS, mergedLibraryMaterial, partKey } from './prop-materials';

/**
 * A loaded model's sibling meshes whose library materials differ only in numbers become one mesh and one draw for each scanned
 * texture set (prop-materials.ts partKey), with each vertex carrying which material's numbers it takes. The triangles and the maps
 * are the same, so nothing looks different; its mesh levels (pois.ts) merge the same way. Meshes anything looks up by name (glass,
 * the lit windows) stay their own.
 */
export function mergeParts<L extends { geometries: THREE.BufferGeometry[] }>(root: THREE.Object3D, meshes: readonly THREE.Mesh[], levels: readonly L[]) {
  const groups = new Map<string, number[]>();
  meshes.forEach((mesh, i) => {
    const g = mesh.geometry;
    if (!mesh.parent || Array.isArray(mesh.material) || mesh.children.length || !g.index || g.groups.length > 1 || Object.keys(g.morphAttributes).length || /glass/i.test(mesh.name)) return;
    const material = partKey(mesh.material);
    if (material === undefined) return;
    mesh.updateMatrix();
    const key = [mesh.parent.uuid, mesh.matrix.elements.join(), mesh.castShadow, mesh.receiveShadow, mesh.renderOrder, Object.keys(g.attributes).sort().join(), material].join('|');
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(i);
  });
  const levelOf = new Map<THREE.Mesh, THREE.BufferGeometry[]>(meshes.map((mesh, i) => [mesh, levels.map(l => l.geometries[i])]));
  for (const all of groups.values()) for (let from = 0; from < all.length; from += MERGE_PARTS) {
    const members = all.slice(from, from + MERGE_PARTS);
    if (members.length < 2) continue;
    const sources = members.map((i, part) => {
      const source = meshes[i].geometry, g = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(source.attributes)) g.setAttribute(name, attribute);
      g.setAttribute('propPart', new THREE.BufferAttribute(new Float32Array(source.getAttribute('position').count).fill(part), 1));
      g.setIndex(source.index);
      return g;
    });
    const geometry = mergeGeometries(sources);
    if (!geometry) continue;
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    geometry.name = `${meshes[members[0]].geometry.name} (merged)`;
    // Each level: the members' level indices one after another, over the merged vertices.
    const merged = levels.map((_, level) => {
      let base = 0, length = 0;
      const lists = members.map(i => levelOf.get(meshes[i])![level].index!);
      const index = new Uint32Array(lists.reduce((n, list) => n + list.count, 0));
      members.forEach((i, k) => {
        const list = lists[k];
        for (let at = 0; at < list.count; at++) index[length++] = list.getX(at) + base;
        base += meshes[i].geometry.getAttribute('position').count;
      });
      const g = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(geometry.attributes)) g.setAttribute(name, attribute);
      g.setIndex(new THREE.BufferAttribute(index, 1));
      g.boundingBox = geometry.boundingBox; g.boundingSphere = geometry.boundingSphere;
      g.name = levelOf.get(meshes[members[0]])![level].name;
      return g;
    });
    const first = meshes[members[0]], parent = first.parent!;
    const mesh = new THREE.Mesh(geometry, mergedLibraryMaterial(members.map(i => meshes[i].material as THREE.MeshStandardMaterial)));
    mesh.name = first.name;
    mesh.position.copy(first.position); mesh.quaternion.copy(first.quaternion); mesh.scale.copy(first.scale);
    mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow; mesh.renderOrder = first.renderOrder;
    // In the first one's place, so copies of the model keep one order of meshes (pois.ts chooseLevels).
    const at = parent.children.indexOf(first);
    for (const i of members) meshes[i].removeFromParent();
    parent.add(mesh);
    parent.children.splice(parent.children.indexOf(mesh), 1);
    parent.children.splice(at, 0, mesh);
    levelOf.set(mesh, merged);
  }
  root.updateMatrixWorld(true);
  const order: THREE.Mesh[] = [];
  root.traverse(o => { if (o instanceof THREE.Mesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) order.push(o); });
  return { meshes: order, levels: levels.map((l, level) => ({ ...l, geometries: order.map(mesh => levelOf.get(mesh)![level]) })) };
}
