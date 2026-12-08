import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { GraphicsPreset } from '../shared/gameTypes.ts';

export function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return false;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export interface QualitySettings {
  pixelRatio: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  fogFar: number;
  foliageDensity: number;
  rainCount: number;
}

export function getQualitySettings(preset: GraphicsPreset, isSoftwareGl: boolean): QualitySettings {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
  if (isSoftwareGl) {
    return {
      pixelRatio: 1,
      shadowMapSize: 512,
      shadowsEnabled: false,
      fogFar: preset === 'LOW' ? 280 : 480,
      foliageDensity: preset === 'LOW' ? 0.45 : preset === 'MEDIUM' ? 0.7 : 1.0,
      rainCount: preset === 'LOW' ? 350 : 800,
    };
  }
  switch (preset) {
    case 'LOW':
      return {
        pixelRatio: 1,
        shadowMapSize: 512,
        shadowsEnabled: false,
        fogFar: 280,
        foliageDensity: 0.45,
        rainCount: 300,
      };
    case 'MEDIUM':
      return {
        pixelRatio: Math.min(dpr, 1.35),
        shadowMapSize: 1024,
        shadowsEnabled: true,
        fogFar: 380,
        foliageDensity: 0.7,
        rainCount: 600,
      };
    case 'ULTRA':
      return {
        pixelRatio: Math.min(dpr, 2),
        shadowMapSize: 2048,
        shadowsEnabled: true,
        fogFar: 560,
        foliageDensity: 1.0,
        rainCount: 1400,
      };
    case 'HIGH':
    default:
      return {
        pixelRatio: Math.min(dpr, 1.65),
        shadowMapSize: 1024,
        shadowsEnabled: true,
        fogFar: 460,
        foliageDensity: 0.85,
        rainCount: 900,
      };
  }
}

export function createConfiguredRenderer(
  mount: HTMLElement,
  preset: GraphicsPreset,
  isSoftwareGl: boolean,
): THREE.WebGLRenderer {
  const quality = getQualitySettings(preset, isSoftwareGl);
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && preset !== 'LOW',
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.setSize(mount.clientWidth || window.innerWidth, mount.clientHeight || window.innerHeight);
  renderer.shadowMap.enabled = quality.shadowsEnabled;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  mount.innerHTML = '';
  mount.appendChild(renderer.domElement);
  return renderer;
}

export function installStudioEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();
  return envTex;
}

export function afterDraw(renderer: THREE.WebGLRenderer, cb: () => void, timerRef: { id: number }) {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (!gl || typeof gl.fenceSync !== 'function') {
    timerRef.id = window.setTimeout(cb, 80);
    return;
  }
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  const poll = () => {
    const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
    if (state === gl.UNSIGNALED) {
      timerRef.id = window.setTimeout(poll, 5);
    } else {
      if (sync) gl.deleteSync(sync);
      timerRef.id = window.setTimeout(cb, 80);
    }
  };
  timerRef.id = window.setTimeout(poll, 5);
}

function makeCanvasTexture(
  renderer: THREE.WebGLRenderer,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeatX = 1,
  repeatY = 1,
  size = 256,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTexturePack {
  concrete: THREE.CanvasTexture;
  metalPanel: THREE.CanvasTexture;
  wood: THREE.CanvasTexture;
  runway: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  smokeParticle: THREE.CanvasTexture;
}

export function createProceduralTexturePack(renderer: THREE.WebGLRenderer): ProceduralTexturePack {
  const concrete = makeCanvasTexture(
    renderer,
    (ctx, s) => {
      ctx.fillStyle = '#475569';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 1800; i++) {
        const v = 55 + Math.floor(Math.random() * 45);
        ctx.fillStyle = `rgb(${v},${v + 5},${v + 12})`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 3, 3);
      }
      ctx.strokeStyle = 'rgba(15,23,42,0.35)';
      ctx.lineWidth = 2;
      for (let y = 0; y < s; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
      }
      for (let x = 0; x < s; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, s);
        ctx.stroke();
      }
    },
    2,
    2,
  );

  const metalPanel = makeCanvasTexture(
    renderer,
    (ctx, s) => {
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      for (let y = 0; y < s; y += 32) {
        ctx.fillRect(0, y, s, 2);
      }
      ctx.strokeStyle = 'rgba(15,23,42,0.5)';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, s - 8, s - 8);
      ctx.fillStyle = '#1E293B';
      for (const rx of [14, s - 14]) {
        for (const ry of [14, s - 14]) {
          ctx.beginPath();
          ctx.arc(rx, ry, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
    2,
    2,
  );

  const wood = makeCanvasTexture(
    renderer,
    (ctx, s) => {
      ctx.fillStyle = '#6B4F3B';
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 32) {
        ctx.fillStyle = y % 64 === 0 ? '#5C4332' : '#755640';
        ctx.fillRect(0, y, s, 30);
        ctx.fillStyle = 'rgba(20,12,8,0.3)';
        ctx.fillRect(0, y + 30, s, 2);
      }
    },
    2,
    2,
  );

  const runway = makeCanvasTexture(
    renderer,
    (ctx, s) => {
      ctx.fillStyle = '#1F2937';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 1200; i++) {
        ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.04})`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
      }
      ctx.fillStyle = '#E5E7EB';
      ctx.fillRect(s / 2 - 6, 16, 12, s / 2 - 32);
      ctx.fillRect(s / 2 - 6, s / 2 + 16, 12, s / 2 - 32);
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(10, 0, 6, s);
      ctx.fillRect(s - 16, 0, 6, s);
    },
    1,
    8,
  );

  const contactShadow = makeCanvasTexture(
    renderer,
    (ctx, s) => {
      const grad = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(0,0,0,0.68)');
      grad.addColorStop(0.6, 'rgba(0,0,0,0.28)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
    },
    1,
    1,
    128,
  );

  const smokeParticle = makeCanvasTexture(
    renderer,
    (ctx, s) => {
      const grad = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(255,255,255,0.65)');
      grad.addColorStop(0.5, 'rgba(200,220,255,0.2)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
    },
    1,
    1,
    128,
  );

  return { concrete, metalPanel, wood, runway, contactShadow, smokeParticle };
}
