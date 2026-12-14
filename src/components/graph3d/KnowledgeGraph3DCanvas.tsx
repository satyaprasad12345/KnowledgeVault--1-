import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Graph3DEdge, Graph3DNode } from '../../utils/knowledgeGraph3d';

export interface KnowledgeGraph3DHandle {
  resetCamera: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  focusNode: (nodeId: string) => void;
}

interface KnowledgeGraph3DCanvasProps {
  nodes: Graph3DNode[];
  edges: Graph3DEdge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  highlightedNodeIds?: Set<string>;
  highlightedEdgeIds?: Set<string>;
  dragNodesEnabled: boolean;
  showLabels: boolean;
  autoRotate: boolean;
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _plane = new THREE.Plane();
const _rayHit = new THREE.Vector3();
const _pointer = new THREE.Vector2();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Mesa/i.test(gpu);
  } catch {
    return true;
  }
}

function createTextSprite(
  text: string,
  accentColor: string,
  maxAnisotropy: number,
  compact = false,
): THREE.Sprite {
  const display = text.length > 20 ? `${text.slice(0, 18)}…` : text;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const fontSize = compact ? 18 : 22;
  const font = `600 ${fontSize}px "Plus Jakarta Sans", "DM Sans", sans-serif`;
  ctx.font = font;
  const textWidth = Math.ceil(ctx.measureText(display).width);
  const padX = compact ? 12 : 16;
  const width = Math.max(72, textWidth + padX * 2);
  const height = compact ? 32 : 40;
  canvas.width = width;
  canvas.height = height;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = compact ? 'rgba(14, 14, 18, 0.90)' : 'rgba(16, 16, 21, 0.94)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = compact ? 1.8 : 2.2;

  const r = 10;
  ctx.beginPath();
  ctx.moveTo(r, 2);
  ctx.lineTo(width - r, 2);
  ctx.quadraticCurveTo(width - 2, 2, width - 2, r);
  ctx.lineTo(width - 2, height - r);
  ctx.quadraticCurveTo(width - 2, height - 2, width - r, height - 2);
  ctx.lineTo(r, height - 2);
  ctx.quadraticCurveTo(2, height - 2, 2, height - r);
  ctx.lineTo(2, r);
  ctx.quadraticCurveTo(2, 2, r, 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.font = font;
  ctx.fillStyle = '#F0F2FF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(display, width / 2, height / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, maxAnisotropy);
  texture.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });

  const sprite = new THREE.Sprite(mat);
  const scaleFactor = compact ? 0.014 : 0.02;
  sprite.scale.set(width * scaleFactor, height * scaleFactor, 1);
  return sprite;
}

function createFloorGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0D0D11';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.lineWidth = 1;
  const step = 32;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 201, 60, 0.09)';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 210, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 120, 0, Math.PI * 2);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, maxAnisotropy);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  return texture;
}

interface NodeVisualRecord {
  node: Graph3DNode;
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  hitMesh: THREE.Mesh;
  labelSprite: THREE.Sprite;
  position: THREE.Vector3;
}

interface EdgeVisualRecord {
  edge: Graph3DEdge;
  line: THREE.Line;
  arrow: THREE.Mesh;
  hitMesh: THREE.Mesh;
  labelSprite: THREE.Sprite | null;
  pulseMesh: THREE.Mesh | null;
}

