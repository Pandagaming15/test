import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import type { GeoCoordinateSystem } from './GeoCoordinateSystem';
import type { TerrainSystem } from './TerrainSystem';
import type { BarangayFeature, CameraMode } from '../types/geo';

const EYE_HEIGHT_METERS = 1.75; // Real human eye height above terrain surface

const _v3 = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * Reusable Exploration & Camera Controller.
 * Supports:
 *  - Orbit Inspection (`OrbitControls`)
 *  - Free-Fly Exploration (WASD + Space up + Q/E down + Shift boost + drag/mouse look)
 *  - First-Person Exploration (`PointerLockControls` with drag-to-look fallback + Raycaster terrain collision)
 *
 * Notice: Space moves upward ONLY in free-fly mode.
 */
export class ExplorationController {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly orbit: OrbitControls;
  public readonly pointerLock: PointerLockControls;

  private readonly domElement: HTMLCanvasElement;
  private readonly coords: GeoCoordinateSystem;
  private readonly terrain: TerrainSystem;
  private readonly keys = new Set<string>();

  private mode: CameraMode = 'orbit';
  private isDraggingLook = false;
  private lastPointer = { x: 0, y: 0 };
  private yaw = 0;
  private pitch = -0.45;
  private pointerLocked = false;

  private readonly transition = {
    active: false,
    targetPos: new THREE.Vector3(),
    targetLook: new THREE.Vector3(),
  };

  private onPointerLockChange?: (locked: boolean) => void;

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLCanvasElement,
    coords: GeoCoordinateSystem,
    terrain: TerrainSystem,
    isSoftwareGl: boolean,
    onPointerLockChange?: (locked: boolean) => void,
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.coords = coords;
    this.terrain = terrain;
    this.onPointerLockChange = onPointerLockChange;

    // 1. OrbitControls for whole-municipality inspection
    this.orbit = new OrbitControls(camera, domElement);
    this.orbit.enableDamping = !isSoftwareGl;
    this.orbit.dampingFactor = 0.07;
    this.orbit.screenSpacePanning = false;
    this.orbit.minDistance = 120;
    this.orbit.maxDistance = 54000;
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.03;
    this.orbit.target.set(0, 80, 0);
    this.orbit.addEventListener('start', () => {
      this.transition.active = false;
    });

    // 2. PointerLockControls for authentic First-Person exploration
    this.pointerLock = new PointerLockControls(camera, domElement);
    this.pointerLock.addEventListener('lock', () => {
      this.pointerLocked = true;
      this.onPointerLockChange?.(true);
    });
    this.pointerLock.addEventListener('unlock', () => {
      this.pointerLocked = false;
      // Sync yaw/pitch from camera so drag-to-look resumes seamlessly
      _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.yaw = _euler.y;
      this.pitch = _euler.x;
      this.onPointerLockChange?.(false);
    });

