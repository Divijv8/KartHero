// Bundles Three.js and the add-ons we use into public/vendor/three.js.
// Only needed after changing the Three.js version or the list below.
import { build } from 'esbuild';

await build({
  stdin: {
    contents: `
      export * from 'three';
      export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
      export { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
      export { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  minify: true,
  format: 'esm',
  banner: { js: '/*! three.js | MIT License | Copyright Three.js Authors | https://threejs.org/license */' },
  outfile: 'public/vendor/three.js',
});
