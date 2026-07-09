#!/bin/bash
# Vara DMG Builder - Bypasses hermit's directory hijack
VARA_DIR="/Users/gauthamthomas/Desktop/AI Playground/Vara"
NODE="/Users/gauthamthomas/.config/goose/mcp-hermit/cache/pkg/node-24.15.0/bin/node"

# Install dependencies if needed
if [ ! -f "$VARA_DIR/node_modules/.bin/electron-builder" ]; then
  echo "Installing electron-builder..."
  cd "$VARA_DIR" && "$NODE" -e "
    process.chdir('$VARA_DIR');
    const { execSync } = require('child_process');
    execSync('npm install --save-dev electron-builder electron', { stdio: 'inherit', cwd: '$VARA_DIR' });
  "
fi

# Build DMG
echo "Building Vara DMG..."
"$NODE" -e "
  process.chdir('$VARA_DIR');
  const { execSync } = require('child_process');
  execSync('\"$VARA_DIR/node_modules/.bin/electron-builder\" --mac --config electron-builder.yml', { 
    stdio: 'inherit', 
    cwd: '$VARA_DIR',
    env: { ...process.env, HOME: process.env.HOME }
  });
"

echo ""
echo "✅ DMG build complete!"