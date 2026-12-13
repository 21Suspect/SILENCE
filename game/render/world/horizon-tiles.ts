import * as THREE from 'three';

/** Share the full mesh's vertex buffers and exact seam normals. Each patch has a small index
 * buffer and its own frustum bound. Keep the original geometry for the island shadow pass. */
export function horizonTiles(source: THREE.BufferGeometry, segments: number, across: number) {
  if (!source.index || segments % across) throw new Error('Expected an indexed regular grid');
  const indices = source.index.array, positions = source.getAttribute('position');
  const span = segments / across, tiles: THREE.BufferGeometry[] = [];
  const point = new THREE.Vector3();
  for (let row = 0; row < segments; row += span) for (let col = 0; col < segments; col += span) {
    const tile = new THREE.BufferGeometry(), ids = new Uint32Array(6 * span * span);
    const box = new THREE.Box3();
    for (const [name, attribute] of Object.entries(source.attributes)) tile.setAttribute(name, attribute);
    for (let j = 0; j < span; j++) {
      const first = 6 * ((row + j) * segments + col);
      ids.set(indices.subarray(first, first + span * 6), j * span * 6);
    }
    for (let z = row; z <= row + span; z++) for (let x = col; x <= col + span; x++) {
      point.fromBufferAttribute(positions, z * (segments + 1) + x); box.expandByPoint(point);
    }
    tile.setIndex(new THREE.BufferAttribute(ids, 1));
    tile.boundingBox = box; tile.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    tiles.push(tile);
  }
  return tiles;
}