export const KnowledgeGraph3DCanvas = forwardRef<KnowledgeGraph3DHandle, KnowledgeGraph3DCanvasProps>(
  function KnowledgeGraph3DCanvas(
    {
      nodes,
      edges,
      selectedNodeId,
      selectedEdgeId,
      highlightedNodeIds,
      highlightedEdgeIds,
      dragNodesEnabled,
      showLabels,
      autoRotate,
      onSelectNode,
      onSelectEdge,
    },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);

    // Keep latest callbacks/props in refs so WebGL mount runs once
    const callbacksRef = useRef({ onSelectNode, onSelectEdge });
    callbacksRef.current = { onSelectNode, onSelectEdge };

    const propsRef = useRef({
      selectedNodeId,
      selectedEdgeId,
      highlightedNodeIds,
      highlightedEdgeIds,
      dragNodesEnabled,
      showLabels,
      autoRotate,
    });
    propsRef.current = {
      selectedNodeId,
      selectedEdgeId,
      highlightedNodeIds,
      highlightedEdgeIds,
      dragNodesEnabled,
      showLabels,
      autoRotate,
    };

    const sceneApiRef = useRef<{
      rebuildGraph: (n: Graph3DNode[], e: Graph3DEdge[]) => void;
      applyVisualState: () => void;
      resetCamera: () => void;
      zoomBy: (factor: number) => void;
      focusNode: (nodeId: string) => void;
      setAutoRotate: (val: boolean) => void;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      resetCamera: () => sceneApiRef.current?.resetCamera(),
      zoomIn: () => sceneApiRef.current?.zoomBy(0.78),
      zoomOut: () => sceneApiRef.current?.zoomBy(1.26),
      focusNode: (nodeId: string) => sceneApiRef.current?.focusNode(nodeId),
    }));

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareGl();
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        });
      } catch (err) {
        setWebglError(err instanceof Error ? err.message : 'WebGL initialization failed.');
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = false;

      const width = Math.max(320, container.clientWidth || 800);
      const height = Math.max(320, container.clientHeight || 560);
      renderer.setSize(width, height);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#11152F');
      scene.fog = new THREE.FogExp2('#11152F', 0.0048);

      let envRT: THREE.WebGLRenderTarget | null = null;
      if (!isSoftwareGl) {
        const pmremGenerator = new THREE.PMREMGenerator(renderer);
        envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envRT.texture;
        pmremGenerator.dispose();
      }

      const camera = new THREE.PerspectiveCamera(50, width / height, 0.5, 450);
      camera.position.set(0, 24, 62);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.07;
      controls.minDistance = 8;
      controls.maxDistance = 165;
      controls.maxPolarAngle = Math.PI * 0.88;
      controls.target.set(0, 0, 0);

      // 3-point warm/cool studio lighting
      const hemiLight = new THREE.HemisphereLight('#93C5FD', '#1B2045', 0.9);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight('#FFF5D6', 1.9);
      keyLight.position.set(28, 42, 34);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight('#60A5FA', 0.95);
      rimLight.position.set(-34, -18, -28);
      scene.add(rimLight);

      // Grounded spatial reference plane (offset well below graph nodes)
      const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
      const floorTex = createFloorGridTexture(maxAnisotropy);
      const floorGeo = new THREE.CircleGeometry(95, 48);
      const floorMat = new THREE.MeshStandardMaterial({
        map: floorTex,
        color: 0xffffff,
        roughness: 0.9,
        metalness: 0.08,
        transparent: true,
        opacity: 0.52,
      });
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.y = -28;
      scene.add(floorMesh);

      const graphGroup = new THREE.Group();
      scene.add(graphGroup);

      // Shared geometries for nodes and arrowheads
      const sharedSphereGeo = new THREE.SphereGeometry(1, 20, 16);
      const sharedRingGeo = new THREE.TorusGeometry(1.38, 0.065, 10, 32);
      const sharedHaloGeo = new THREE.TorusGeometry(1.75, 0.055, 8, 36);
      const sharedHitGeo = new THREE.SphereGeometry(1.9, 10, 10);
      const sharedArrowGeo = new THREE.ConeGeometry(0.3, 0.85, 10);
      const sharedEdgeHitGeo = new THREE.SphereGeometry(0.95, 8, 8);
      const sharedPulseGeo = new THREE.SphereGeometry(0.24, 10, 10);
      const invisibleMat = new THREE.MeshBasicMaterial({ visible: false });

      const nodeRecords = new Map<string, NodeVisualRecord>();
      const edgeRecords: EdgeVisualRecord[] = [];
      let hitTargets: THREE.Object3D[] = [];
      const disposableMaterials: THREE.Material[] = [];
      const disposableGeometries: THREE.BufferGeometry[] = [];
      const disposableTextures: THREE.Texture[] = [];

      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      let cameraGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
      let lastTime = performance.now();
      let pulseTime = 0;

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
        gl.flush();
        if (!sync) {
          frameId = window.setTimeout(cb, 60);
          return;
        }
        const poll = () => {
          const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 70);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      function updateEdgeGeometry(rec: EdgeVisualRecord) {
        const srcRec = nodeRecords.get(rec.edge.source);
        const dstRec = nodeRecords.get(rec.edge.target);
        if (!srcRec || !dstRec) return;

        const p0 = srcRec.position;
        const p2 = dstRec.position;
        _mid.addVectors(p0, p2).multiplyScalar(0.5);
        _dir.subVectors(p2, p0);
        const len = _dir.length() || 1;
        // Deterministic perpendicular bend for parallel predicates
        if (Math.abs(rec.edge.curveOffset) > 0.01) {
          _v3.crossVectors(_dir, _up);
          if (_v3.lengthSq() < 0.001) _v3.set(1, 0, 0);
          _v3.normalize().multiplyScalar(rec.edge.curveOffset);
          _mid.add(_v3);
        }

        const curve = new THREE.QuadraticBezierCurve3(p0.clone(), _mid.clone(), p2.clone());
        const pts = curve.getPoints(16);
        rec.line.geometry.setFromPoints(pts);

        const arrowT = Math.max(0.55, 1 - (dstRec.node.radius + 0.55) / len);
        const arrowPos = curve.getPoint(arrowT);
        const tangent = curve.getTangent(arrowT).normalize();
        rec.arrow.position.copy(arrowPos);
        rec.arrow.quaternion.setFromUnitVectors(_up, tangent);

        const midPos = curve.getPoint(0.5);
        rec.hitMesh.position.copy(midPos);
        if (rec.labelSprite) {
          rec.labelSprite.position.set(midPos.x, midPos.y + 0.72, midPos.z);
        }
        if (rec.pulseMesh) {
          const pt = (pulseTime * 0.45) % 1;
          rec.pulseMesh.position.copy(curve.getPoint(pt));
        }
      }

      function requestRender() {
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          renderDirty = false;
          const now = performance.now();
          const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000));
          lastTime = now;

          let needsContinue = false;

          if (cameraGoal) {
            const lambda = 7.5;
            camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoal.pos.x, lambda, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoal.pos.y, lambda, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoal.pos.z, lambda, dt);
            controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraGoal.target.x, lambda, dt);
            controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraGoal.target.y, lambda, dt);
            controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraGoal.target.z, lambda, dt);

            const distPos = camera.position.distanceTo(cameraGoal.pos);
            const distTarget = controls.target.distanceTo(cameraGoal.target);
            if (distPos < 0.08 && distTarget < 0.08) {
              camera.position.copy(cameraGoal.pos);
              controls.target.copy(cameraGoal.target);
              cameraGoal = null;
            } else {
              needsContinue = true;
            }
          }

          if (!isSoftwareGl && propsRef.current.autoRotate) {
            controls.autoRotate = true;
            controls.autoRotateSpeed = 0.85;
            pulseTime += dt;
            for (const rec of edgeRecords) {
              if (rec.pulseMesh && rec.pulseMesh.visible) {
                updateEdgeGeometry(rec);
              }
            }
            needsContinue = true;
          } else {
            controls.autoRotate = false;
          }

          controls.update();
          renderer.render(scene, camera);

          if (typeof window !== 'undefined') {
            (window as unknown as Record<string, unknown>).__KV_GRAPH_3D_DEBUG__ = {
              nodeCount: nodeRecords.size,
              edgeCount: edgeRecords.length,
              isSoftwareGl,
              selectedNodeId: propsRef.current.selectedNodeId,
              cameraPosition: camera.position.toArray().map((v) => Number(v.toFixed(2))),
            };
          }

          const done = () => {
            renderBusy = false;
            if (renderDirty || needsContinue) {
              requestRender();
            }
          };

          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      }

      function clearGraphObjects() {
        while (graphGroup.children.length > 0) {
          graphGroup.remove(graphGroup.children[0]);
        }
        nodeRecords.clear();
        edgeRecords.length = 0;
        hitTargets = [];
        for (const m of disposableMaterials) m.dispose();
        for (const g of disposableGeometries) g.dispose();
        for (const t of disposableTextures) t.dispose();
        disposableMaterials.length = 0;
        disposableGeometries.length = 0;
        disposableTextures.length = 0;
      }

      function applyVisualState() {
        const {
          selectedNodeId: selNode,
          selectedEdgeId: selEdge,
          highlightedNodeIds,
          highlightedEdgeIds,
          showLabels: labelsVisible,
        } = propsRef.current;

        const connectedNodes = new Set<string>();
        if (selNode) {
          connectedNodes.add(selNode);
          for (const er of edgeRecords) {
            if (er.edge.source === selNode || er.edge.target === selNode) {
              connectedNodes.add(er.edge.source);
              connectedNodes.add(er.edge.target);
            }
          }
        }
        if (selEdge) {
          const matched = edgeRecords.find((er) => er.edge.id === selEdge);
          if (matched) {
            connectedNodes.add(matched.edge.source);
            connectedNodes.add(matched.edge.target);
          }
        }
        if (highlightedNodeIds) {
          for (const id of highlightedNodeIds) connectedNodes.add(id);
        }

        const hasFocus = Boolean(selNode || selEdge || (highlightedNodeIds && highlightedNodeIds.size > 0));
        let topHubIds: Set<string> | null = null;
        if (!hasFocus && nodeRecords.size > 26) {
          const sorted = Array.from(nodeRecords.values())
            .sort((a, b) => b.node.degree - a.node.degree)
            .slice(0, 26);
          topHubIds = new Set(sorted.map((r) => r.node.id));
        }

        for (const [id, rec] of nodeRecords) {
          const isSelected = id === selNode;
          const isHighlighted = highlightedNodeIds?.has(id) || false;
          const isActive = !hasFocus || connectedNodes.has(id);

          const coreMat = rec.coreMesh.material as THREE.MeshPhysicalMaterial;
          const ringMat = rec.ringMesh.material as THREE.MeshStandardMaterial;
          const haloMat = rec.haloMesh.material as THREE.MeshBasicMaterial;

          coreMat.opacity = isActive ? 1 : 0.24;
          coreMat.transparent = !isActive;
          coreMat.emissiveIntensity = isSelected ? 0.55 : isHighlighted ? 0.42 : 0.16;

          ringMat.opacity = isActive ? 0.92 : 0.2;
          ringMat.transparent = !isActive;

          rec.haloMesh.visible = isSelected || isHighlighted;
          haloMat.color.set(isSelected ? '#7C83E8' : '#2ECC71');

          const showHubLabel = !topHubIds || topHubIds.has(id);
          rec.labelSprite.visible =
            labelsVisible && (isSelected || isHighlighted || (hasFocus && isActive) || (!hasFocus && showHubLabel));
          (rec.labelSprite.material as THREE.SpriteMaterial).opacity = isSelected
            ? 1
            : isActive
              ? 0.92
              : 0.2;
        }

        for (const rec of edgeRecords) {
          const isSelEdge = rec.edge.id === selEdge;
          const isConnectedToSelNode =
            selNode !== null && (rec.edge.source === selNode || rec.edge.target === selNode);
          const isHighlightedEdge = highlightedEdgeIds?.has(rec.edge.id) || false;
          const isActive = !hasFocus || isSelEdge || isConnectedToSelNode || isHighlightedEdge;

          const lineMat = rec.line.material as THREE.LineBasicMaterial;
          const arrowMat = rec.arrow.material as THREE.MeshBasicMaterial;
          lineMat.opacity = isSelEdge || isConnectedToSelNode || isHighlightedEdge ? 0.96 : isActive ? 0.65 : 0.12;
          arrowMat.opacity = lineMat.opacity;

          if (rec.labelSprite) {
            rec.labelSprite.visible =
              labelsVisible &&
              (isSelEdge || isConnectedToSelNode || isHighlightedEdge || edgeRecords.length <= 24);
          }
          if (rec.pulseMesh) {
            rec.pulseMesh.visible = !isSoftwareGl && rec.edge.origin === 'inferred' && isActive;
          }
        }

        requestRender();
      }

      function rebuildGraph(nextNodes: Graph3DNode[], nextEdges: Graph3DEdge[]) {
        clearGraphObjects();

        for (const node of nextNodes) {
          const group = new THREE.Group();
          group.position.set(node.x, node.y, node.z);

          const baseColor = new THREE.Color(node.color);
          const coreMat = isSoftwareGl
            ? new THREE.MeshStandardMaterial({
                color: baseColor,
                emissive: baseColor,
                emissiveIntensity: 0.24,
                roughness: 0.34,
                metalness: 0.16,
              })
            : new THREE.MeshPhysicalMaterial({
                color: baseColor,
                emissive: baseColor,
                emissiveIntensity: 0.18,
                roughness: 0.25,
                metalness: 0.22,
                clearcoat: 0.48,
                clearcoatRoughness: 0.18,
              });
          disposableMaterials.push(coreMat);

          const coreMesh = new THREE.Mesh(sharedSphereGeo, coreMat);
          coreMesh.scale.setScalar(node.radius);

          const ringMat = new THREE.MeshStandardMaterial({
            color: node.inferred_count > 0 ? '#2ECC71' : '#E4E4E7',
            roughness: 0.28,
            metalness: 0.85,
          });
          disposableMaterials.push(ringMat);

          const ringMesh = new THREE.Mesh(sharedRingGeo, ringMat);
          ringMesh.scale.setScalar(node.radius);
          ringMesh.rotation.set(Math.PI * 0.34, (node.label.length % 5) * 0.35, 0.25);

          const haloMat = new THREE.MeshBasicMaterial({
            color: '#7C83E8',
            transparent: true,
            opacity: 0.88,
          });
          disposableMaterials.push(haloMat);

          const haloMesh = new THREE.Mesh(sharedHaloGeo, haloMat);
          haloMesh.scale.setScalar(node.radius);
          haloMesh.rotation.x = Math.PI / 2;
          haloMesh.visible = false;

          const hitMesh = new THREE.Mesh(sharedHitGeo, invisibleMat);
          hitMesh.scale.setScalar(node.radius);
          hitMesh.userData = { kind: 'node', nodeId: node.id };

          const labelSprite = createTextSprite(node.label, node.color, maxAnisotropy, false);
          labelSprite.position.set(0, node.radius + 1.15, 0);
          const spMat = labelSprite.material as THREE.SpriteMaterial;
          disposableMaterials.push(spMat);
          if (spMat.map) disposableTextures.push(spMat.map);

          group.add(coreMesh, ringMesh, haloMesh, hitMesh, labelSprite);
          graphGroup.add(group);
          hitTargets.push(hitMesh);

          nodeRecords.set(node.id, {
            node,
            group,
            coreMesh,
            ringMesh,
            haloMesh,
            hitMesh,
            labelSprite,
            position: group.position,
          });
        }

        for (const edge of nextEdges) {
          if (!nodeRecords.has(edge.source) || !nodeRecords.has(edge.target)) continue;

          const edgeColor = edge.origin === 'inferred' ? '#2ECC71' : '#7C83E8';
          const lineGeo = new THREE.BufferGeometry();
          disposableGeometries.push(lineGeo);

          const lineMat = new THREE.LineBasicMaterial({
            color: edgeColor,
            transparent: true,
            opacity: 0.72,
          });
          disposableMaterials.push(lineMat);

          const line = new THREE.Line(lineGeo, lineMat);

          const arrowMat = new THREE.MeshBasicMaterial({
            color: edgeColor,
            transparent: true,
            opacity: 0.88,
          });
          disposableMaterials.push(arrowMat);

          const arrow = new THREE.Mesh(sharedArrowGeo, arrowMat);

          const hitMesh = new THREE.Mesh(sharedEdgeHitGeo, invisibleMat);
          hitMesh.userData = { kind: 'edge', edgeId: edge.id };

          let labelSprite: THREE.Sprite | null = null;
          if (nextEdges.length <= 90) {
            labelSprite = createTextSprite(edge.predicate, edgeColor, maxAnisotropy, true);
            const spMat = labelSprite.material as THREE.SpriteMaterial;
            disposableMaterials.push(spMat);
            if (spMat.map) disposableTextures.push(spMat.map);
            graphGroup.add(labelSprite);
          }

          let pulseMesh: THREE.Mesh | null = null;
          if (!isSoftwareGl && edge.origin === 'inferred') {
            const pulseMat = new THREE.MeshBasicMaterial({ color: '#34D399' });
            disposableMaterials.push(pulseMat);
            pulseMesh = new THREE.Mesh(sharedPulseGeo, pulseMat);
            graphGroup.add(pulseMesh);
          }

          graphGroup.add(line, arrow, hitMesh);
          hitTargets.push(hitMesh);

          const rec: EdgeVisualRecord = {
            edge,
            line,
            arrow,
            hitMesh,
            labelSprite,
            pulseMesh,
          };
          updateEdgeGeometry(rec);
          edgeRecords.push(rec);
        }

        applyVisualState();
      }

      function setCameraGoalOrSnap(pos: THREE.Vector3, target: THREE.Vector3) {
        if (isSoftwareGl) {
          cameraGoal = null;
          camera.position.copy(pos);
          controls.target.copy(target);
          controls.update();
          requestRender();
          return;
        }
        cameraGoal = { pos, target };
        requestRender();
      }

      function focusNode(nodeId: string) {
        const rec = nodeRecords.get(nodeId);
        if (!rec) return;
        const target = rec.position.clone();
        _v1.subVectors(camera.position, controls.target);
        if (_v1.lengthSq() < 1) _v1.set(0, 12, 30);
        _v1.normalize().multiplyScalar(32);
        const pos = target.clone().add(_v1);
        pos.y = Math.max(pos.y, target.y + 6);
        setCameraGoalOrSnap(pos, target);
      }

      function resetCamera() {
        setCameraGoalOrSnap(new THREE.Vector3(0, 24, 62), new THREE.Vector3(0, 0, 0));
      }

      function zoomBy(factor: number) {
        _v1.subVectors(camera.position, controls.target);
        const dist = _v1.length() * factor;
        const clamped = THREE.MathUtils.clamp(dist, controls.minDistance, controls.maxDistance);
        _v1.normalize().multiplyScalar(clamped);
        setCameraGoalOrSnap(controls.target.clone().add(_v1), controls.target.clone());
      }

      sceneApiRef.current = {
        rebuildGraph,
        applyVisualState,
        resetCamera,
        zoomBy,
        focusNode,
        setAutoRotate: () => requestRender(),
      };

      // Interaction (Raycasting + OrbitControls + Optional Node Dragging)
      const raycaster = new THREE.Raycaster();
      let pointerDownPos = { x: 0, y: 0 };
      let draggingNodeRec: NodeVisualRecord | null = null;
      let lastHoverCheck = 0;

      const updatePointer = (e: PointerEvent) => {
        const rect = renderer.domElement.getBoundingClientRect();
        _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      };

      const onPointerDown = (e: PointerEvent) => {
        pointerDownPos = { x: e.clientX, y: e.clientY };
        cameraGoal = null;
        if (propsRef.current.dragNodesEnabled || e.shiftKey) {
          updatePointer(e);
          raycaster.setFromCamera(_pointer, camera);
          const hits = raycaster.intersectObjects(hitTargets, false);
          const nodeHit = hits.find((h) => h.object.userData.kind === 'node');
          if (nodeHit) {
            const rec = nodeRecords.get(nodeHit.object.userData.nodeId);
            if (rec) {
              draggingNodeRec = rec;
              controls.enabled = false;
              camera.getWorldDirection(_v2).negate();
              _plane.setFromNormalAndCoplanarPoint(_v2, rec.position);
              renderer.domElement.style.cursor = 'grabbing';
            }
          }
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (draggingNodeRec) {
          updatePointer(e);
          raycaster.setFromCamera(_pointer, camera);
          if (raycaster.ray.intersectPlane(_plane, _rayHit)) {
            draggingNodeRec.position.copy(_rayHit);
            for (const er of edgeRecords) {
              if (
                er.edge.source === draggingNodeRec.node.id ||
                er.edge.target === draggingNodeRec.node.id
              ) {
                updateEdgeGeometry(er);
              }
            }
            requestRender();
          }
          return;
        }

        const now = performance.now();
        if (now - lastHoverCheck < 55) return;
        lastHoverCheck = now;
        updatePointer(e);
        raycaster.setFromCamera(_pointer, camera);
        const hits = raycaster.intersectObjects(hitTargets, false);
        renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
      };

      const onPointerUp = (e: PointerEvent) => {
        if (draggingNodeRec) {
          draggingNodeRec = null;
          controls.enabled = true;
          renderer.domElement.style.cursor = 'grab';
        }

        const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
        if (moveDist > 6) return;

        updatePointer(e);
        raycaster.setFromCamera(_pointer, camera);
        const hits = raycaster.intersectObjects(hitTargets, false);
        if (hits.length === 0) {
          callbacksRef.current.onSelectNode(null);
          callbacksRef.current.onSelectEdge(null);
          return;
        }

        const first = hits[0].object.userData;
        if (first.kind === 'node') {
          callbacksRef.current.onSelectEdge(null);
          callbacksRef.current.onSelectNode(first.nodeId);
          focusNode(first.nodeId);
        } else if (first.kind === 'edge') {
          callbacksRef.current.onSelectNode(null);
          callbacksRef.current.onSelectEdge(first.edgeId);
        }
      };

      const onControlsStart = () => {
        cameraGoal = null;
      };
      const onControlsChange = () => {
        requestRender();
      };

      controls.addEventListener('start', onControlsStart);
      controls.addEventListener('change', onControlsChange);
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);

      const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(280, Math.floor(entry.contentRect.width));
          const h = Math.max(280, Math.floor(entry.contentRect.height));
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          requestRender();
        }
      });
      resizeObserver.observe(container);

      const onContextLost = (ev: Event) => {
        ev.preventDefault();
        setWebglError('WebGL context lost. Switch to Tree or Explorer mode or reload.');
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);

      // Initial graph build
      rebuildGraph(nodes, edges);
      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      requestRender();

      return () => {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        controls.removeEventListener('start', onControlsStart);
        controls.removeEventListener('change', onControlsChange);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);

        clearGraphObjects();
        sharedSphereGeo.dispose();
        sharedRingGeo.dispose();
        sharedHaloGeo.dispose();
        sharedHitGeo.dispose();
        sharedArrowGeo.dispose();
        sharedEdgeHitGeo.dispose();
        sharedPulseGeo.dispose();
        invisibleMat.dispose();
        floorGeo.dispose();
        floorMat.dispose();
        floorTex.dispose();
        envRT?.dispose();
        controls.dispose();
        renderer.dispose();
        sceneApiRef.current = null;
      };
      // Mount once; incremental updates flow through sceneApiRef
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      sceneApiRef.current?.rebuildGraph(nodes, edges);
    }, [nodes, edges]);

    useEffect(() => {
      sceneApiRef.current?.applyVisualState();
    }, [selectedNodeId, selectedEdgeId, highlightedNodeIds, highlightedEdgeIds, showLabels]);

    useEffect(() => {
      sceneApiRef.current?.setAutoRotate(autoRotate);
    }, [autoRotate]);

    if (webglError) {
      return (
        <div
          data-testid="graph-3d-fallback"
          className="flex h-full w-full flex-col items-center justify-center rounded-xl border border-[#303A70] bg-[#101014] p-8 text-center"
        >
          <p className="font-display text-sm font-semibold text-[#F0F2FF]">
            3D WebGL viewport unavailable in this browser session
          </p>
          <p className="mt-1.5 max-w-md text-xs text-[#AEB4D4]">
            {webglError} Switch to Hierarchical Tree View or Relationship Explorer above to inspect every entity and inferred chain.
          </p>
        </div>
      );
    }

    return (
      <div
        ref={mountRef}
        data-testid="graph-3d-canvas"
        className="h-full w-full overflow-hidden rounded-xl bg-[#11152F]"
      />
    );
  },
);
