/**
 * Mesin pratinjau 3D struktur (three.js). Merender model dari utils/structure3d/model.js:
 * material bertekstur prosedural, kontrol orbit sendiri (ramah HP: geser vertikal satu jari tetap menggulir halaman),
 * garis dimensi + label HTML, info bagian saat disorot/diketuk, lapisan, mode beton, dan potongan penampang.
 * Render hanya saat perlu (tanpa loop terus-menerus) agar hemat baterai.
 */
import {
  ACESFilmicToneMapping,
  Box3,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  CatmullRomCurve3,
  Color,
  CurvePath,
  CylinderGeometry,
  DirectionalLight,
  DodecahedronGeometry,
  DoubleSide,
  EdgesGeometry,
  Euler,
  ExtrudeGeometry,
  Fog,
  Float32BufferAttribute,
  FrontSide,
  GridHelper,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineCurve3,
  LineSegments,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  PMREMGenerator,
  QuadraticBezierCurve3,
  Quaternion,
  Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  ShadowMaterial,
  Shape,
  Sphere,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MATERIALS } from '../../utils/structure3d/model.js';

const CLIPPABLE = new Set(['concrete', 'formwork', 'ground', 'covering', 'accessories', 'context']);
const FOV = 38;
const VIEWS = {
  iso: { az: 0.72, pol: 1.02 },
  front: { az: 0, pol: Math.PI / 2 },
  side: { az: Math.PI / 2, pol: Math.PI / 2 },
  top: { az: 0, pol: 0.06 },
};

/* ================================================================== tekstur prosedural */

