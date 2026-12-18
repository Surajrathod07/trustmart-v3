import type { PufPoseDefinition, PufPoseId } from '../../types/index.ts';

export const PUF_ALGORITHM_VERSION = 'TRUSTMART-CV-ORB-LBP-v3';
export const PUF_TEMPLATE_VERSION = 'v1.0';
export const REQUIRED_POSES_COUNT = 5;
export const SAMPLES_PER_POSE = 2;
export const REQUIRED_ENROLLMENT_IMAGES = REQUIRED_POSES_COUNT * SAMPLES_PER_POSE; // 10 images
export const CHALLENGE_POSES_COUNT = 3;

export const PUF_POSE_DEFINITIONS: PufPoseDefinition[] = [
  {
    poseId: 'POSE_A_NORMAL',
    label: 'Pose A — Straight-On (0° Normal)',
    shortLabel: '0° Normal',
    targetPitch: 0,
    targetYaw: 0,
    guidanceText: 'Hold the camera parallel directly above the optical seal at 0° tilt.',
  },
  {
    poseId: 'POSE_B_LEFT_30',
    label: 'Pose B — Tilted Left (-30° Yaw)',
    shortLabel: '-30° Left',
    targetPitch: 0,
    targetYaw: -30,
    guidanceText: 'Tilt the seal or angle your camera ~30° to the left while keeping it centered.',
  },
  {
    poseId: 'POSE_C_RIGHT_30',
    label: 'Pose C — Tilted Right (+30° Yaw)',
    shortLabel: '+30° Right',
    targetPitch: 0,
    targetYaw: 30,
    guidanceText: 'Tilt the seal or angle your camera ~30° to the right while keeping it centered.',
  },
  {
    poseId: 'POSE_D_FWD_30',
    label: 'Pose D — Tilted Forward (+30° Pitch)',
    shortLabel: '+30° Forward',
    targetPitch: 30,
    targetYaw: 0,
    guidanceText: 'Tilt the top edge of the camera forward ~30° to capture forward-scatter sheen.',
  },
  {
    poseId: 'POSE_E_BACK_30',
    label: 'Pose E — Tilted Backward (-30° Pitch)',
    shortLabel: '-30° Back',
    targetPitch: -30,
    targetYaw: 0,
    guidanceText: 'Tilt the camera backward ~30° to capture reverse specular micro-texture.',
  },
];

export const PUF_POSE_MAP: Record<PufPoseId, PufPoseDefinition> = {
  POSE_A_NORMAL: PUF_POSE_DEFINITIONS[0],
  POSE_B_LEFT_30: PUF_POSE_DEFINITIONS[1],
  POSE_C_RIGHT_30: PUF_POSE_DEFINITIONS[2],
  POSE_D_FWD_30: PUF_POSE_DEFINITIONS[3],
  POSE_E_BACK_30: PUF_POSE_DEFINITIONS[4],
};

export const DEFAULT_PUF_CALIBRATION = {
  calibrationName: 'Default Prototype Calibration',
  weightGeometric: 40,
  weightTexture: 25,
  weightStructural: 20,
  weightReflectance: 15,
  passThreshold: 680,
  inconclusiveThreshold: 520,
  minSharpnessScore: 60,
  maxGlareRatio: 18,
};
