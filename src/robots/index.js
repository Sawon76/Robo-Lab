import { cartesianConfig } from './cartesianConfig.js';
import { cylindricalConfig } from './cylindricalConfig.js';
import { sphericalConfig } from './sphericalConfig.js';
import { articulatedConfig } from './articulatedConfig.js';
import { scaraConfig } from './scaraConfig.js';

import CartesianModel from './models/CartesianModel.jsx';
import CylindricalModel from './models/CylindricalModel.jsx';
import SphericalModel from './models/SphericalModel.jsx';
import ArticulatedModel from './models/ArticulatedModel.jsx';
import ScaraModel from './models/ScaraModel.jsx';

export const ROBOTS = {
  cartesian: { ...cartesianConfig, Model: CartesianModel },
  cylindrical: { ...cylindricalConfig, Model: CylindricalModel },
  spherical: { ...sphericalConfig, Model: SphericalModel },
  articulated: { ...articulatedConfig, Model: ArticulatedModel },
  scara: { ...scaraConfig, Model: ScaraModel },
};

export const ROBOT_LIST = [
  ROBOTS.cartesian,
  ROBOTS.cylindrical,
  ROBOTS.spherical,
  ROBOTS.articulated,
  ROBOTS.scara,
];

export function getRobotConfig(robotId) {
  return ROBOTS[robotId] || ROBOTS.articulated;
}
