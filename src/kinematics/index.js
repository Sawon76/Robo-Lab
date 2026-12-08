import * as cartesian from './cartesian.js';
import * as cylindrical from './cylindrical.js';
import * as spherical from './spherical.js';
import * as articulated from './articulated.js';
import * as scara from './scara.js';

/**
 * Central kinematics registry.
 * Adding a new robot only requires adding its kinematics module, config, and 3D model.
 */
export const KINEMATICS_MAP = {
  cartesian,
  cylindrical,
  spherical,
  articulated,
  scara,
};

export const ROBOT_IDS = ['cartesian', 'cylindrical', 'spherical', 'articulated', 'scara'];

export function getKinematics(robotId) {
  const mod = KINEMATICS_MAP[robotId];
  if (!mod) {
    throw new Error(`Unknown robot configuration: "${robotId}"`);
  }
  return mod;
}

export { cartesian, cylindrical, spherical, articulated, scara };
