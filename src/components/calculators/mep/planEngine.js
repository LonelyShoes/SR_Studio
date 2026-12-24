/**
 * Mesin tampilan 3D denah MEP (three.js): dinding tembus pandang, jalur kabel/pipa beserta bagian tegaknya, dan titik
 * yang bisa dipilih, digeser mendatar, atau dinaik-turunkan lewat pegangan. Hanya merender saat ada perubahan.
 * Sumbu: x denah → X, y denah → −Z, tinggi → Y.
 */
import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  GridHelper,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  Path,
  Shape,
  ShapeGeometry,
} from 'three';
import { POINT_TYPES, layoutBounds, lineColor, pointHeight, wallSegments } from '../../../utils/calc/mepLayout.js';
import { SLAB } from '../../../utils/calc/planFloors.js';
import { stairTreads } from '../../../utils/calc/planStairs.js';
import { OPENING_TYPES, project, wallPanels } from '../../../utils/calc/planWalls.js';

const UP = new Vector3(0, 1, 0);
const HANDLE_GAP = 0.45;
const BADGE = 0.045;
const VIEWS = { iso: [0.7, 0.95], top: [0, 0.02], front: [0, 1.45], side: [Math.PI / 2, 1.45] };

function badgeTexture(color, text, selected) {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.beginPath();
  ctx.arc(48, 48, 38, 0, Math.PI * 2);
  ctx.fillStyle = selected ? '#0b2233' : '#ffffff';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.fillStyle = selected ? '#ffffff' : '#111b1d';
  ctx.font = `700 ${text.length > 2 ? 28 : 34}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 48, 50);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const hitTarget = ({ wall, room, bound, column, stair }) => ({ id: wall || room || bound || column || stair, kind: stair ? 'stair' : column ? 'column' : room ? 'face' : bound ? 'bound' : 'wall' });

export class PlanEngine {
  /** callbacks: onSelect(id|null, jenis), onDrag(id, {x,y}|{z}, selesai), onPlace(x, y) */
  constructor(canvas, host, callbacks) {
    this.canvas = canvas;
    this.host = host;
    this.callbacks = callbacks;
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new Scene();
    this.scene.background = new Color('#f3f5f3');
    this.scene.add(new AmbientLight('#ffffff', 1.9));
    const sun = new DirectionalLight('#ffffff', 1.6);
    sun.position.set(4, 9, 6);
    this.scene.add(sun);
    this.camera = new PerspectiveCamera(42, 1, 0.05, 400);
    this.root = new Group();
    this.scene.add(this.root);
    this.raycaster = new Raycaster();
    this.target = new Vector3();
    [this.az, this.pol] = VIEWS.iso;
    this.dist = 10;
    this.pointers = new Map();
    this.materials = new Map();
    this.box = new BoxGeometry(1, 1, 1);
    this.tube = new CylinderGeometry(1, 1, 1, 10);
    this.frames = 0;
    this.bind();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  material(key, make) {
    if (!this.materials.has(key)) this.materials.set(key, make());
    return this.materials.get(key);
  }

  solid(color) {
    return this.material(`s${color}`, () => new MeshStandardMaterial({ color, roughness: 0.6 }));
  }

  /** state: { layout, stack, result, group, selected, tool }; stack: lantai lain [{ layout, z }], digambar samar; group 'dinding' menampilkan dinding padat & bukaannya. */
  setState(state) {
    this.state = state;
    const { layout, result, group, selected } = state;
    this.root.clear();
    this.drawStack(state.stack);
    this.slabs?.forEach((mesh) => mesh.geometry.dispose());
    this.slabs = [];
    const bounds = layoutBounds(layout) || [0, 0, 6, 4];
    const size = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1], 3);
    if (!this.bounds) {
      this.bounds = bounds;
      this.fit();
    }
    this.bounds = bounds;

    const cells = Math.ceil(size + 4);
    if (this.grid?.userData.cells !== cells) {
      if (this.grid) {
        this.scene.remove(this.grid);
        this.grid.geometry.dispose();
        this.grid.material.dispose();
      }
      this.grid = new GridHelper(cells, cells, '#b8c2bc', '#d6dcd8');
      this.grid.userData.cells = cells;
      this.scene.add(this.grid);
    }
    this.grid.position.set(Math.round((bounds[0] + bounds[2]) / 2), Math.min(0, ...(state.stack || []).map((f) => f.z)) - 0.01, -Math.round((bounds[1] + bounds[3]) / 2));

    this.walls = [];
    this.badges = [];
    if (group === 'dinding') {
      this.drawWalls(layout, selected, state.use === 'floor' || state.use === 'slab' || Boolean(state.lines || state.columns || state.stairs));
      this.drawRooms(state);
      this.drawLines(state);
      this.drawColumns(state);
      this.drawStairs(state);
      this.requestRender();
      return;
    }

    const wall = this.material('wall', () => new MeshStandardMaterial({ color: '#94a3b8', transparent: true, opacity: 0.12, depthWrite: false, side: DoubleSide }));
    const cap = this.material('cap', () => new MeshStandardMaterial({ color: '#64748b' }));
    for (const [x1, y1, x2, y2] of wallSegments(layout)) {
      const length = Math.hypot(x2 - x1, y2 - y1);
      if (length < 0.02) continue;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const add = (height, y, thick, material) => {
        const mesh = new Mesh(this.box, material);
        mesh.scale.set(length, height, thick);
        mesh.position.set((x1 + x2) / 2, y, -(y1 + y2) / 2);
        mesh.rotation.y = angle;
        this.root.add(mesh);
      };
      add(layout.h, layout.h / 2, 0.02, wall);
      add(0.03, 0.015, 0.05, cap);
    }

    for (const line of Object.values(result.lines)) {
      const pipe = line.id in layout.lv;
      const dim = pipe !== (group === 'air');
      const material = dim ? this.material('dim', () => new MeshStandardMaterial({ color: '#94a3b8', transparent: true, opacity: 0.45 })) : this.solid(lineColor(layout, line.id));
      const radius = pipe ? { ab: 0.022, ak: 0.05, abk: 0.034 }[line.id] : 0.016;
      for (const run of line.runs) for (let i = 1; i < run.p.length; i += 1) this.segment([...run.p[i - 1], line.level], [...run.p[i], line.level], run.u ? radius * 1.5 : radius, material);
      for (const drop of line.drops) this.segment([drop.x, drop.y, drop.z0], [drop.x, drop.y, drop.z1], radius, material);
    }

    for (const point of layout.pts) {
      const type = POINT_TYPES[point.t];
      this.marker({ id: point.i, key: point.t, type, x: point.x, y: point.y, z: pointHeight(layout, point), active: type.group === group, selected: selected === point.i });
    }
    this.requestRender();
  }

  /** Dinding dan kolom lantai lain sebagai acuan; tidak bisa dipilih. */
  drawStack(stack = []) {
    const wall = this.material('lantaiLain', () => new MeshStandardMaterial({ color: '#94a3b8', transparent: true, opacity: 0.16, depthWrite: false }));
    for (const { layout, z } of stack) {
      const add = (x, y, w, h, d, angle) => {
        const mesh = new Mesh(this.box, wall);
        mesh.scale.set(w, h, d);
        mesh.position.set(x, z + h / 2, -y);
        mesh.rotation.y = angle;
        this.root.add(mesh);
      };
      for (const item of layout.wl) add((item.p[0] + item.p[2]) / 2, (item.p[1] + item.p[3]) / 2, Math.hypot(item.p[2] - item.p[0], item.p[3] - item.p[1]), item.h ?? layout.wh, item.t, Math.atan2(item.p[3] - item.p[1], item.p[2] - item.p[0]));
      for (const c of layout.co) add(c.x, c.y, c.w, layout.wh, c.d, ((c.a || 0) * Math.PI) / 180);
    }
  }

  /** Dinding setebal aslinya dengan lubang bukaan; penanda bukaan bisa digeser seperti titik. */
  drawWalls(layout, selected, faint = false) {
    // Di tampilan lantai dinding dibuat tembus supaya lantainya terlihat.
    const solid = faint
      ? this.material('bataTembus', () => new MeshStandardMaterial({ color: '#b8ae9f', roughness: 0.9, transparent: true, opacity: 0.3, depthWrite: false }))
      : this.material('bata', () => new MeshStandardMaterial({ color: '#d9d2c7', roughness: 0.9 }));
    const chosen = this.material('bataPilih', () => new MeshStandardMaterial({ color: '#7fb0cc', roughness: 0.9 }));
    const skipped = this.material('bataLewat', () => new MeshStandardMaterial({ color: '#94a3b8', transparent: true, opacity: 0.25, depthWrite: false }));
    const glass = this.material('kaca', () => new MeshStandardMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.35, depthWrite: false }));
    for (const wall of layout.wl) {
      const { ux, uy } = project(wall, 0, 0);
      const angle = Math.atan2(uy, ux);
      for (const [from, to, z0, z1] of wallPanels(layout, wall)) {
        const mesh = new Mesh(this.box, wall.n ? skipped : selected === wall.i ? chosen : solid);
        const s = (from + to) / 2;
        mesh.scale.set(to - from, z1 - z0, wall.t);
        mesh.position.set(wall.p[0] + ux * s, (z0 + z1) / 2, -(wall.p[1] + uy * s));
        mesh.rotation.y = angle;
        mesh.userData.wall = wall.i;
        this.root.add(mesh);
        this.walls.push(mesh);
      }
    }
    for (const opening of layout.op) {
      const type = OPENING_TYPES[opening.k];
      const z = opening.z + opening.h / 2;
      if (opening.k === 'jendela') {
        const host = layout.wl.map((wall) => ({ ...project(wall, opening.x, opening.y) })).filter((h) => h.s >= 0 && h.s <= h.len).sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0];
        const pane = new Mesh(this.box, glass);
        pane.scale.set(opening.l, opening.h, 0.02);
        pane.position.set(opening.x, z, -opening.y);
        pane.rotation.y = host ? Math.atan2(host.uy, host.ux) : 0;
        this.root.add(pane);
      }
      this.marker({ id: opening.i, key: opening.k, type, x: opening.x, y: opening.y, z, active: true, selected: selected === opening.i });
    }
  }

  /** Kolom setinggi dinding; footplat di bawahnya bila `band` memuat ukuran pelat { p, l, t, neck }. */
  drawColumns({ columns, band, layout, selected }) {
    for (const column of columns || []) {
      const color = selected === column.i ? '#5fa3c7' : column.counted ? '#a8532c' : '#b6bfbb';
      const solid = this.material(`kolom${color}`, () => new MeshStandardMaterial({ color, roughness: 0.9 }));
      const add = (w, h, d, y, material) => {
        const mesh = new Mesh(this.box, material);
        mesh.scale.set(w, h, d);
        mesh.position.set(column.x, y, -column.y);
        mesh.rotation.y = ((column.a || 0) * Math.PI) / 180;
        mesh.userData.column = column.i;
        this.root.add(mesh);
        this.walls.push(mesh);
      };
      add(column.w, layout.wh, column.d, layout.wh / 2, solid);
      if (!column.counted || !(band?.p > 0 && band.l > 0)) continue;
      const neck = band.neck || 0.5;
      const thick = band.t || 0.2;
      add(column.w, neck, column.d, -neck / 2, solid);
      add(band.p, thick, band.l, -neck - thick / 2, this.material('footplat', () => new MeshStandardMaterial({ color: '#c9a36b', roughness: 0.95 })));
    }
  }

  /** Pondasi (trapesium) atau sloof (persegi) di bawah muka lantai; balok rata dengan puncak dinding. */
  drawLines({ lines, band, use, selected, layout }) {
    if (!lines) return;
    const top = band.top || band.bottom || 0.2;
    const bottom = band.bottom || top;
    const height = band.height || 0.3;
    const color = use === 'foundation' ? '#a98a5c' : '#6f9cb8';
    for (const line of lines) {
      if (!line.counted) continue;
      const { ux, uy, len } = project(line, 0, 0);
      const shape = new Shape();
      [[-top / 2, 0], [top / 2, 0], [bottom / 2, -height], [-bottom / 2, -height]].forEach(([x, y], k) => (k ? shape.lineTo(x, y) : shape.moveTo(x, y)));
      const chosen = selected === line.id;
      const mesh = new Mesh(new ExtrudeGeometry(shape, { depth: len + top, bevelEnabled: false }), this.material(`jalur${chosen}${color}`, () => new MeshStandardMaterial({ color: chosen ? '#5fa3c7' : color, roughness: 0.95 })));
      mesh.position.set(line.p[0] - (ux * top) / 2, use === 'balok' ? layout.wh : -0.005, -(line.p[1] - (uy * top) / 2));
      mesh.rotation.y = Math.atan2(ux, -uy);
      mesh.userData[line.kind] = line.id;
      this.root.add(mesh);
      this.slabs.push(mesh);
    }
  }

  /** Bidang ruang: di lantai, atau setinggi plafon (`use` = 'ceiling'). */
  drawRooms({ rooms, use, layout, selected }) {
    const above = use === 'ceiling' || use === 'dak';
    for (const room of rooms || []) {
      const ring = (points, target) => points.forEach(([x, y], k) => (k ? target.lineTo(x, y) : target.moveTo(x, y)));
      const shape = new Shape();
      ring(room.poly, shape);
      shape.holes = room.holes.map((hole) => {
        const path = new Path();
        ring(hole, path);
        return path;
      });
      const color = selected === room.id ? '#5fa3c7' : !room[use] ? '#c9cfcc' : above ? '#8cc5b8' : room.wet ? '#7fbcd6' : '#a9cfae';
      const mesh = new Mesh(new ShapeGeometry(shape), this.material(`ruang${color}`, () => new MeshStandardMaterial({ color, roughness: 0.95, side: DoubleSide, transparent: true, opacity: above ? 0.72 : 0.95 })));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = above ? layout.wh + (use === 'dak' ? 0.05 : -0.05) : 0.01;
      mesh.userData.room = room.id;
      this.root.add(mesh);
      this.slabs.push(mesh);
    }
  }

  /** Anak tangga lantai ini, dan lubang tangga (`voids`) di bidang ruang. */
  drawStairs({ layout, stairs, voids, use, selected }) {
    const add = ([x1, y1, x2, y2], z0, z1, material) => {
      const mesh = new Mesh(this.box, material);
      mesh.scale.set(x2 - x1, z1 - z0, y2 - y1);
      mesh.position.set((x1 + x2) / 2, (z0 + z1) / 2, -(y1 + y2) / 2);
      this.root.add(mesh);
      return mesh;
    };
    const height = layout.wh + SLAB;
    for (const stair of layout.tg) {
      const color = selected === stair.i ? '#5fa3c7' : '#a3aaa6';
      for (const { p, z } of stairTreads(stair, height).treads) {
        const mesh = add(p, Math.max(0, z - 0.3), z, this.solid(color));
        if (!stairs) continue;
        mesh.userData.stair = stair.i;
        this.walls.push(mesh);
      }
    }
    const level = use === 'ceiling' || use === 'dak' ? layout.wh : 0;
    for (const { x, y, w, d } of voids || []) add([x, y, x + w, y + d], level, level + 0.06, this.solid('#475569'));
  }

  marker({ id, key, type, x, y, z, active, selected }) {
    const isSelected = active && selected;
    const badge = new Sprite(this.material(`b${key}${isSelected}${active}`, () => new SpriteMaterial({ map: badgeTexture(active ? type.color : '#94a3b8', type.short, isSelected), depthTest: false, sizeAttenuation: false, transparent: true, opacity: active ? 1 : 0.5 })));
    badge.scale.setScalar(isSelected ? BADGE * 1.25 : BADGE);
    badge.position.set(x, z, -y);
    badge.renderOrder = isSelected ? 12 : active ? 11 : 10;
    this.root.add(badge);
    if (active) this.badges.push({ id, object: badge });
    if (isSelected) {
      const handle = new Sprite(this.material('handle', () => new SpriteMaterial({ map: badgeTexture('#0b2233', '↕', false), depthTest: false, sizeAttenuation: false, transparent: true })));
      handle.scale.setScalar(BADGE);
      handle.position.set(x, z + HANDLE_GAP, -y);
      handle.renderOrder = 13;
      this.root.add(handle);
      this.badges.unshift({ id, object: handle, vertical: true });
      this.segment([x, y, 0], [x, y, z + HANDLE_GAP], 0.006, this.solid('#0b2233'));
    }
  }

  segment(a, b, radius, material) {
    const from = new Vector3(a[0], a[2], -a[1]);
    const to = new Vector3(b[0], b[2], -b[1]);
    const length = from.distanceTo(to);
    if (length < 0.005) return;
    const mesh = new Mesh(this.tube, material);
    mesh.scale.set(radius, length + radius, radius);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(UP, to.sub(from).normalize());
    this.root.add(mesh);
  }

  /* ---------------------------------------------------------------- kamera */

  fit() {
    const [x1, y1, x2, y2] = this.bounds;
    const h = (this.state?.group === 'dinding' ? this.state.layout.wh : this.state?.layout.h) || 3;
    const stack = this.state?.stack || [];
    const low = Math.min(0, ...stack.map((f) => f.z));
    const high = Math.max(h, ...stack.map((f) => f.z + f.layout.wh));
    this.target.set((x1 + x2) / 2, stack.length ? (low + high) / 2 : h / 2.4, -(y1 + y2) / 2);
    const radius = Math.hypot(x2 - x1, y2 - y1, high - low) / 2;
    const half = Math.min((this.camera.fov / 2) * (Math.PI / 180), Math.atan(Math.tan((this.camera.fov / 2) * (Math.PI / 180)) * this.camera.aspect));
    this.dist = Math.max(3, (radius / Math.sin(half)) * 1.02);
    this.requestRender();
  }

  view(name) {
    [this.az, this.pol] = VIEWS[name];
    this.fit();
  }

  zoom(factor) {
    this.dist = Math.min(150, Math.max(1.2, this.dist * factor));
    this.requestRender();
  }

  orbit(dAz, dPol) {
    this.az += dAz;
    this.pol = Math.min(1.56, Math.max(0.02, this.pol + dPol));
    this.requestRender();
  }

  pan(dx, dy) {
    const scale = (2 * this.dist * Math.tan((this.camera.fov * Math.PI) / 360)) / (this.canvas.clientHeight || 1);
    const right = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale);
    this.requestRender();
  }

  resize() {
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.bounds) this.fit();
    this.requestRender();
  }

  requestRender() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.placeCamera();
      this.renderer.render(this.scene, this.camera);
      this.frames += 1;
      this.host.dataset.frames = String(this.frames);
    });
  }

  placeCamera() {
    const sin = Math.sin(this.pol);
    this.camera.position.set(this.target.x + this.dist * sin * Math.sin(this.az), this.target.y + this.dist * Math.cos(this.pol), this.target.z + this.dist * sin * Math.cos(this.az));
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  /* ---------------------------------------------------------------- pointer */

  ray(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.placeCamera();
    this.raycaster.setFromCamera(new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2), this.camera);
    return this.raycaster.ray;
  }

  /** Posisi layar titik (px dari pojok kanvas); dipakai pencocokan sentuhan & uji. */
  screenOf(object) {
    const v = object.position.clone().project(this.camera);
    return [((v.x + 1) / 2) * this.canvas.clientWidth, ((1 - v.y) / 2) * this.canvas.clientHeight];
  }

  hit(e) {
    const rect = this.canvas.getBoundingClientRect();
    const reach = e.pointerType === 'touch' ? 26 : 18;
    let best = null;
    for (const badge of this.badges || []) {
      const [x, y] = this.screenOf(badge.object);
      const d = Math.hypot(x - (e.clientX - rect.left), y - (e.clientY - rect.top)) - (badge.vertical ? 4 : 0);
      if (d <= reach && (!best || d < best.d)) best = { ...badge, d };
    }
    return best;
  }

  onPlane(e, height) {
    const point = this.ray(e).intersectPlane(new Plane(UP, -height), new Vector3());
    return point ? { x: point.x, y: -point.z } : null;
  }

  /** Dinding di bawah penunjuk → { id, x, y }. */
  wallHit(e) {
    this.ray(e);
    const hit = this.raycaster.intersectObjects([...(this.walls || []), ...(this.slabs || [])], false)[0];
    return hit ? { ...hitTarget(hit.object.userData), x: hit.point.x, y: -hit.point.z } : null;
  }

  heightAt(e, object) {
    const normal = new Vector3().subVectors(this.camera.position, object.position).setY(0);
    if (normal.lengthSq() < 1e-6) return null;
    const point = this.ray(e).intersectPlane(new Plane().setFromNormalAndCoplanarPoint(normal.normalize(), object.position), new Vector3());
    return point ? point.y : null;
  }

  bind() {
    const c = this.canvas;
    const pinch = () => {
      const [a, b] = [...this.pointers.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    this.listeners = {
      pointerdown: (e) => {
        c.setPointerCapture?.(e.pointerId);
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
        if (this.pointers.size === 2) {
          if (this.drag?.moved) this.callbacks.onDrag(this.drag.id, null, true);
          this.drag = null;
          this.pinch = pinch();
          return;
        }
        this.placeCamera();
        const placing = Boolean(POINT_TYPES[this.state?.tool] || OPENING_TYPES[this.state?.tool]);
        const found = placing || e.button !== 0 ? null : this.hit(e);
        this.drag = found ? { ...found, position: found.object.position.clone() } : null;
        this.panning = e.button !== 0 || e.shiftKey;
        if (found) this.callbacks.onSelect(found.id);
      },
      pointermove: (e) => {
        const pointer = this.pointers.get(e.pointerId);
        if (!pointer) return;
        const dx = e.clientX - pointer.x;
        const dy = e.clientY - pointer.y;
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        if (this.pointers.size >= 2) {
          const next = pinch();
          this.zoom(this.pinch.d / next.d);
          this.pan(next.x - this.pinch.x, next.y - this.pinch.y);
          this.pinch = next;
          return;
        }
        if (Math.hypot(e.clientX - pointer.x0, e.clientY - pointer.y0) > 4) pointer.moved = true;
        if (!pointer.moved) return;
        if (this.drag) {
          const patch = this.dragPatch(e);
          if (patch) {
            this.drag.moved = true;
            this.drag.patch = patch;
            this.callbacks.onDrag(this.drag.id, patch, false);
          }
        } else if (this.panning) this.pan(dx, dy);
        else this.orbit(-dx * 0.008, -dy * 0.008);
      },
      pointerup: (e) => {
        const pointer = this.pointers.get(e.pointerId);
        this.pointers.delete(e.pointerId);
        if (!pointer) return;
        if (this.drag) {
          if (this.drag.moved) this.callbacks.onDrag(this.drag.id, this.drag.patch, true);
          this.drag = null;
        } else if (!pointer.moved && this.pointers.size === 0 && !this.panning) {
          const type = POINT_TYPES[this.state?.tool];
          const opening = OPENING_TYPES[this.state?.tool];
          const wall = this.state?.group === 'dinding' ? this.wallHit(e) : null;
          const at = opening ? wall || this.onPlane(e, 0) : type && this.onPlane(e, type.z ?? this.state.layout.h);
          if (at) this.callbacks.onPlace(at.x, at.y);
          else if (!type) this.callbacks.onSelect(wall?.id ?? null, wall?.kind);
        }
      },
      pointercancel: (e) => {
        this.pointers.delete(e.pointerId);
        if (this.drag?.moved) this.callbacks.onDrag(this.drag.id, null, true);
        this.drag = null;
      },
      wheel: (e) => {
        e.preventDefault();
        this.zoom(Math.exp(Math.max(-0.4, Math.min(0.4, e.deltaY * 0.0015))));
      },
      contextmenu: (e) => e.preventDefault(),
    };
    for (const [type, listener] of Object.entries(this.listeners)) c.addEventListener(type, listener, type === 'wheel' ? { passive: false } : undefined);
  }

  dragPatch(e) {
    const { position, vertical } = this.drag;
    if (!vertical) return this.onPlane(e, position.y);
    const height = this.heightAt(e, { position });
    return height === null ? null : { z: height - HANDLE_GAP };
  }

  dispose() {
    this.observer.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    for (const [type, listener] of Object.entries(this.listeners)) this.canvas.removeEventListener(type, listener);
    for (const material of this.materials.values()) {
      material.map?.dispose();
      material.dispose();
    }
    this.box.dispose();
    this.tube.dispose();
    this.grid?.geometry.dispose();
    this.grid?.material.dispose();
    this.renderer.dispose();
  }
}
