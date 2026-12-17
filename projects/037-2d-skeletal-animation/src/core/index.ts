/** Public surface of the animation runtime. */
export { Animator, type AnimationEvent } from "./animator";
export { eventsBetween, sampleClip, type Clip, type ClipEvent } from "./clip";
export { boneOrigin, boneTip, computeSkinMatrices, computeWorld, pickBone, rotationToward } from "./kinematics";
export { Layer, type LayerMode, type LayerOptions, type PlayOptions } from "./layer";
export { clamp, degToRad, lerp, MAT, radToDeg, transformPoint, wrapAngle, type Vec2 } from "./math";
export { buildLimb, skinMesh, type SkinnedMesh } from "./mesh";
export { BlendSpace1D, ClipMotion, type Motion } from "./motion";
export { Channel, POSE_STRIDE, resetDelta, type Pose } from "./pose";
export { getClip, getMask, type Rig, type Shape, type Skin, type Slot } from "./rig";
export { RigError } from "./rigError";
export { loadRig } from "./rigLoader";
export type { BoneTracksSource, ClipSource, RigSource, RotateKey, VectorKey } from "./rigSource";
export { mulberry32, type Rng } from "./rng";
export { Skeleton, type BoneDef } from "./skeleton";
