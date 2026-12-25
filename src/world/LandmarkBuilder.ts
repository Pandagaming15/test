import * as THREE from 'three';
import type { LandmarkRecord } from '../types/game';
import type { TerrainSystem } from '../world/TerrainSystem';

export function landmarkCategoryColor(category: string): number {
  switch (category) {
    case 'government':
      return 0xd99b43;
    case 'church':
      return 0xd9735f;
    case 'school':
      return 0x5ca677;
    case 'plaza':
    case 'tourism':
      return 0x7eb8a8;
    case 'market':
    case 'transit':
      return 0xd4a957;
    case 'bridge':
    case 'coastal':
      return 0x59add6;
    case 'health':
      return 0xd96666;
    default:
      return 0xb8c4cf;
  }
}

/**
 * Builds crisp, restrained architectural ground markers for verified Pagbilao landmarks
 * so the player can locate and inspect real sites without cluttering the skyline.
 */
export function buildLandmarkMarker(
  lm: LandmarkRecord,
  terrain: TerrainSystem,
): THREE.Group {
  const g = new THREE.Group();
  const [x, z] = lm.worldXZ;
  const groundY = terrain.getSurfaceY(x, z);
  const color = landmarkCategoryColor(lm.category);

  // Subtle ground ring directly on terrain
  const ringGeo = new THREE.RingGeometry(2.6, 3.2, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.25;
  g.add(ring);

  // Slim vertical marker pin
  const stemGeo = new THREE.CylinderGeometry(0.14, 0.14, 18, 6);
  const stemMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.55,
  });
  const stem = new THREE.Mesh(stemGeo, stemMat);
  stem.position.y = 9;
  g.add(stem);

  // Diamond beacon top
  const gemGeo = new THREE.OctahedronGeometry(1.15, 0);
  const gemMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.35,
    roughness: 0.25,
    metalness: 0.5,
  });
  const gem = new THREE.Mesh(gemGeo, gemMat);
  gem.position.y = 19.2;
  gem.name = 'beacon_gem';
  g.add(gem);

  g.position.set(x, groundY, z);
  g.userData = { landmarkId: lm.id, landmark: lm };
  return g;
}
