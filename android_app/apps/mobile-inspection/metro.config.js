const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

// Allow Metro to resolve and watch the `@brakewise/shared` workspace package,
// which bun installs as a symlink into node_modules.
config.watchFolders = [workspaceRoot];
config.resolver = {
  ...config.resolver,
  assetExts: config.resolver.assetExts.filter((ext) => ext !== "svg"),
  // Bun stores transitive packages under the workspace-level .bun directory.
  // Pin Babel's runtime so Gradle's release bundler never loses it while
  // resolving dependencies from their physical (rather than symlinked) paths.
  extraNodeModules: {
    ...config.resolver.extraNodeModules,
    "@babel/runtime": path.dirname(
      require.resolve("@babel/runtime/package.json")
    ),
  },
  sourceExts: [...config.resolver.sourceExts, "svg"],
  nodeModulesPaths: [
    path.resolve(projectRoot, "node_modules"),
    path.resolve(workspaceRoot, "node_modules"),
  ],
};

config.transformer = {
  ...config.transformer,
  babelTransformerPath: require.resolve("react-native-svg-transformer"),
};

module.exports = withNativeWind(config, { input: "./global.css" });
