import { create } from 'zustand';
import { getKinematics, ROBOT_IDS } from '../kinematics/index.js';

const STORAGE_KEY = 'robolab_progress_v1';

function loadSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function buildDefaultJoints() {
  const defaults = {};
  for (const id of ROBOT_IDS) {
    const { KINEMATICS_META } = getKinematics(id);
    defaults[id] = KINEMATICS_META.joints.map((j) => j.home);
  }
  return defaults;
}

export const useAppStore = create((set) => ({
  activeRobotId: 'articulated',
  jointsByRobot: buildDefaultJoints(),
  progress: loadSavedState(),

  setActiveRobot: (robotId) => set({ activeRobotId: robotId }),

  setJointValue: (robotId, jointIndex, value) =>
    set((state) => {
      const current = state.jointsByRobot[robotId] || [];
      const next = [...current];
      next[jointIndex] = value;
      return {
        jointsByRobot: {
          ...state.jointsByRobot,
          [robotId]: next,
        },
      };
    }),

  setAllJoints: (robotId, values) =>
    set((state) => ({
      jointsByRobot: {
        ...state.jointsByRobot,
        [robotId]: [...values],
      },
    })),

  resetRobotHome: (robotId) =>
    set((state) => {
      const { KINEMATICS_META } = getKinematics(robotId);
      return {
        jointsByRobot: {
          ...state.jointsByRobot,
          [robotId]: KINEMATICS_META.joints.map((j) => j.home),
        },
      };
    }),
}));
