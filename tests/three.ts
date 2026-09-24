import assert from 'node:assert/strict'
import * as T from 'three'

export const point = (x: number, y: number, z: number) => new T.Vector3(x - 700, 550 - y, z)

export function assertShaderMesh(
  object: T.Object3D | undefined,
): asserts object is T.Mesh<T.BufferGeometry, T.ShaderMaterial> {
  assert(object instanceof T.Mesh)
  assert(object.geometry instanceof T.BufferGeometry)
  assert(object.material instanceof T.ShaderMaterial)
}
