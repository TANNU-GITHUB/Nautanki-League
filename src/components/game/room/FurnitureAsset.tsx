import { useMemo } from 'react';
import { useLoader } from '@react-three/fiber';
import { Box3, Group, Vector3 } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { fixMaterials } from '../../characters/characterModel';

type Props = { path: string; size: [number, number, number]; position?: [number, number, number]; rotation?: number };

/** Loads a supplied FBX and fits it to an exact width, height and depth, resting on the floor. */
export default function FurnitureAsset({ path, size, position = [0, 0, 0], rotation = 0 }: Props) {
  const source = useLoader(FBXLoader, path);
  const model = useMemo(() => {
    const object = clone(source);
    fixMaterials(object);
    const inner = new Group();
    inner.add(object);
    const bounds = new Box3().setFromObject(inner);
    const original = bounds.getSize(new Vector3());
    const center = bounds.getCenter(new Vector3());
    object.position.sub(new Vector3(center.x, bounds.min.y, center.z));
    const outer = new Group();
    outer.add(inner);
    inner.scale.set(size[0] / original.x, size[1] / original.y, size[2] / original.z);
    return outer;
  }, [source, ...size]);
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <primitive object={model} />
    </group>
  );
}
