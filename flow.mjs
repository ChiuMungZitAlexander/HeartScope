// Anatomical coordinates use the oblique frame of the parent heart rig.
// Inspecting the FJ2422–25 cavities, valve leaflets and vessel roots in that
// frame sets the annulus centers. The leaflet surfaces themselves are schematic.
export function makeFlow(THREE, root, point) {
  const {Vector3, Group, BufferGeometry, BufferAttribute, Mesh, ShaderMaterial,
         DoubleSide, CatmullRomCurve3, Matrix4} = THREE;
  const valves = new Group();
  valves.name = '瓣膜';
  root.add(valves);
  // Free edges meet on a Y (three cusps) or a line (two leaflets).
  // Commissures stay attached. Opening rolls each cusp toward the rim and
  // moves its free edge downstream. Local +Z always points with the flow.
  function valve(name, n, out, right, rx, ry, rotation) {
    const closed = [], opened = [], uv = [], index = [];
    const slices = 48, rows = 15;
    for (let l=0; l<n; l++) {
      const center = rotation + 2*Math.PI*l/n;
      for (let j=0; j<=slices; j++) {
        const u = j*2/slices - 1;
        const angle = center + Math.PI*u/n;
        const seam = center + Math.PI*Math.sign(u)/n;
        const x = Math.cos(angle), y = Math.sin(angle);
        const m = Math.pow(Math.abs(u), 1.2);
        const f = Math.max(0, 1-u*u);
        for (let k=0; k<=rows; k++) {
          const v = k/rows;
          const a = closed.length/3;
          const bow = Math.sin(v*Math.PI)*f;
          const base = out ? .27*u*u : -.075*Math.cos(2*angle)+.075*u*u;
          const tip = out ? .41-.14*m : .09*(1-m)+(.075-.075*Math.cos(2*seam))*m;
          const bulge = out ? -.32 : -.17;
          closed.push(
            x*(1-v)+Math.cos(seam)*m*v,
            y*(1-v)+Math.sin(seam)*m*v,
            base*(1-v)+tip*v+bulge*bow
          );
          const ro = 1-(out ? .23 : .38)*v*f - .085*bow;
          opened.push(ro*x, ro*y, base+v*(out ? .89 : .8)*f-.08*bow);
          uv.push(j/slices,v);
          if (j<slices && k<rows) {
            const b = a+rows+1;
            index.push(a,b,b+1,a,b+1,a+1);
          }
        }
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(closed),3));
    geo.setAttribute('opened', new BufferAttribute(new Float32Array(opened),3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv),2));
    geo.setIndex(index);
    const mat = new ShaderMaterial({
      transparent:true, side:DoubleSide, forceSinglePass:true,
      depthWrite:false, toneMapped:false,
      uniforms:{aperture:{value:0}, cool:{value:right?1:0}},
      vertexShader:`
        attribute vec3 opened;
        uniform float aperture;
        varying vec2 leaf;
        varying vec3 eye;
        void main(){
          vec4 p = modelViewMatrix * vec4(mix(position,opened,aperture),1.);
          eye=p.xyz;
          leaf=uv;
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        varying vec2 leaf;
        varying vec3 eye;
        uniform float cool;
        void main(){
          vec3 n=normalize(cross(dFdx(eye),dFdy(eye)));
          vec3 dark=mix(vec3(.50,.235,.31),vec3(.165,.36,.49),cool);
          vec3 pale=mix(vec3(1.,.85,.85),vec3(.77,.93,1.),cool);
          float diffuse=abs(dot(n,vec3(-.39,.57,.72)));
          float sheen=pow(abs(dot(n,vec3(-.25,.36,.89))),11.);
          float fold=sin(3.14159*leaf.x);
          float band=clamp(fwidth(leaf.y)*1.1,.042,.19);
          float edge=1.-smoothstep(.0,band,min(leaf.y,1.-leaf.y));
          vec3 tint=mix(dark,pale,.16+.34*diffuse+.15*fold+.19*sheen);
          tint=mix(tint,pale,.94*edge);
          gl_FragColor=vec4(tint,.72+.21*edge);
        }`
    });
    const mesh = new Mesh(geo,mat);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.renderOrder = 41;
    valves.add(mesh);
    return {mesh,rx,ry};
  }

  // Fourth coordinate identifies a deformation field. The inlet and outlet
  // paths belong to the same cycle state as the myocardial displacement.
  const trunk = [
    [594,836,46,1],[562,774,103,1],[558,700,132,1],[580,638,166,1],
    [612,593,203,1],[648,552,244,3],[670,493,283,3],[696,429,285,3],[727,368,262,3]
  ];
  const routes = [
    {name:'三尖瓣',right:true,slot:4,ap:[3,60,50,-.2],count:12,seed:1,spread:37,
     path:[[537,301,55],[512,363,-24],[508,424,-87],[508,480,-92],
      [518,540,-56],[522,600,-8,1],[521,669,24,1],[553,747,34,1],[594,818,49,1],[634,860,51,1]]},
    {name:'二尖瓣',slot:4,ap:[2,59,48,Math.PI/2-.19],count:12,seed:2,spread:37,
     path:[[744,320,-91],[768,367,-82],[797,413,-100],[810,464,-115],
      [815,516,-86],[823,580,-40,2],[837,653,-5,2],[828,737,18,2],[803,805,51,2],[783,862,64,2]]},
    {name:'主动脉瓣',out:true,slot:5,ap:[3,36,35,.38],count:16,seed:3,spread:28,
     path:[[788,862,79,2],[776,765,85,2],[764,688,55,2],[739,615,29,2],[715,554,42,2],
      [688,506,78,3],[655,453,125,3],[623,387,179,3],[612,323,243,3],[634,261,281,3],
      [711,208,295,3],[793,171,262,3],[869,151,206,3],[925,156,138,3]]},
    {name:'肺动脉瓣',out:true,right:true,slot:5,ap:[3,40,38,-.15],count:9,seed:4,spread:26,
     path:[...trunk,[806,322,233,3],[898,308,181,3],[982,315,133,3],[1048,355,94,3]]},
    {out:true,right:true,slot:5,count:8,seed:5,spread:26,pulmonaryRight:true,
     path:[...trunk,[721,308,188,3],[670,259,115,3],[617,221,44,3],[562,189,-21,3],[516,174,-140,3]]}
  ];
  for (const r of routes) {
    if (r.ap) r.valve=valve(r.name,r.ap[0],r.out,r.right,...r.ap.slice(1));
    r.curve = new CatmullRomCurve3(r.path.map(p=>point(...p)),false,'catmullrom',.5);
    // Transport lateral directions parallel to each curve so that the streams
    // stay separated around bends and converge through the moving orifice.
    r.x = r.path.map(()=>new Vector3());
    r.y = r.path.map(()=>new Vector3());
    r.z = r.path.map(()=>new Vector3());
  }
  const orientation = new Matrix4();
  function rig(r,move,s,op) {
    const p = r.curve.points;
    const end=p.length-1, h=r.slot;
    for (let j=0;j<=end;j++) p[j].copy(move(...r.path[j]));
    for (let j=0;j<=end;j++)
      r.z[j].subVectors(p[Math.min(j+1,end)],p[Math.max(j-1,0)]).normalize();
    // Walk from the valve to the distal end, then upstream from the valve.
    for (let j=0;j<=end;j++) {
      const i = h+j <= end ? h+j : end-j;
      const x=r.x[i], z=r.z[i];
      if(i===h) x.set(1,0,0);
      else x.copy(r.x[i<h?i+1:i-1]);
      x.addScaledVector(z,-x.dot(z)).normalize();
      r.y[i].crossVectors(z,x);
    }
    if (r.valve) {
      const {mesh,rx,ry} = r.valve;
      const size=1-s.k*(r.out ? .065 : .12);
      mesh.position.copy(p[h]);
      mesh.quaternion.setFromRotationMatrix(orientation.makeBasis(r.x[h],r.y[h],r.z[h]));
      mesh.scale.set(rx*size,ry*size,ry*size);
      mesh.material.uniforms.aperture.value=op;
    }
  }

  function update(s,move) {
    for(const r of routes) {
      if (r.valve) rig(r,move,s,r.out?s.sl:s.av);
    }
  }
  return {valves,update};
}
