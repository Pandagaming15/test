import * as THREE from 'three';
import type { GeoCoordinateSystem } from '../world/GeoCoordinateSystem';
import type { TerrainSystem } from '../world/TerrainSystem';
import type { CollisionSystem } from '../game/CollisionSystem';
import type { PlayerCharacter } from './PlayerCharacter';
import type { PlayerAnimState } from '../types/game';

const GRAVITY = 19.6; // Crisp game-feel gravity (m/s^2)
const JUMP_SPEED = 7.4; // Plausible ~1.4m jump apex
const WALK_SPEED = 4.6; // Jogging base speed so traversing real Pagbilao streets feels snappy
const SPRINT_SPEED = 9.8; // Fast sprint across long avenues
const MOTO_CRUISE_SPEED = 26.0; // ~94 km/h fast open-world motorcycle cruising speed
const MOTO_BOOST_SPEED = 42.0; // ~151 km/h high-speed highway boost
const PLAYER_RADIUS = 0.42; // Realistic shoulder width radius (meters)
const MOTO_RADIUS = 0.56;
const CAMERA_PIVOT_HEIGHT = 1.48; // Shoulder/upper-chest follow pivot (meters)

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Controllable Third-Person Player Physics, Rideable Motorcycle & Camera Controller.
 * Uses continuous bilinear DEM + clamped road-deck height so walking and riding
 * stay planted smoothly on roads with zero floating or LOD snapping.
 */
export class PlayerController {
  public readonly position = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();
  public readonly character: PlayerCharacter;

  public yaw = 0; // Character facing yaw (radians, 0 = facing North -Z)
  public camYaw = 0; // Orbit camera horizontal angle
  public camPitch = 0.28; // Orbit camera vertical angle (radians above horizontal)
  public camDistance = 7.2; // Adjustable follow distance (3.5 m - 28 m)
  public grounded = true;
  public collidingBuilding = false;
  public animState: PlayerAnimState = 'idle';
  public ridingMotorcycle = false;
  public currentSteer = 0;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly domElement: HTMLCanvasElement;
  private readonly coords: GeoCoordinateSystem;
  private readonly terrain: TerrainSystem;
  private readonly collision: CollisionSystem;
  private readonly getGroundY: (x: number, z: number) => number;
  private readonly keys = new Set<string>();

  private active = true;
  private isDraggingCam = false;
  private hasLastPointer = false;
  private lastPointer = { x: 0, y: 0 };
  private pointerOnCanvas = false;
  private edgeTurnDir = 0; // -1..+1 continuous turn when cursor reaches screen edge (unlocked fallback)
  private pointerLocked = false;
  private landTimer = 0;
  private prevTurnRate = 0;

  constructor(
    character: PlayerCharacter,
    camera: THREE.PerspectiveCamera,
    domElement: HTMLCanvasElement,
    coords: GeoCoordinateSystem,
    terrain: TerrainSystem,
    collision: CollisionSystem,
    spawnXZ: [number, number],
    groundHeightFn?: (x: number, z: number) => number,
  ) {
    this.character = character;
    this.camera = camera;
    this.domElement = domElement;
    this.coords = coords;
    this.terrain = terrain;
    this.collision = collision;
    this.getGroundY = groundHeightFn ?? ((x, z) => this.terrain.getSurfaceY(x, z));

    this.teleportTo(spawnXZ[0], spawnXZ[1]);
    this.bindEvents();
  }

  public setActive(active: boolean): void {
    this.active = active;
    this.hasLastPointer = false;
    this.pointerOnCanvas = false;
    this.edgeTurnDir = 0;
    if (!active) {
      this.keys.clear();
      this.isDraggingCam = false;
      if (document.pointerLockElement === this.domElement) {
        document.exitPointerLock?.();
      }
    }
  }

  public toggleMotorcycle(forceState?: boolean): boolean {
    this.ridingMotorcycle = forceState !== undefined ? forceState : !this.ridingMotorcycle;
    this.grounded = true;
    this.velocity.y = 0;
    this.position.y = this.getGroundY(this.position.x, this.position.z);
    return this.ridingMotorcycle;
  }

  public teleportTo(worldX: number, worldZ: number): void {
    const clamped = this.coords.clampToWorldXZ(worldX, worldZ, 80);
    const estY = this.getGroundY(clamped.x, clamped.z);
    const safe = this.collision.resolveCircle(clamped.x, clamped.z, estY, PLAYER_RADIUS + 0.35);
    const groundY = this.getGroundY(safe.x, safe.z);
    this.position.set(safe.x, groundY, safe.z);
    this.velocity.set(0, 0, 0);
    this.grounded = true;
    this.character.root.position.copy(this.position);
    this.snapCamera();
  }

  public snapCamera(): void {
    _pivot.set(this.position.x, this.position.y + CAMERA_PIVOT_HEIGHT, this.position.z);
    const cx = _pivot.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDistance;
    const cy = _pivot.y + Math.sin(this.camPitch) * this.camDistance;
    const cz = _pivot.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDistance;
    this.camera.position.set(cx, Math.max(this.terrain.getSurfaceY(cx, cz) + 0.8, cy), cz);
    this.camera.lookAt(_pivot);
  }

