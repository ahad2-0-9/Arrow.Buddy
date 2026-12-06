// Bundled once into vendor/three.js (only the parts the 3D heads need), so the overlay runs offline.
export {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, BufferGeometry, BufferAttribute,
  MeshStandardMaterial, MeshBasicMaterial, HemisphereLight, DirectionalLight, CylinderGeometry,
  CanvasTexture, SRGBColorSpace, DoubleSide, Color, ShaderMaterial, Vector3,
  PMREMGenerator, EquirectangularReflectionMapping, ConeGeometry, BackSide, FrontSide,
  // the 3D snip reveals (reveal3d.js)
  SphereGeometry, IcosahedronGeometry, MeshPhysicalMaterial, Points, PointsMaterial, AdditiveBlending,
  ACESFilmicToneMapping, AmbientLight, PointLight, PlaneGeometry, Quaternion, Euler, MathUtils, NormalBlending, TorusGeometry, BoxGeometry,
} from 'three'
