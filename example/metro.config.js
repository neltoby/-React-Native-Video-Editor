const fs = require('node:fs');
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const workspace = path.dirname(__dirname);
const dependencies = fs.realpathSync(path.join(workspace, 'node_modules'));
// Also supports a symlinked dependency store during local library development.
config.watchFolders = [...new Set([...config.watchFolders, workspace, dependencies])];
config.resolver.nodeModulesPaths = [...new Set([...config.resolver.nodeModulesPaths, dependencies])];

module.exports = config;
