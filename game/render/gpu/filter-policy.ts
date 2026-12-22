import * as THREE from 'three';

/**
 * How much anisotropic filtering each texture gets. It is paid on every read: with everything at the 16x of the setting it took 1.4 of
 * the 6.3 ms of the opaque pass (3440 x 1440, RTX 5070 Ti, forest at noon). What it buys depends on what the texture is for:
 * - cards (leaves, needles, grass) face the camera: 2x;
 * - the colour of solid things, ground and road and bark seen edge-on: up to 8x. Past that the ground of this game is a pixel's
 *   breadth of a scan 14 m away, and stills at 8x and 16x could not be told apart;
 * - normals, roughness, height and occlusion: 4x. They only shade the colour, and blur unseen where it is still sharp.
 */
export const isCard = (material: THREE.Material) => material.alphaTest > 0 || material.alphaToCoverage || material.transparent;
export function filterFor(texture: THREE.Texture, card: boolean, most: number) {
  return Math.min(most, card ? 2 : texture.colorSpace === THREE.SRGBColorSpace ? 8 : 4);
}

/** Sets it on a texture that is on the GPU already, without uploading it again (three.js only knows how to do both). */
export function setAnisotropy(renderer: THREE.WebGLRenderer, texture: THREE.Texture, anisotropy: number) {
  texture.anisotropy = anisotropy;
  const gl = renderer.getContext() as WebGL2RenderingContext, handle = (renderer.properties.get(texture) as { __webglTexture?: WebGLTexture }).__webglTexture;
  const filter = renderer.extensions.get('EXT_texture_filter_anisotropic') as { TEXTURE_MAX_ANISOTROPY_EXT: number } | null;
  if (!handle || !filter || gl.isContextLost()) return;
  const layered = texture as unknown as { isDataArrayTexture?: boolean; isCompressedArrayTexture?: boolean; isData3DTexture?: boolean };
  const target = layered.isDataArrayTexture || layered.isCompressedArrayTexture ? gl.TEXTURE_2D_ARRAY : layered.isData3DTexture ? gl.TEXTURE_3D : gl.TEXTURE_2D;
  renderer.state.bindTexture(target, handle);
  gl.texParameterf(target, filter.TEXTURE_MAX_ANISOTROPY_EXT, anisotropy);
  renderer.state.unbindTexture();
}
