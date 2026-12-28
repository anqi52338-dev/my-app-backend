#!/bin/sh
set -eu
# Run from the assembled app root with Node 22.23+ and npm.
mkdir -p vendor/dy-9df0d2c
cd vendor/dy-9df0d2c
base=https://raw.githubusercontent.com/lynxia0507/douyin-mcp-server/9df0d2c0caba73478c0e9c00fa7db25f0f44b76e
curl -fsSL "$base/mcp-server/douyin-interactions.ts" -o interactions.ts
echo '46bb86a426fe22bda04ef0db98218bac449bc7e2681a6d698aa628c1e6ee23cf  interactions.ts' | sha256sum -c -
curl -fsSL "$base/LICENSE" -o LICENSE
npm install --ignore-scripts --no-audit --no-fund puppeteer-core@25.16.0 typescript@5.9.3
node --input-type=module <<'NODE'
import ts from 'typescript';
import fs from 'node:fs';
fs.writeFileSync('interactions.mjs',ts.transpile(fs.readFileSync('interactions.ts','utf8').replace("from 'puppeteer'","from 'puppeteer-core'"),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}));
NODE
