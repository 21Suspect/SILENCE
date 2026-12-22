/**
 * How a tree of the layout stands, shared by everything that places one (the streamed forest, the distant forest and the
 * ground's seats): plain maths, so the far forest's worker may import it.
 */
export type Posed = { yaw: number; lean?: number };
/**
 * The tree's turn (rotation about +y). Every model leans toward its own +x, so a tree with a `lean` is turned until that
 * points along the lean, a direction given as the layout gives directions (x = sin, z = cos, as a log's `yaw`); others keep
 * their own yaw. Under rotation.y = t a model's +x points to (cos t, -sin t), hence the quarter turn.
 */
export const treeYaw = (tree: Posed) => tree.lean === undefined ? tree.yaw : tree.lean - Math.PI / 2;
