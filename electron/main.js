/**
 * Vara - Self-hosted whiteboard launcher.
 * Starts the backend server (which serves the built UI), then opens
 * the user's default browser. Sits in the system tray for management.
 * NOT a browser window - the user uses their own browser of choice.
 */
const { app, shell, Menu, Tray, dialog, nativeImage } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');

const BACKEND_PORT = 3001;
const APP_URL = `http://localhost:${BACKEND_PORT}`;

let backendProcess = null;
let tray = null;

// ── Logging ───────────────────────────────────────────────────────────────────
const logFile = path.join(app.getPath('userData'), 'vara-debug.log');
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try { fs.appendFileSync(logFile, line); } catch {}
}

// ── Single-instance lock ──────────────────────────────────────────────────────
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  log('Second instance detected - quitting');
  app.quit();
}

function getIconPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'icon.png');
  }
  return path.join(__dirname, '..', 'icon.png');
}

function startBackend() {
  return new Promise((resolve, reject) => {
    const resourcesDir = app.isPackaged
      ? process.resourcesPath
      : path.join(__dirname, '..', 'resources');

    const serverPath = path.join(resourcesDir, 'server.mjs');
    const distWhiteboard = path.join(resourcesDir, 'whiteboard-dist');

    log(`Server: ${serverPath} (exists: ${fs.existsSync(serverPath)})`);
    log(`Static: ${distWhiteboard} (exists: ${fs.existsSync(distWhiteboard)})`);

    backendProcess = spawn(process.execPath, ['--experimental-vm-modules', serverPath], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        PORT: String(BACKEND_PORT),
        NODE_ENV: 'production',
        VARA_STATIC_DIR: distWhiteboard,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd: resourcesDir,
    });

    log(`Spawned PID: ${backendProcess.pid}`);

    let started = false;
    backendProcess.stdout.on('data', (data) => {
      const msg = data.toString();
      log(`[srv] ${msg.trim()}`);
      if (!started && (msg.includes('Vara') || msg.includes('listening') || msg.includes('REST API'))) {
        started = true;
        resolve();
      }
    });
    backendProcess.stderr.on('data', (data) => {
      log(`[srv-err] ${data.toString().trim()}`);
    });
    backendProcess.on('error', (err) => {
      log(`[srv-error] ${err.message}`);
      if (!started) reject(err);
    });
    backendProcess.on('exit', (code, signal) => {
      log(`[srv-exit] code=${code} signal=${signal}`);
      if (!started) reject(new Error(`Server exited with code ${code}`));
      backendProcess = null;
    });

    // Fallback: poll /health every 500ms
    const poll = setInterval(() => {
      if (started) { clearInterval(poll); return; }
      http.get(`${APP_URL}/health`, (res) => {
        if (res.statusCode === 200 && !started) {
          started = true;
          clearInterval(poll);
          log('Server ready via health poll');
          resolve();
        }
      }).on('error', () => {});
    }, 500);

    // Hard timeout - open browser anyway after 10s
    setTimeout(() => {
      clearInterval(poll);
      if (!started) {
        started = true;
        log('Server detection timed out - proceeding');
        resolve();
      }
    }, 10000);
  });
}

function createTray() {
  const iconPath = getIconPath();
  let icon;
  try {
    icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  } catch {
    icon = nativeImage.createEmpty();
  }
  tray = new Tray(icon);

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Open in Browser', click: () => shell.openExternal(APP_URL) },
    { type: 'separator' },
    { label: `MCP: ${APP_URL}/mcp`, enabled: false },
    { label: `API: ${APP_URL}/api`, enabled: false },
    { type: 'separator' },
    { label: 'Quit Vara', click: () => app.quit() },
  ]);

  tray.setToolTip('Vara - Agent-powered Whiteboard');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => shell.openExternal(APP_URL));
}

// ── App lifecycle ─────────────────────────────────────────────────────────────

// Hide dock icon on macOS (we're a tray-only app)
if (process.platform === 'darwin') {
  app.dock?.hide();
}

app.on('second-instance', () => {
  shell.openExternal(APP_URL);
});

app.whenReady().then(async () => {
  log(`App ready - packaged=${app.isPackaged}, exec=${process.execPath}`);

  try {
    await startBackend();
    log('Backend started');
  } catch (e) {
    log(`Backend FAILED: ${e.message}`);
    dialog.showErrorBox('Vara', `Failed to start server:\n${e.message}`);
    app.quit();
    return;
  }

  createTray();
  log('Opening browser');
  shell.openExternal(APP_URL);
});

// On macOS, keep running even with no windows
app.on('window-all-closed', (e) => e.preventDefault?.());

app.on('before-quit', () => {
  if (backendProcess) {
    backendProcess.kill();
    backendProcess = null;
  }
});
