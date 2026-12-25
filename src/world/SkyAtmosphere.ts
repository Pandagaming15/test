import * as THREE from 'three';

/**
 * Procedural Tropical Sky Dome with Rayleigh/Mie horizon gradient, glowing sun disc,
 * and smooth animated cumulus clouds tailored to Pagbilao, Quezon daylight atmosphere.
 * Zero external textures (never 404s, never shows a black background).
 */
export class SkyAtmosphere {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;

  constructor(sunDir = new THREE.Vector3(-0.52, 0.64, -0.56).normalize()) {
    const geo = new THREE.SphereGeometry(72000, 32, 20);
    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sunDir.clone() },
        uZenithColor: { value: new THREE.Color(0x236eb8) },
        uHorizonColor: { value: new THREE.Color(0xe6dfd0) },
        uGroundColor: { value: new THREE.Color(0xa6b2a4) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 4; i++) {
            v += amp * noise(p);
            p *= 2.03;
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;

          // Sky gradient (warm humid Quezon horizon -> deep tropical blue zenith)
          vec3 sky = mix(uHorizonColor, uZenithColor, pow(clamp(h, 0.0, 1.0), 0.55));
          if (h < 0.0) {
            sky = mix(uHorizonColor, uGroundColor, clamp(-h * 4.0, 0.0, 1.0));
          }

          // Sun disc & warm golden tropical afternoon haze
          float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
          sky += vec3(1.0, 0.86, 0.62) * pow(sunAmt, 7.0) * 0.28;
          sky += vec3(1.0, 0.96, 0.82) * smoothstep(0.9980, 0.9994, sunAmt) * 1.05;

          // Drifting tropical cumulus clouds projected gently onto upper dome
          if (h > 0.03) {
            vec2 cloudUv = dir.xz / (h + 0.22) * 1.45 + vec2(uTime * 0.008, uTime * 0.003);
            float c = fbm(cloudUv);
            float cMask = smoothstep(0.49, 0.75, c) * smoothstep(0.03, 0.22, h);
            vec3 cloudCol = mix(vec3(0.90, 0.89, 0.86), vec3(1.0, 0.97, 0.90), smoothstep(0.38, 0.78, c) + sunAmt * 0.28);
            sky = mix(sky, cloudCol, cMask * 0.74);
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'tropical_sky_dome';
    this.mesh.renderOrder = -10;
  }

  public update(elapsedSec: number, cameraPos: THREE.Vector3): void {
    this.material.uniforms.uTime.value = elapsedSec;
    this.mesh.position.set(cameraPos.x, 0, cameraPos.z);
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
