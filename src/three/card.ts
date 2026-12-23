import { BufferGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, ShapeGeometry } from 'three';

/** Tarjeta de negocio con NFC, en unidades del modelo del móvil (casi a su escala real) y algo más gruesa, para que se vea el canto. */
export const CARD = { w: 1.3, h: 1.3 * (800 / 1360), thick: 0.022, corner: 0.055 };
/** Lo que flota sobre el suelo: deja sitio a su sombra. */
const LIFT = 0.07;

function outline() {
  const [x, y, r] = [CARD.w / 2, CARD.h / 2, CARD.corner];
  const s = new Shape();
  s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Cara impresa: las UV cubren la tarjeta entera. */
function face(shape: Shape): BufferGeometry {
  const g = new ShapeGeometry(shape, 10);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / CARD.w + 0.5, uv.getY(i) / CARD.h + 0.5);
  return g;
}

/** Tarjeta de pie, apoyada en y = 0, con un material para el anverso y otro para el reverso. */
export function buildCard(front: MeshStandardMaterial, back: MeshStandardMaterial) {
  const shape = outline();
  const print = face(shape);
  const core = new ExtrudeGeometry(shape, { depth: CARD.thick, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -CARD.thick / 2);
  const reverse = new Mesh(print, back);
  reverse.rotation.y = Math.PI;
  const obverse = new Mesh(print, front);
  // Un pelo por fuera del cuerpo, para que no se mezclen.
  obverse.position.z = CARD.thick / 2 + 0.001;
  reverse.position.z = -obverse.position.z;
  const card = new Group();
  card.add(new Mesh(core, new MeshStandardMaterial({ color: 0x1b1b1e, roughness: 0.35 })), obverse, reverse);
  card.position.y = CARD.h / 2 + LIFT;
  return card;
}
