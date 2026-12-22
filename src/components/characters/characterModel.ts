import { Box3, Group, DoubleSide, type Material, type Mesh, type MeshPhongMaterial, type Object3D, Vector3 } from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';

/** The supplied FBX files export some materials with opacity 0 and linear colours. */
export function fixMaterials(root: Object3D) {
  root.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    ([] as Material[]).concat(mesh.material).forEach((material) => {
      if (material.userData.fixed) return;
      material.userData.fixed = true;
      material.opacity = 1;
      material.transparent = false;
      material.depthWrite = true;
      material.side = DoubleSide;
      (material as MeshPhongMaterial).color?.convertLinearToSRGB();
      (material as MeshPhongMaterial).specular?.setScalar(0);
      material.needsUpdate = true;
    });
  });
}

/** Returns a clone of the given height, feet at y=0 and hips centred on x/z. */
export function prepareCharacter(source: Object3D, height: number) {
  const model = clone(source);
  fixMaterials(model);
  model.updateMatrixWorld(true);
  const size = new Box3().setFromObject(model).getSize(new Vector3());
  model.scale.multiplyScalar(height / (size.y || 1));
  model.updateMatrixWorld(true);
  const minY = new Box3().setFromObject(model).min.y;
  const hips = model.getObjectByName('Hips')?.getWorldPosition(new Vector3()) ?? new Vector3();
  model.position.set(-hips.x, -minY, -hips.z);
  const wrapper = new Group();
  wrapper.add(model);
  return wrapper;
}