  public requestPointerLock(): void {
    try {
      this.domElement.requestPointerLock?.();
    } catch {
      // Safe fallback to mouse drag if iframe blocks pointer lock
    }
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public getHeadingDeg(): number {
    let deg = (-this.camYaw * 180) / Math.PI;
    deg = ((deg % 360) + 360) % 360;
    return deg;
  }

  public update(dt: number): void {
    if (!this.active) return;

    // 0. Continuous edge-turn fallback when unlocked cursor reaches left/right screen edge
    if (!this.pointerLocked && this.pointerOnCanvas && Math.abs(this.edgeTurnDir) > 0.01) {
      this.camYaw -= this.edgeTurnDir * 2.1 * dt;
    }

    // 1. Camera-relative horizontal desired input
    let inFwd = 0;
    let inRight = 0;
    if (this.keys.has('KeyW')) inFwd += 1;
    if (this.keys.has('KeyS')) inFwd -= 1;
    if (this.keys.has('KeyD')) inRight += 1;
    if (this.keys.has('KeyA')) inRight -= 1;

    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const maxSpeed = this.ridingMotorcycle
      ? sprinting ? MOTO_BOOST_SPEED : MOTO_CRUISE_SPEED
      : sprinting ? SPRINT_SPEED : WALK_SPEED;
    const targetSpeed = inFwd !== 0 || inRight !== 0 ? maxSpeed : 0;

    _fwd.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    _right.crossVectors(_fwd, _up).normalize();
    _move.set(0, 0, 0).addScaledVector(_fwd, inFwd).addScaledVector(_right, inRight);
    if (_move.lengthSq() > 1e-6) _move.normalize();

    const targetVx = _move.x * targetSpeed;
    const targetVz = _move.z * targetSpeed;
    const accel = this.ridingMotorcycle
      ? (targetSpeed > 0 ? 8.5 : 9.5)
      : this.grounded
      ? (targetSpeed > 0 ? 12.0 : 10.0)
      : 3.2;

    this.velocity.x = THREE.MathUtils.damp(this.velocity.x, targetVx, accel, dt);
    this.velocity.z = THREE.MathUtils.damp(this.velocity.z, targetVz, accel, dt);

    // 2. Smooth rotation & steering lean
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed > 0.25) {
      const targetYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.prevTurnRate = diff;
      this.currentSteer = THREE.MathUtils.clamp(diff * 1.8, -1, 1);
      this.yaw += diff * Math.min(1, dt * (this.ridingMotorcycle ? 8.5 : 11.0));
    } else {
      this.prevTurnRate = THREE.MathUtils.damp(this.prevTurnRate, 0, 10, dt);
      this.currentSteer = THREE.MathUtils.damp(this.currentSteer, 0, 10, dt);
    }

    // 3. Apply horizontal displacement + world bounds + solid building/tree/pole collision
    const rad = this.ridingMotorcycle ? MOTO_RADIUS : PLAYER_RADIUS;
    let nextX = this.position.x + this.velocity.x * dt;
    let nextZ = this.position.z + this.velocity.z * dt;
    const clamped = this.coords.clampToWorldXZ(nextX, nextZ, 40);
    nextX = clamped.x;
    nextZ = clamped.z;

    const col = this.collision.resolveCircle(nextX, nextZ, this.position.y, rad);
    this.collidingBuilding = col.collided;
    this.position.x = col.x;
    this.position.z = col.z;

    // 4. Stable continuous road + terrain grounding (eliminates mid-air floating & jitter!)
    if (!this.ridingMotorcycle && this.grounded && this.keys.has('Space')) {
      this.velocity.y = JUMP_SPEED;
      this.grounded = false;
    }

    const groundY = Math.max(0.05, this.getGroundY(this.position.x, this.position.z));

    if (this.ridingMotorcycle) {
      // Motorcycle wheels stay planted seamlessly on the road/terrain surface
      this.position.y = THREE.MathUtils.damp(this.position.y, groundY, 24, dt);
      this.velocity.y = 0;
      this.grounded = true;
    } else if (this.grounded) {
      // Smoothly hug small road lips & hills without randomly going airborne
      const dy = groundY - this.position.y;
      if (dy < -0.95) {
        // Real drop-off edge
        this.grounded = false;
      } else {
        this.position.y = THREE.MathUtils.damp(this.position.y, groundY, 26, dt);
        this.velocity.y = 0;
      }
    } else {
      this.velocity.y -= GRAVITY * dt;
      this.position.y += this.velocity.y * dt;
      if (this.position.y <= groundY) {
        if (this.velocity.y < -3.0) this.landTimer = 0.18;
        this.position.y = groundY;
        this.velocity.y = 0;
        this.grounded = true;
      }
    }

    // 5. Update character mesh transform & procedural animation state
    this.character.root.position.set(
      this.position.x,
      this.ridingMotorcycle ? this.position.y + 0.14 : this.position.y,
      this.position.z,
    );
    this.character.root.rotation.y = this.yaw;

    if (this.landTimer > 0) this.landTimer = Math.max(0, this.landTimer - dt);
    if (this.ridingMotorcycle) {
      this.animState = 'idle';
    } else if (!this.grounded) {
      this.animState = this.velocity.y > 0.4 ? 'jump' : 'fall';
    } else if (this.landTimer > 0 && horizSpeed < 1.2) {
      this.animState = 'land';
    } else if (horizSpeed < 0.25) {
      this.animState = 'idle';
    } else if (sprinting && horizSpeed > 6.5) {
      this.animState = 'sprint';
    } else if (horizSpeed > 3.2) {
      this.animState = 'run';
    } else {
      this.animState = 'walk';
    }
    this.character.updateAnimation(dt, this.animState, this.ridingMotorcycle ? 0 : horizSpeed, this.prevTurnRate);

    // 6. Smooth Third-Person Camera with Building & Terrain Anti-Clipping
    const dist = this.ridingMotorcycle ? Math.max(this.camDistance, 7.6) : this.camDistance;
    _pivot.set(
      this.position.x,
      this.position.y + (this.ridingMotorcycle ? 1.65 : CAMERA_PIVOT_HEIGHT),
      this.position.z,
    );
    const desX = _pivot.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist;
    const desY = _pivot.y + Math.sin(this.camPitch) * dist;
    const desZ = _pivot.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist;

    const safeT = this.collision.clampCameraRay(_pivot.x, _pivot.y, _pivot.z, desX, desY, desZ);
    _camDesired.set(
      _pivot.x + (desX - _pivot.x) * safeT,
      _pivot.y + (desY - _pivot.y) * safeT,
      _pivot.z + (desZ - _pivot.z) * safeT,
    );

    const camGround = this.terrain.getSurfaceY(_camDesired.x, _camDesired.z);
    if (_camDesired.y < camGround + 0.65) {
      _camDesired.y = camGround + 0.65;
    }

    const kCam = this.ridingMotorcycle ? 18.0 : 14.0;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, kCam, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, kCam, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, kCam, dt);
    this.camera.lookAt(_pivot);
  }

  public dispose(): void {
    this.unbindEvents();
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (!this.active) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    this.keys.add(e.code);
    if (e.code === 'Space') e.preventDefault();
  };

  private readonly onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code);

  private readonly onPointerDown = (e: PointerEvent) => {
    if (!this.active || this.pointerLocked) return;
    this.isDraggingCam = true;
    this.hasLastPointer = true;
    this.lastPointer = { x: e.clientX, y: e.clientY };
    this.domElement.style.cursor = 'grabbing';
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (!this.active) return;
    if (this.pointerLocked) {
      const sens = 0.0028;
      this.camYaw -= e.movementX * sens;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + e.movementY * sens, -0.22, 1.18);
      return;
    }

    // Only follow mouse when hovering over the 3D canvas or actively dragging (avoids spinning over UI panels)
    if (!this.isDraggingCam && e.target !== this.domElement) {
      this.hasLastPointer = false;
      this.pointerOnCanvas = false;
      this.edgeTurnDir = 0;
      return;
    }
    this.pointerOnCanvas = true;

    // Compute smooth edge-turn zone (outer 14% left/right edges) so camera keeps rotating past screen edge
    const rect = this.domElement.getBoundingClientRect();
    const nx = rect.width > 1 ? (e.clientX - rect.left) / rect.width : 0.5;
    const edgeBand = 0.14;
    if (nx < edgeBand) {
      this.edgeTurnDir = -Math.min(1, (edgeBand - nx) / edgeBand);
    } else if (nx > 1 - edgeBand) {
      this.edgeTurnDir = Math.min(1, (nx - (1 - edgeBand)) / edgeBand);
    } else {
      this.edgeTurnDir = 0;
    }

    if (!this.hasLastPointer) {
      this.hasLastPointer = true;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      return;
    }

    const dx = e.clientX - this.lastPointer.x;
    const dy = e.clientY - this.lastPointer.y;
    this.lastPointer = { x: e.clientX, y: e.clientY };

    // Clamp sudden large spikes (e.g. tab switch or window re-entry)
    if (Math.abs(dx) > 160 || Math.abs(dy) > 160) return;

    const sens = this.isDraggingCam ? 0.0052 : 0.0042;
    this.camYaw -= dx * sens;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens, -0.22, 1.18);
  };

  private readonly onPointerLeave = () => {
    this.hasLastPointer = false;
    this.pointerOnCanvas = false;
    this.edgeTurnDir = 0;
  };

  private readonly onPointerUp = () => {
    this.isDraggingCam = false;
    if (this.active && !this.pointerLocked) this.domElement.style.cursor = 'default';
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (!this.active) return;
    e.preventDefault();
    this.camDistance = THREE.MathUtils.clamp(this.camDistance + Math.sign(e.deltaY) * 1.15, 3.2, 32.0);
  };

  private readonly onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.domElement;
    this.hasLastPointer = false;
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.domElement.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.domElement.addEventListener('wheel', this.onWheel, { passive: false });
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  private unbindEvents(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.domElement.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.domElement.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }
}
