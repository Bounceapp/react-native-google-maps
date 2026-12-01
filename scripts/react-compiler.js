// Runs the React Compiler over tsc's output in build/, so the published components ship memoized.
// An app's own compiler (Expo's `experiments.reactCompiler`) skips node_modules, so this is the
// only way consumers get it. It fails the build when a component or hook can't be compiled, rather
// than shipping it unmemoized. It also turns JSX into `react/jsx-runtime` calls: tsc keeps JSX
// (`"jsx": "react-native"`) so the compiler sees it, but only Metro would parse it in node_modules,
// not Vite, webpack or Node. Files with neither keep tsc's output byte for byte.
const babel = require('@babel/core');
const fs = require('fs');
const path = require('path');

function jsFiles(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) return jsFiles(file);
      return entry.name.endsWith('.js') ? [file] : [];
    });
}

function compileBuild(dir) {
  let compiled = 0;
  for (const file of jsFiles(dir)) {
    let functions = 0;
    let hasJsx = false;
    const result = babel.transformFileSync(file, {
      babelrc: false,
      configFile: false,
      parserOpts: { plugins: ['jsx'] },
      plugins: [
        [
          require.resolve('babel-plugin-react-compiler'),
          {
            target: '19',
            panicThreshold: 'all_errors',
            logger: {
              logEvent: (_filename, event) => {
                if (event.kind === 'CompileSuccess') functions++;
              },
            },
          },
        ],
        // After the compiler, which must see the JSX. Visitors run in plugin order, so this one
        // sees the JSX before the transform replaces it.
        () => ({
          visitor: {
            'JSXElement|JSXFragment'() {
              hasJsx = true;
            },
          },
        }),
        [require.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'automatic' }],
      ],
      // Reads tsc's map from the sourceMappingURL comment, so the new map still points at src/.
      sourceMaps: true,
    });
    if (functions === 0 && !hasJsx) continue;
    const mapName = `${path.basename(file)}.map`;
    fs.writeFileSync(file, `${result.code}\n//# sourceMappingURL=${mapName}\n`);
    fs.writeFileSync(path.join(path.dirname(file), mapName), JSON.stringify(result.map));
    console.log(`React Compiler: ${path.relative(process.cwd(), file)} (${functions})`);
    compiled += functions;
  }
  if (compiled === 0) throw new Error('React Compiler: nothing compiled in ' + dir);
  // Without the `jsx` parser plugin: fails on JSX left in a published file.
  for (const file of jsFiles(dir)) {
    try {
      babel.parseSync(fs.readFileSync(file, 'utf8'), {
        babelrc: false,
        configFile: false,
        sourceType: 'module',
      });
    } catch (error) {
      throw new Error(`${file} isn't plain JavaScript: ${error.message}`);
    }
  }
}

module.exports = { compileBuild };
