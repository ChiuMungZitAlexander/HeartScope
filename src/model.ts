/** Quantized geometry shared by the OBJ packer and the WebGL renderer. */
export interface PackedMesh {
  pos: string
  idx: string
  k: string
  rims: string
  ids: number[]
}

export type HeartModel = Record<'wall' | 'cavity' | 'vessels' | 'coronary', PackedMesh>