    this.resetCamera();
    this.bindEvents();
  }

  public getMode(): CameraMode {
    return this.mode;
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public requestPointerLock(): void {
    if (this.mode !== 'orbit' && !this.pointerLocked) {
      try {
        this.pointerLock.lock();
      } catch {
        // Fallback drag-to-look remains active if iframe blocks pointer lock
      }
    }
  }

  public setMode(next: CameraMode): void {
    if (this.mode === next) return;
    if (this.pointerLocked && next === 'orbit') {
      try {
        this.pointerLock.unlock();
      } catch {
        // ignore
      }
    }
    this.mode = next;
    this.transition.active = false;

    if (next === 'firstperson') {
      const tx = this.orbit.target.x;
      const tz = this.orbit.target.z;
      const clamped = this.coords.clampToWorldXZ(tx, tz, 100);
      const groundY = this.terrain.raycastGroundY(clamped.x, clamped.z);
      this.camera.position.set(clamped.x, groundY + EYE_HEIGHT_METERS, clamped.z);
      this.pitch = -0.04;
      this.yaw = 0;
      this.camera.quaternion.setFromEuler(_euler.set(this.pitch, this.yaw, 0, 'YXZ'));
      this.orbit.enabled = false;
    } else if (next === 'freefly') {
      this.camera.getWorldDirection(_fwd);
      this.yaw = Math.atan2(-_fwd.x, -_fwd.z);
      this.pitch = Math.asin(THREE.MathUtils.clamp(_fwd.y, -0.98, 0.98));
      this.orbit.enabled = false;
    } else {
      // Returning to Orbit mode: point orbit target ahead along camera gaze
      this.camera.getWorldDirection(_fwd);
      const lookDist = Math.max(1200, Math.min(18000, this.camera.position.y * 1.6));
      const tx = this.camera.position.x + _fwd.x * lookDist;
      const tz = this.camera.position.z + _fwd.z * lookDist;
      const clamped = this.coords.clampToWorldXZ(tx, tz, 50);
      const gy = this.terrain.getSurfaceY(clamped.x, clamped.z);
      this.orbit.target.set(clamped.x, gy, clamped.z);
      this.orbit.enabled = true;
      this.orbit.update();
    }
  }

  public resetCamera(): void {
    const exag = this.terrain.getVerticalExaggeration();
    if (this.mode === 'orbit') {
      this.transition.targetLook.set(0, 80 * exag, 0);
      this.transition.targetPos.set(0, 17500, 19500);
      this.transition.active = true;
      // Snap immediately only during constructor call (when orbit not yet updated)
      if (this.camera.position.lengthSq() < 1) {
        this.camera.position.copy(this.transition.targetPos);
        this.orbit.target.copy(this.transition.targetLook);
        this.orbit.update();
        this.transition.active = false;
      }
    } else {
      this.setMode('orbit');
      this.transition.targetLook.set(0, 80 * exag, 0);
      this.transition.targetPos.set(0, 17500, 19500);
      this.transition.active = true;
    }
  }

  public resetNorth(): void {
    if (this.mode === 'orbit') {
      const target = this.orbit.target.clone();
      const offset = this.camera.position.clone().sub(target);
      const horiz = Math.hypot(offset.x, offset.z);
      this.transition.targetLook.copy(target);
      this.transition.targetPos.set(target.x, this.camera.position.y, target.z + horiz);
      this.transition.active = true;
    } else {
      this.yaw = 0;
      this.camera.quaternion.setFromEuler(_euler.set(this.pitch, this.yaw, 0, 'YXZ'));
    }
  }

  public zoomStep(factor: number): void {
    if (this.mode === 'orbit') {
      const offset = this.camera.position.clone().sub(this.orbit.target);
      const newLen = THREE.MathUtils.clamp(offset.length() * factor, 180, 52000);
      offset.setLength(newLen);
      this.transition.targetLook.copy(this.orbit.target);
      this.transition.targetPos.copy(this.orbit.target).add(offset);
      this.transition.active = true;
    } else {
      this.camera.getWorldDirection(_fwd);
      const step = factor < 1 ? 800 : -800;
      this.camera.position.addScaledVector(_fwd, step);
    }
  }

  public zoomToBarangay(brgy: BarangayFeature): void {
    const exag = this.terrain.getVerticalExaggeration();
    const [cx, cz] = brgy.centroidXZ;
    const span = Math.max(850, brgy.boundsXZ.maxX - brgy.boundsXZ.minX, brgy.boundsXZ.maxZ - brgy.boundsXZ.minZ);
    const cy = Math.max(0, brgy.elevation.mean) * exag;

    if (this.mode === 'firstperson') {
      const gy = this.terrain.raycastGroundY(cx, cz);
      this.camera.position.set(cx, gy + EYE_HEIGHT_METERS, cz);
      this.yaw = 0;
      this.pitch = -0.06;
      this.camera.quaternion.setFromEuler(_euler.set(this.pitch, this.yaw, 0, 'YXZ'));
      this.transition.active = false;
    } else {
      const dist = Math.max(1400, Math.min(18000, span * 1.45));
      this.transition.targetLook.set(cx, cy, cz);
      this.transition.targetPos.set(cx + dist * 0.25, cy + dist * 0.72, cz + dist * 0.78);
      this.transition.active = true;
    }
  }

  public update(dt: number): void {
    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 3.2 : 1.0;

    if (this.mode === 'orbit') {
      this.orbit.enabled = true;
      if (this.transition.active) {
        const k = 6.5;
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.transition.targetPos.x, k, dt);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.transition.targetPos.y, k, dt);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.transition.targetPos.z, k, dt);
        this.orbit.target.x = THREE.MathUtils.damp(this.orbit.target.x, this.transition.targetLook.x, k, dt);
        this.orbit.target.y = THREE.MathUtils.damp(this.orbit.target.y, this.transition.targetLook.y, k, dt);
        this.orbit.target.z = THREE.MathUtils.damp(this.orbit.target.z, this.transition.targetLook.z, k, dt);
        if (
          this.camera.position.distanceTo(this.transition.targetPos) < 12 &&
          this.orbit.target.distanceTo(this.transition.targetLook) < 12
        ) {
          this.transition.active = false;
        }
      }

      if (this.keys.has('KeyW') || this.keys.has('KeyS') || this.keys.has('KeyA') || this.keys.has('KeyD')) {
        this.transition.active = false;
        const dist = this.camera.position.distanceTo(this.orbit.target);
        const panSpeed = Math.max(400, dist * 0.65) * boost * dt;
        this.camera.getWorldDirection(_fwd);
        _fwd.y = 0;
        if (_fwd.lengthSq() > 1e-6) _fwd.normalize();
        _right.crossVectors(_fwd, _up).normalize();
        _v3.set(0, 0, 0);
        if (this.keys.has('KeyW')) _v3.addScaledVector(_fwd, panSpeed);
        if (this.keys.has('KeyS')) _v3.addScaledVector(_fwd, -panSpeed);
        if (this.keys.has('KeyD')) _v3.addScaledVector(_right, panSpeed);
        if (this.keys.has('KeyA')) _v3.addScaledVector(_right, -panSpeed);
        this.camera.position.add(_v3);
        this.orbit.target.add(_v3);
      }

      const ct = this.coords.clampToWorldXZ(this.orbit.target.x, this.orbit.target.z, 0);
      this.orbit.target.x = ct.x;
      this.orbit.target.z = ct.z;
      this.orbit.update();

      const camGround = this.terrain.getSurfaceY(this.camera.position.x, this.camera.position.z);
      if (this.camera.position.y < camGround + 12) {
        this.camera.position.y = camGround + 12;
      }
      return;
    }

    // Apply orientation when not controlled by active PointerLock
    if (!this.pointerLocked) {
      this.camera.quaternion.setFromEuler(_euler.set(this.pitch, this.yaw, 0, 'YXZ'));
    }

    if (this.mode === 'freefly') {
      const speed = 1100 * boost * dt;
      this.camera.getWorldDirection(_fwd);
      _right.crossVectors(_fwd, _up).normalize();
      _v3.set(0, 0, 0);
      if (this.keys.has('KeyW')) _v3.addScaledVector(_fwd, speed);
      if (this.keys.has('KeyS')) _v3.addScaledVector(_fwd, -speed);
      if (this.keys.has('KeyD')) _v3.addScaledVector(_right, speed);
      if (this.keys.has('KeyA')) _v3.addScaledVector(_right, -speed);
      // Space moves upward ONLY in free-fly mode
      if (this.keys.has('Space')) _v3.y += speed * 0.85;
      if (this.keys.has('KeyQ') || this.keys.has('KeyE') || this.keys.has('KeyC')) _v3.y -= speed * 0.85;
      this.camera.position.add(_v3);

      const clamped = this.coords.clampToWorldXZ(this.camera.position.x, this.camera.position.z, 10);
      this.camera.position.x = clamped.x;
      this.camera.position.z = clamped.z;

      const groundY = this.terrain.raycastGroundY(clamped.x, clamped.z);
      this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, groundY + 3.0, 42000);
      return;
    }

    // FIRST-PERSON GROUND EXPLORATION (strictly follows actual 3D terrain mesh via Raycaster!)
    // Notice: Space does NOT fly upward here.
    const walkSpeed = 65 * boost * dt; // Survey walk (208 m/s sprint across the 20 km municipality)
    this.camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() > 1e-6) _fwd.normalize();
    _right.crossVectors(_fwd, _up).normalize();
    _v3.set(0, 0, 0);
    if (this.keys.has('KeyW')) _v3.addScaledVector(_fwd, walkSpeed);
    if (this.keys.has('KeyS')) _v3.addScaledVector(_fwd, -walkSpeed);
    if (this.keys.has('KeyD')) _v3.addScaledVector(_right, walkSpeed);
    if (this.keys.has('KeyA')) _v3.addScaledVector(_right, -walkSpeed);
    this.camera.position.add(_v3);

    const clamped = this.coords.clampToWorldXZ(this.camera.position.x, this.camera.position.z, 50);
    this.camera.position.x = clamped.x;
    this.camera.position.z = clamped.z;

    // Ground collision via Three.js Raycaster against real terrain geometry
    const groundY = this.terrain.raycastGroundY(clamped.x, clamped.z);
    this.camera.position.y = groundY + EYE_HEIGHT_METERS;
  }

  public getHeadingDeg(): number {
    this.camera.getWorldDirection(_fwd);
    let deg = (Math.atan2(_fwd.x, -_fwd.z) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    return deg;
  }

  public dispose(): void {
    this.unbindEvents();
    this.pointerLock.dispose();
    this.orbit.dispose();
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    this.keys.add(e.code);
    if (e.code === 'Space' && this.mode === 'freefly') {
      e.preventDefault();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly onPointerDown = (e: PointerEvent) => {
    this.lastPointer = { x: e.clientX, y: e.clientY };
    if (this.mode !== 'orbit' && !this.pointerLocked) {
      this.isDraggingLook = true;
      this.transition.active = false;
      this.domElement.style.cursor = 'grabbing';
    }
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.isDraggingLook && this.mode !== 'orbit' && !this.pointerLocked) {
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      const sens = 0.0042;
      this.yaw -= dx * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -Math.PI / 2 + 0.08, Math.PI / 2 - 0.08);
    }
  };

  private readonly onPointerUp = () => {
    this.isDraggingLook = false;
    if (this.mode !== 'orbit' && !this.pointerLocked) {
      this.domElement.style.cursor = 'grab';
    }
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (this.mode === 'freefly') {
      e.preventDefault();
      this.camera.getWorldDirection(_fwd);
      this.camera.position.addScaledVector(_fwd, -Math.sign(e.deltaY) * 450);
    }
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.domElement.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private unbindEvents(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.domElement.removeEventListener('wheel', this.onWheel);
  }
}