function seeded(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(size, draw, { color = true, repeat = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  draw(ctx, size);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  if (color) texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Bintik halus abu-abu (beton, pasir, tanah) — dikalikan warna bahan. */
function noiseTexture(seed, { amount = 0.12, pores = 0, size = 256, repeat = 1 } = {}) {
  return canvasTexture(
    size,
    (ctx) => {
      const random = seeded(seed);
      const image = ctx.createImageData(size, size);
      for (let i = 0; i < size * size; i += 1) {
        const v = Math.round(255 * (1 - amount + random() * amount));
        image.data.set([v, v, v, 255], i * 4);
      }
      ctx.putImageData(image, 0, 0);
      for (let i = 0; i < pores; i += 1) {
        ctx.fillStyle = `rgba(40,40,40,${0.15 + random() * 0.25})`;
        ctx.beginPath();
        ctx.arc(random() * size, random() * size, 0.6 + random() * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    { repeat },
  );
}

/** Serat kayu multipleks. */
function grainTexture(repeat) {
  return canvasTexture(
    256,
    (ctx, size) => {
      const random = seeded(7);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y += 2) {
        const shade = 220 + Math.round(Math.sin(y * 0.09 + random() * 0.6) * 18 + random() * 12);
        ctx.fillStyle = `rgb(${shade},${shade - 6},${shade - 14})`;
        ctx.fillRect(0, y, size, 2);
      }
      for (let i = 0; i < 5; i += 1) {
        ctx.strokeStyle = 'rgba(120,80,40,0.18)';
        ctx.beginPath();
        ctx.ellipse(random() * size, random() * size, 18 + random() * 22, 5 + random() * 6, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    },
    { repeat },
  );
}

/** Garis berulang: rusuk besi ulir (bump), gelombang spandek, baris genteng. */
function stripeTexture({ vertical = true, bands = 8, sharp = 0.5, rows = 0, color = true, repeat = 1 }) {
  return canvasTexture(
    128,
    (ctx, size) => {
      const image = ctx.createImageData(size, size);
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const t = ((vertical ? x : y) / size) * bands;
          let v = 0.5 + 0.5 * Math.cos(t * Math.PI * 2);
          v = Math.pow(v, sharp);
          if (rows > 0) {
            const r = ((vertical ? y : x) / size) * rows;
            const edge = r - Math.floor(r);
            if (edge > 0.9) v *= 0.55;
          }
          const c = Math.round(255 * (0.72 + 0.28 * v));
          image.data.set([c, c, c, 255], (y * size + x) * 4);
        }
      }
      ctx.putImageData(image, 0, 0);
    },
    { color, repeat },
  );
}

/* ================================================================== bahan */

class MaterialBank {
  constructor() {
    this.cache = new Map();
    this.textures = [];
  }

  texture(make) {
    const texture = make();
    this.textures.push(texture);
    return texture;
  }

  /** Satu bahan per (kunci, lapisan) agar mode beton/potongan tidak bocor ke lapisan lain. */
  get(key, layer) {
    const id = `${key}|${layer}`;
    if (this.cache.has(id)) return this.cache.get(id);
    const spec = MATERIALS[key] || { color: '#999999' };
    const base = { color: new Color(spec.color), roughness: 0.8, metalness: 0 };
    let props = {};
    switch (key) {
      case 'concrete':
      case 'lean':
        props = { roughness: 0.93, map: this.texture(() => noiseTexture(11, { amount: 0.16, pores: 260, repeat: 2 })) };
        break;
      case 'mortar':
        props = { roughness: 0.96, map: this.texture(() => noiseTexture(19, { amount: 0.2, pores: 120, repeat: 2 })) };
        break;
      case 'formwork':
        props = { roughness: 0.68, map: this.texture(() => grainTexture(1.2)) };
        break;
      case 'rebar':
        props = { metalness: 0.55, roughness: 0.48, bumpMap: this.texture(() => stripeTexture({ vertical: true, bands: 1, sharp: 3, color: false })), bumpScale: 1.6 };
        break;
      case 'rebarPlain':
      case 'mesh':
        props = { metalness: 0.6, roughness: 0.4 };
        break;
      case 'stek':
        props = { metalness: 0.45, roughness: 0.5, emissive: new Color('#5a2408'), emissiveIntensity: 0.25 };
        break;
      case 'deck':
        props = { metalness: 0.75, roughness: 0.32, side: DoubleSide };
        break;
      case 'prop':
        props = { metalness: 0.35, roughness: 0.45 };
        break;
      case 'stone':
      case 'aan':
        props = { roughness: 0.97, flatShading: true };
        break;
      case 'sand':
        props = { roughness: 1, map: this.texture(() => noiseTexture(23, { amount: 0.28, repeat: 3 })) };
        break;
      case 'soil':
        props = { roughness: 1, transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide, map: this.texture(() => noiseTexture(29, { amount: 0.3, repeat: 2 })) };
        break;
      case 'truss':
      case 'reng':
        props = { metalness: 0.82, roughness: 0.3 };
        break;
      case 'roofMetal':
        props = { roughness: 0.82, side: DoubleSide, map: this.texture(() => stripeTexture({ vertical: false, bands: 3, sharp: 0.6, rows: 3, repeat: 1 / 1 })) };
        break;
      case 'roofSpandek':
        props = { metalness: 0.55, roughness: 0.38, side: DoubleSide, map: this.texture(() => stripeTexture({ vertical: true, bands: 5, sharp: 2.5, repeat: 1 })) };
        break;
      case 'roofTile':
      case 'roofClay':
        props = { roughness: 0.85, side: DoubleSide, map: this.texture(() => stripeTexture({ vertical: true, bands: 4, sharp: 0.7, rows: 3, repeat: 1 })) };
        break;
      case 'wall':
        props = { transparent: true, opacity: 0.12, depthWrite: false, side: DoubleSide, roughness: 1 };
        break;
      default:
        break;
    }
    const material = new MeshStandardMaterial({ ...base, ...props });
    material.userData = { key, layer, baseTransparent: material.transparent, baseOpacity: material.opacity, baseDepthWrite: material.depthWrite, baseSide: material.side };
    this.cache.set(id, material);
    return material;
  }

  all() {
    return [...this.cache.values()];
  }

  dispose() {
    for (const material of this.cache.values()) material.dispose();
    for (const texture of this.textures) texture.dispose();
    this.cache.clear();
    this.textures = [];
  }
}

/* ================================================================== geometri */

/** Kotak dengan UV dalam meter (tekstur tidak melar pada balok panjang). */
function boxGeometry([sx, sy, sz]) {
  const geometry = new BoxGeometry(sx, sy, sz);
  const uv = geometry.attributes.uv;
  const faces = [
    [sz, sy],
    [sz, sy],
    [sx, sz],
    [sx, sz],
    [sx, sy],
    [sx, sy],
  ];
  faces.forEach(([u, v], face) => {
    for (let i = face * 4; i < face * 4 + 4; i += 1) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  });
  return geometry;
}

function extrudeGeometry(part) {
  const shape = new Shape();
  const points = part.plane === 'zy' ? part.profile.map(([z, y]) => [-z, y]) : part.profile;
  points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth: part.to - part.from, bevelEnabled: false });
  if (part.plane === 'zy') {
    geometry.rotateY(Math.PI / 2);
    geometry.translate(part.from, 0, 0);
  } else {
    geometry.translate(0, 0, part.from);
  }
  return geometry;
}

/** Lintasan batang dengan lengkung di tiap sudut (jari-jari `bend`). */
function barCurve(path, bend, smooth) {
  const points = path.map((p) => new Vector3(p[0], p[1], p[2]));
  if (smooth) return new CatmullRomCurve3(points, false, 'centripetal');
  const curve = new CurvePath();
  if (points.length === 2 || bend <= 0) {
    for (let i = 0; i < points.length - 1; i += 1) curve.add(new LineCurve3(points[i], points[i + 1]));
    return curve;
  }
  let current = points[0].clone();
  for (let i = 1; i < points.length - 1; i += 1) {
    const corner = points[i];
    const inDir = corner.clone().sub(points[i - 1]);
    const outDir = points[i + 1].clone().sub(corner);
    const r = Math.min(bend, inDir.length() / 2, outDir.length() / 2);
    inDir.normalize();
    outDir.normalize();
    const a = corner.clone().addScaledVector(inDir, -r);
    const b = corner.clone().addScaledVector(outDir, r);
    if (current.distanceTo(a) > 1e-6) curve.add(new LineCurve3(current.clone(), a));
    curve.add(new QuadraticBezierCurve3(a, corner.clone(), b));
    current = b;
  }
  const last = points[points.length - 1];
  if (current.distanceTo(last) > 1e-6) curve.add(new LineCurve3(current, last.clone()));
  return curve;
}

function barGeometry(part) {
  const curve = barCurve(part.path, part.bend || 0, part.smooth);
  const length = curve.getLength();
  const corners = Math.max(0, part.path.length - 2);
  const straight = !part.smooth && (part.path.length === 2 || !part.bend);
  const segments = straight
    ? Math.max(1, part.path.length - 1)
    : Math.min(1200, Math.max(12, Math.ceil(length / 0.02) + corners * 8, part.smooth ? part.path.length * 2 : 0));
  const radial = part.radius < 0.005 ? 5 : 8;
  const geometry = new TubeGeometry(curve, segments, part.radius, radial, false);
  const uv = geometry.attributes.uv;
  const ribs = length / Math.max(0.006, part.radius * 1.4);
  for (let i = 0; i < uv.count; i += 1) uv.setX(i, uv.getX(i) * ribs);
  return geometry;
}

function cylinderGeometry(part) {
  const geometry = new CylinderGeometry(part.radius, part.radius, part.length, part.radius > 0.1 ? 40 : 16, 1);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * Math.PI * 2 * part.radius, uv.getY(i) * part.length);
  if (part.axis === 'x') geometry.rotateZ(Math.PI / 2);
  if (part.axis === 'z') geometry.rotateX(Math.PI / 2);
  return geometry;
}

/** Bidang datar bertebal (cembung) dengan UV meter. */
function panelGeometry(part) {
  let pts = part.points.map((p) => new Vector3(p[0], p[1], p[2]));
  let normal = new Vector3().subVectors(pts[1], pts[0]).cross(new Vector3().subVectors(pts[2], pts[0])).normalize();
  if (normal.y < -1e-6) {
    pts = pts.reverse();
    normal.negate();
  }
  const half = normal.clone().multiplyScalar(part.thickness / 2);
  const top = pts.map((p) => p.clone().add(half));
  const bottom = pts.map((p) => p.clone().sub(half));
  const e1 = new Vector3().subVectors(pts[1], pts[0]).normalize();
  const e2 = new Vector3().crossVectors(normal, e1);
  const positions = [];
  const uvs = [];
  const push = (...vs) => {
    for (const v of vs) {
      positions.push(v.x, v.y, v.z);
      const d = new Vector3().subVectors(v, pts[0]);
      uvs.push(d.dot(e1), d.dot(e2));
    }
  };
  for (let i = 1; i < pts.length - 1; i += 1) {
    push(top[0], top[i], top[i + 1]);
    push(bottom[0], bottom[i + 1], bottom[i]);
  }
  for (let i = 0; i < pts.length; i += 1) {
    const j = (i + 1) % pts.length;
    push(top[i], bottom[i], bottom[j], top[i], bottom[j], top[j]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

const UNIT_BOX = () => new BoxGeometry(1, 1, 1);

/**
 * Profil kanal C berbibir (baja ringan C75) dalam kotak satuan: panjang sepanjang x, badan (web) sepanjang y,
 * sayap sepanjang z. Tebal & bibir dilebihkan sedikit agar terbaca pada jarak pandang normal.
 */
function unitChannelGeometry() {
  const t = 0.09;
  const lip = 0.22;
  const outline = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, -0.5 + lip],
    [0.5 - t, -0.5 + lip],
    [0.5 - t, -0.5 + t],
    [-0.5 + t, -0.5 + t],
    [-0.5 + t, 0.5 - t],
    [0.5 - t, 0.5 - t],
    [0.5 - t, 0.5 - lip],
    [0.5, 0.5 - lip],
    [0.5, 0.5],
    [-0.5, 0.5],
  ];
  const shape = new Shape();
  outline.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
  geometry.translate(0, 0, -0.5);
  geometry.rotateY(Math.PI / 2);
  return geometry;
}
const Z_AXIS = new Vector3(0, 0, 1);
const Y_AXIS = new Vector3(0, 1, 0);

/** Matriks batang persegi dari `from` ke `to` dengan sisi tinggi searah `up`. */
function beamMatrix(item, [h, w], offset = [0, 0, 0]) {
  const from = new Vector3(...item.from);
  const to = new Vector3(...item.to);
  const dir = new Vector3().subVectors(to, from);
  const length = dir.length() || 1e-4;
  dir.divideScalar(length);
  let up;
  if (item.up) up = new Vector3(...item.up);
  else if (Math.abs(dir.dot(Z_AXIS)) < 0.99) up = new Vector3().crossVectors(Z_AXIS, dir);
  else up = Y_AXIS.clone();
  up.addScaledVector(dir, -up.dot(dir));
  if (up.lengthSq() < 1e-8) up = Math.abs(dir.y) < 0.9 ? Y_AXIS.clone() : new Vector3(1, 0, 0);
  up.normalize();
  const side = new Vector3().crossVectors(dir, up).normalize();
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(dir, up, side));
  const position = from.add(to).multiplyScalar(0.5).add(new Vector3(...offset));
  return new Matrix4().compose(position, rotation, new Vector3(length, h, w));
}

/* ================================================================== mesin */

export class StructureEngine {
  constructor({ host, canvas, overlay, tooltip }) {
    this.host = host;
    this.canvas = canvas;
    this.overlay = overlay;
    this.tooltip = tooltip;
    this.frames = 0;
    this.frameId = null;
    this.model = null;
    this.display = null;
    this.labels = [];
    this.pointers = new Map();
    this.highlighted = null;
    this.highlightCache = new Map();

    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.localClippingEnabled = true;

    this.scene = new Scene();
    this.background = canvasTexture(
      256,
      (ctx, size) => {
        const gradient = ctx.createLinearGradient(0, 0, 0, size);
        gradient.addColorStop(0, '#0c1629');
        gradient.addColorStop(0.62, '#16243d');
        gradient.addColorStop(1, '#22324e');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);
      },
      { repeat: 1 },
    );
    this.background.wrapS = ClampToEdgeWrapping;
    this.background.wrapT = ClampToEdgeWrapping;
    this.scene.background = this.background;
    this.scene.fog = new Fog('#16243d', 10, 40);
    const pmrem = new PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = 0.55;

    this.scene.add(new HemisphereLight('#dbe7ff', '#3b3226', 0.9));
    this.sun = new DirectionalLight('#fff6e8', 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    this.camera = new PerspectiveCamera(FOV, 1, 0.01, 500);
    this.az = VIEWS.iso.az;
    this.pol = VIEWS.iso.pol;
    this.dist = 6;
    this.target = new Vector3();
    this.radius = 1;
    this.tween = null;

    this.bank = new MaterialBank();
    this.root = new Group();
    this.scene.add(this.root);
    this.clipPlane = new Plane(new Vector3(1, 0, 0), 0);
    this.raycaster = new Raycaster();
    this.pointerNdc = new Vector2();

    this.dimMaterial = new LineBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.95, depthTest: false });
    this.edgeMaterial = new LineBasicMaterial({ color: '#0f172a', transparent: true, opacity: 0.55 });
    this.ghostEdgeMaterial = new LineBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.35 });

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
  }

  /* ------------------------------------------------------------ model */

  setModel(model) {
    const previousType = this.model?.type;
    this.model = model;
    this.clearModel();
    if (!model) {
      this.requestRender();
      return;
    }
    for (const part of model.parts) {
      try {
        this.addPart(part);
      } catch {
        // Satu bagian gagal dibangun tidak boleh menggagalkan seluruh pratinjau.
      }
    }
    this.addDims(model);
    const box = new Box3().setFromObject(this.root);
    if (box.isEmpty()) box.set(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
    this.bounds = box;
    const sphere = box.getBoundingSphere(new Sphere());
    this.radius = Math.max(0.3, sphere.radius);
    this.addGround(box);
    this.placeSun(box);
    this.camera.near = Math.max(0.005, this.radius / 200);
    this.camera.far = this.radius * 60;
    this.camera.updateProjectionMatrix();
    if (previousType !== model.type || !this.hasView) {
      const home = this.homeView();
      this.az = home.az;
      this.pol = home.pol;
      const fit = this.fitFor(this.az, this.pol);
      this.target.copy(fit.target);
      this.dist = fit.dist;
      this.tween = null;
      this.hasView = true;
    } else {
      const fit = this.fitFor(this.az, this.pol);
      this.animateTo({ az: this.az, pol: this.pol, dist: fit.dist, target: fit.target });
    }
    this.host.dataset.parts = String(model.parts.length);
    this.host.dataset.model = model.type;
    if (this.display) this.applyDisplay();
    this.requestRender();
  }

  clearModel() {
    this.hideTooltip();
    this.highlighted = null;
    for (const material of this.highlightCache.values()) material.dispose();
    this.highlightCache.clear();
    this.root.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
    });
    this.root.clear();
    for (const label of this.labels) label.el.remove();
    this.labels = [];
    if (this.ground) {
      this.scene.remove(this.ground);
      this.ground.traverse((object) => {
        object.geometry?.dispose();
        if (object.material && object.material !== this.dimMaterial) object.material.dispose();
      });
      this.ground = null;
    }
  }

  addPart(part) {
    const material = this.bank.get(part.mat, part.layer);
    let geometry;
    let matrices = null;
    const offsets = part.offsets && part.offsets.length ? part.offsets : null;
    switch (part.kind) {
      case 'box':
        geometry = boxGeometry(part.size);
        geometry.translate(...part.at);
        break;
      case 'extrude':
        geometry = extrudeGeometry(part);
        break;
      case 'bar':
        geometry = barGeometry(part);
        break;
      case 'cylinder':
        geometry = cylinderGeometry(part);
        geometry.translate(...part.at);
        break;
      case 'panel':
        geometry = panelGeometry(part);
        break;
      case 'beams':
        geometry = part.profile === 'C' ? unitChannelGeometry() : UNIT_BOX();
        matrices = (offsets || [[0, 0, 0]]).flatMap((offset) => part.items.map((item) => beamMatrix(item, part.size, offset)));
        break;
      case 'stones': {
        geometry = new DodecahedronGeometry(0.5, 0);
        const mesh = new InstancedMesh(geometry, material, part.items.length);
        const color = new Color();
        part.items.forEach((stone, i) => {
          const rotation = new Quaternion().setFromEuler(new Euler(...stone.rot));
          mesh.setMatrixAt(i, new Matrix4().compose(new Vector3(...stone.at), rotation, new Vector3(...stone.size)));
          mesh.setColorAt(i, color.set('#ffffff').multiplyScalar(stone.shade));
        });
        this.finishMesh(mesh, part);
        return;
      }
      default:
        return;
    }
    if (matrices || offsets) {
      const list = matrices || offsets.map((o) => new Matrix4().makeTranslation(o[0], o[1], o[2]));
      const mesh = new InstancedMesh(geometry, material, list.length);
      list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      mesh.computeBoundingSphere();
      this.finishMesh(mesh, part);
      return;
    }
    const mesh = new Mesh(geometry, material);
    this.finishMesh(mesh, part);
    if (part.edges) {
      const ghost = MATERIALS[part.mat]?.ghost;
      const edges = new LineSegments(new EdgesGeometry(geometry, 25), ghost ? this.ghostEdgeMaterial : this.edgeMaterial);
      edges.userData = { layer: part.layer, edgeOf: part.id };
      edges.raycast = () => {};
      this.root.add(edges);
    }
  }

  finishMesh(mesh, part) {
    const ghost = MATERIALS[part.mat]?.ghost;
    mesh.castShadow = !ghost && part.layer !== 'ground';
    mesh.receiveShadow = true;
    mesh.userData = { layer: part.layer, part };
    if (mesh.isInstancedMesh) mesh.instanceMatrix.needsUpdate = true;
    this.root.add(mesh);
  }

  addDims(model) {
    const positions = [];
    const push = (a, b) => positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    for (const d of model.dims || []) {
      const from = new Vector3(...d.from);
      const to = new Vector3(...d.to);
      const dir = new Vector3(...d.dir).normalize();
      const p1 = from.clone().addScaledVector(dir, d.offset);
      const p2 = to.clone().addScaledVector(dir, d.offset);
      push(from.clone().addScaledVector(dir, Math.min(0.02, d.offset * 0.15)), p1.clone().addScaledVector(dir, 0.03));
      push(to.clone().addScaledVector(dir, Math.min(0.02, d.offset * 0.15)), p2.clone().addScaledVector(dir, 0.03));
      push(p1, p2);
      const along = new Vector3().subVectors(p2, p1).normalize();
      const tick = along.clone().add(dir).normalize().multiplyScalar(Math.min(0.05, Math.max(0.015, d.offset * 0.25)));
      for (const p of [p1, p2]) push(p.clone().sub(tick), p.clone().add(tick));
      this.addLabel(p1.clone().add(p2).multiplyScalar(0.5), d.label, 'dim');
    }
    for (const label of model.labels || []) this.addLabel(new Vector3(...label.at), label.text, 'note');
    if (!positions.length) return;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    const lines = new LineSegments(geometry, this.dimMaterial);
    lines.renderOrder = 10;
    lines.userData = { layer: 'dims' };
    lines.raycast = () => {};
    this.root.add(lines);
  }

  addLabel(position, text, tone) {
    const el = document.createElement('div');
    el.textContent = text;
    el.className =
      tone === 'dim'
        ? 'absolute left-0 top-0 whitespace-nowrap rounded-md bg-slate-950/85 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300 ring-1 ring-amber-400/40 shadow'
        : 'absolute left-0 top-0 whitespace-nowrap rounded-md bg-slate-950/80 px-1.5 py-0.5 text-[11px] font-bold text-sky-200 ring-1 ring-sky-400/40';
    el.dataset.label = tone;
    this.overlay.appendChild(el);
    this.labels.push({ el, position, tone });
  }

  addGround(box) {
    const size = box.getSize(new Vector3());
    const span = Math.max(size.x, size.z, size.y * 0.8, 1) * 3;
    const group = new Group();
    const floor = new Mesh(new PlaneGeometry(span, span), new MeshStandardMaterial({ color: '#0f192a', roughness: 1, metalness: 0, envMapIntensity: 0.2 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set((box.min.x + box.max.x) / 2, box.min.y - 0.004, (box.min.z + box.max.z) / 2);
    floor.receiveShadow = true;
    floor.raycast = () => {};
    group.add(floor);
    const catcher = new Mesh(new PlaneGeometry(span, span), new ShadowMaterial({ opacity: 0.35 }));
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.set((box.min.x + box.max.x) / 2, box.min.y - 0.002, (box.min.z + box.max.z) / 2);
    catcher.receiveShadow = true;
    catcher.raycast = () => {};
    const step = span > 30 ? 2 : span > 8 ? 1 : 0.25;
    const grid = new GridHelper(span, Math.max(4, Math.round(span / step)), '#3b4d6b', '#2a3a55');
    grid.material.transparent = true;
    grid.material.opacity = 0.45;
    grid.position.copy(catcher.position).add(new Vector3(0, 0.001, 0));
    grid.raycast = () => {};
    group.add(catcher, grid);
    this.ground = group;
    this.scene.add(group);
  }

  placeSun(box) {
    const center = box.getCenter(new Vector3());
    const r = this.radius;
    this.sun.position.copy(center).add(new Vector3(r * 1.4, r * 2.6, r * 1.1));
    this.sun.target.position.copy(center);
    const cam = this.sun.shadow.camera;
    cam.left = -r * 1.6;
    cam.right = r * 1.6;
    cam.top = r * 1.6;
    cam.bottom = -r * 1.6;
    cam.near = 0.01;
    cam.far = r * 8;
    cam.updateProjectionMatrix();
  }

  /* ------------------------------------------------------------ tampilan */

  setDisplay(display) {
    this.display = display;
    this.applyDisplay();
    this.requestRender();
  }

  applyDisplay() {
    const { shellMode = 'solid', layers = {}, cut = 0, dims = true } = this.display || {};
    // "Kulit" = lapisan yang bisa padat/tembus/sembunyi: beton (bawaan) atau penutup atap.
    const shellLayer = this.model?.shell?.layer || 'concrete';
    const cutActive = cut > 0.001 && this.bounds && this.model?.cut;
    if (cutActive) {
      const { axis, from } = this.model.cut;
      const index = { x: 0, y: 1, z: 2 }[axis];
      const min = this.bounds.min.getComponent(index);
      const max = this.bounds.max.getComponent(index);
      const normal = new Vector3();
      if (from === 'max') {
        normal.setComponent(index, -1);
        this.clipPlane.set(normal, max - (max - min) * cut);
      } else {
        normal.setComponent(index, 1);
        this.clipPlane.set(normal, -(min + (max - min) * cut));
      }
    }
    for (const material of [...this.bank.all(), ...this.highlightCache.values()]) {
      const { layer, baseTransparent, baseOpacity, baseDepthWrite, baseSide } = material.userData;
      const clipped = cutActive && CLIPPABLE.has(layer);
      material.clippingPlanes = clipped ? [this.clipPlane] : null;
      material.side = clipped ? DoubleSide : baseSide ?? FrontSide;
      if (layer === shellLayer && shellMode === 'transparent') {
        material.transparent = true;
        material.opacity = shellLayer === 'covering' ? 0.3 : 0.24;
        material.depthWrite = false;
      } else {
        material.transparent = baseTransparent;
        material.opacity = baseOpacity;
        material.depthWrite = baseDepthWrite;
      }
      material.needsUpdate = true;
    }
    for (const material of [this.edgeMaterial, this.ghostEdgeMaterial]) material.clippingPlanes = cutActive ? [this.clipPlane] : null;
    this.root.traverse((object) => {
      const layer = object.userData?.layer;
      if (!layer) return;
      if (layer === 'dims') object.visible = dims;
      else if (layer === shellLayer) object.visible = shellMode !== 'hidden';
      else object.visible = layers[layer] !== false;
      if (object.isLineSegments && object.userData.edgeOf && layer === shellLayer) object.visible = object.visible && shellMode === 'solid';
    });
    for (const label of this.labels) label.hidden = label.tone === 'dim' ? !dims : false;
    this.host.dataset.shell = shellMode;
    this.host.dataset.cut = cutActive ? cut.toFixed(2) : '0';
  }

  /* ------------------------------------------------------------ kamera */

  /** Sudut pandang awal: dari model (mis. tangga dilihat dari samping) atau iso; objek tinggi dilihat lebih datar. */
  homeView() {
    if (this.model?.view) return this.model.view;
    return { az: VIEWS.iso.az, pol: this.isTall() ? 1.12 : VIEWS.iso.pol };
  }

  isTall() {
    const b = this.bounds;
    return Boolean(b) && b.max.y - b.min.y > 1.6 * Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
  }

  /** Jarak & titik bidik agar kedelapan sudut kotak model masuk bingkai pada sudut pandang (az, pol). */
  fitFor(az, pol) {
    const box = this.bounds;
    if (!box) return { dist: 6, target: new Vector3() };
    const center = box.getCenter(new Vector3());
    const back = new Vector3(Math.sin(pol) * Math.sin(az), Math.cos(pol), Math.sin(pol) * Math.cos(az));
    const right = new Vector3(Math.cos(az), 0, -Math.sin(az));
    const up = new Vector3().crossVectors(back, right);
    const tanV = Math.tan((FOV * Math.PI) / 360);
    const tanH = tanV * (this.camera.aspect || 1);
    let dist = 0;
    const corner = new Vector3();
    for (let i = 0; i < 8; i += 1) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(center);
      const depth = corner.dot(back);
      dist = Math.max(dist, depth + Math.abs(corner.dot(right)) / tanH, depth + Math.abs(corner.dot(up)) / tanV);
    }
    return { dist: Math.max(this.radius * 0.35, dist * 1.12), target: center };
  }

  view(name) {
    const preset = name === 'fit' || name === 'reset' ? this.homeView() : VIEWS[name];
    if (!preset) return;
    const fit = this.fitFor(preset.az, preset.pol);
    this.animateTo({ az: preset.az, pol: preset.pol, dist: fit.dist, target: fit.target });
  }

  zoom(factor) {
    this.tween = null;
    this.dist = Math.min(this.radius * 12, Math.max(this.radius * 0.25, this.dist * factor));
    this.requestRender();
  }

  orbit(dAz, dPol) {
    this.tween = null;
    this.az += dAz;
    this.pol = Math.min(1.62, Math.max(0.06, this.pol + dPol));
    this.requestRender();
  }

  pan(dx, dy) {
    this.tween = null;
    const height = this.canvas.clientHeight || 1;
    const scale = (2 * this.dist * Math.tan((FOV * Math.PI) / 360)) / height;
    const right = new Vector3().setFromMatrixColumn(this.camera.matrix, 0);
    const up = new Vector3().setFromMatrixColumn(this.camera.matrix, 1);
    this.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale);
    this.requestRender();
  }

  animateTo(to) {
    let az = to.az;
    while (az - this.az > Math.PI) az -= Math.PI * 2;
    while (this.az - az > Math.PI) az += Math.PI * 2;
    this.tween = { start: performance.now(), duration: 420, from: { az: this.az, pol: this.pol, dist: this.dist, target: this.target.clone() }, to: { ...to, az } };
    this.requestRender();
  }

  stepTween() {
    if (!this.tween) return false;
    const { start, duration, from, to } = this.tween;
    const t = Math.min(1, (performance.now() - start) / duration);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    this.az = from.az + (to.az - from.az) * e;
    this.pol = from.pol + (to.pol - from.pol) * e;
    this.dist = from.dist + (to.dist - from.dist) * e;
    this.target.lerpVectors(from.target, to.target, e);
    if (t >= 1) this.tween = null;
    return t < 1;
  }

  updateCamera() {
    const sinPol = Math.sin(this.pol);
    this.camera.position.set(
      this.target.x + this.dist * sinPol * Math.sin(this.az),
      this.target.y + this.dist * Math.cos(this.pol),
      this.target.z + this.dist * sinPol * Math.cos(this.az),
    );
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
    // Kabut hanya di belakang model: tepi lantai memudar ke latar, model tetap jernih.
    this.scene.fog.near = this.dist + this.radius * 0.8;
    this.scene.fog.far = this.dist + this.radius * 7;
  }

  /* ------------------------------------------------------------ render */

  requestRender() {
    if (this.frameId == null && !this.disposed) this.frameId = requestAnimationFrame(() => this.renderFrame());
  }

  renderFrame() {
    this.frameId = null;
    if (this.disposed) return;
    const animating = this.stepTween();
    this.updateCamera();
    this.renderer.render(this.scene, this.camera);
    this.updateOverlay();
    this.frames += 1;
    this.host.dataset.frames = String(this.frames);
    if (animating) this.requestRender();
  }

  updateOverlay() {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    const v = new Vector3();
    const placed = [];
    for (const label of this.labels) {
      v.copy(label.position).project(this.camera);
      const visible = !label.hidden && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      label.el.style.display = visible ? '' : 'none';
      if (!visible) continue;
      const w = label.el.offsetWidth || 40;
      const h = label.el.offsetHeight || 16;
      const x = ((v.x + 1) / 2) * width;
      let y = ((1 - v.y) / 2) * height;
      // Geser ke bawah bila menimpa label yang sudah ditempatkan.
      for (let tries = 0; tries < 6; tries += 1) {
        const hit = placed.find((p) => Math.abs(p.x - x) < (p.w + w) / 2 + 2 && Math.abs(p.y - y) < (p.h + h) / 2 + 1);
        if (!hit) break;
        y = hit.y + (hit.h + h) / 2 + 2;
      }
      placed.push({ x, y, w, h });
      label.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
  }

  resize() {
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  /* ------------------------------------------------------------ interaksi */

  bindEvents() {
    const c = this.canvas;
    this.handlers = {
      pointerdown: (e) => this.onPointerDown(e),
      pointermove: (e) => this.onPointerMove(e),
      pointerup: (e) => this.onPointerUp(e),
      pointercancel: (e) => this.onPointerCancel(e),
      pointerleave: (e) => {
        if (e.pointerType === 'mouse' && !this.pointers.size) this.setHover(null);
      },
      wheel: (e) => {
        e.preventDefault();
        this.zoom(Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * 0.0015))));
      },
      dblclick: () => this.view('reset'),
      contextmenu: (e) => e.preventDefault(),
      keydown: (e) => this.onKey(e),
      webglcontextlost: (e) => {
        e.preventDefault();
        this.host.dataset.webgl = 'lost';
      },
    };
    for (const [type, handler] of Object.entries(this.handlers)) c.addEventListener(type, handler, type === 'wheel' ? { passive: false } : undefined);
  }

  onKey(e) {
    const actions = {
      ArrowLeft: () => this.orbit(-0.15, 0),
      ArrowRight: () => this.orbit(0.15, 0),
      ArrowUp: () => this.orbit(0, -0.1),
      ArrowDown: () => this.orbit(0, 0.1),
      '+': () => this.zoom(0.85),
      '=': () => this.zoom(0.85),
      '-': () => this.zoom(1.18),
      0: () => this.view('reset'),
    };
    const action = actions[e.key];
    if (action) {
      e.preventDefault();
      action();
    }
  }

  onPointerDown(e) {
    this.canvas.focus({ preventScroll: true });
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, time: performance.now(), button: e.button, shift: e.shiftKey });
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // abaikan: penangkapan pointer tidak didukung
    }
    if (this.pointers.size === 2) this.pinch = this.pinchState();
  }

  pinchState() {
    const [a, b] = [...this.pointers.values()];
    return { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }

  onPointerMove(e) {
    const pointer = this.pointers.get(e.pointerId);
    if (!pointer) {
      if (e.pointerType === 'mouse') this.hoverAt(e);
      return;
    }
    const dx = e.clientX - pointer.x;
    const dy = e.clientY - pointer.y;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (this.pointers.size >= 2) {
      const next = this.pinchState();
      if (this.pinch) {
        this.zoom(this.pinch.distance / next.distance);
        this.orbit(0, -(next.mid.y - this.pinch.mid.y) * 0.006);
      }
      this.pinch = next;
      return;
    }
    if (Math.hypot(e.clientX - pointer.startX, e.clientY - pointer.startY) > 4) this.hideTooltip();
    if (pointer.button === 2 || pointer.button === 1 || pointer.shift) this.pan(dx, dy);
    else this.orbit(-dx * 0.008, -dy * 0.008);
  }

  onPointerUp(e) {
    const pointer = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (!pointer) return;
    const moved = Math.hypot(e.clientX - pointer.startX, e.clientY - pointer.startY);
    if (moved < 6 && performance.now() - pointer.time < 450) this.pickAt(e, true);
  }

  onPointerCancel(e) {
    this.pointers.delete(e.pointerId);
    this.pinch = null;
  }

  intersect(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.root.children, false);
    const cut = this.display?.cut > 0.001 && this.model?.cut;
    return hits.find((hit) => {
      if (!hit.object.visible || !hit.object.userData?.part) return false;
      if (cut && CLIPPABLE.has(hit.object.userData.layer) && this.clipPlane.distanceToPoint(hit.point) < 0) return false;
      return true;
    });
  }

  hoverAt(e) {
    if (this.hoverFrame) return;
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = null;
      const hit = this.intersect(e);
      this.setHover(hit || null, e);
    });
  }

  pickAt(e, pinned) {
    const hit = this.intersect(e);
    this.setHover(hit || null, e, pinned);
  }

  setHover(hit, e, pinned = false) {
    const object = hit?.object || null;
    if (this.highlighted && this.highlighted !== object) {
      this.highlighted.material = this.highlighted.userData.baseMaterial;
      this.highlighted = null;
    }
    if (!object) {
      this.hideTooltip();
      this.host.dataset.hover = '';
      this.requestRender();
      return;
    }
    if (this.highlighted !== object) {
      object.userData.baseMaterial = object.material;
      object.material = this.highlightOf(object.material);
      this.highlighted = object;
    }
    const part = object.userData.part;
    this.host.dataset.hover = part.id;
    const index = hit.instanceId != null && part.offsets?.length > 1 ? ` · ${hit.instanceId + 1} dari ${part.offsets.length}` : '';
    this.showTooltip(part.info, e, index, pinned);
    this.requestRender();
  }

  highlightOf(material) {
    if (!this.highlightCache.has(material)) {
      const copy = material.clone();
      copy.emissive = new Color('#f59e0b');
      copy.emissiveIntensity = 0.38;
      copy.userData = { ...material.userData };
      this.highlightCache.set(material, copy);
    }
    return this.highlightCache.get(material);
  }

  showTooltip(info, e, suffix, pinned) {
    if (!info) return;
    const tip = this.tooltip;
    tip.replaceChildren();
    const title = document.createElement('div');
    title.className = 'font-bold text-amber-200';
    title.textContent = `${info.title}${suffix}`;
    tip.appendChild(title);
    for (const line of info.lines || []) {
      const row = document.createElement('div');
      row.className = 'text-slate-200';
      row.textContent = line;
      tip.appendChild(row);
    }
    tip.style.display = 'block';
    const rect = this.host.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    tip.style.left = `${Math.max(6, Math.min(rect.width - w - 6, x + 14))}px`;
    tip.style.top = `${Math.max(6, Math.min(rect.height - h - 6, y + (pinned ? -h - 12 : 16)))}px`;
  }

  hideTooltip() {
    if (this.tooltip) this.tooltip.style.display = 'none';
  }

  /* ------------------------------------------------------------ bersih */

  dispose() {
    this.disposed = true;
    if (this.frameId != null) cancelAnimationFrame(this.frameId);
    if (this.hoverFrame != null) cancelAnimationFrame(this.hoverFrame);
    this.resizeObserver.disconnect();
    for (const [type, handler] of Object.entries(this.handlers)) this.canvas.removeEventListener(type, handler);
    this.clearModel();
    this.bank.dispose();
    this.environment.dispose();
    this.background.dispose();
    for (const material of [this.dimMaterial, this.edgeMaterial, this.ghostEdgeMaterial]) material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
