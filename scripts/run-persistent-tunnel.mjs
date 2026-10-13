import { spawn, execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const projectDir = 'C:\\Users\\pande\\Documents\\antigravity\\zealous-hubble';
const logPath = path.join(projectDir, 'tunnel.log');
const urlPath = path.join(projectDir, 'tunnel-url.txt');
const desktopUrlPath = 'C:\\Users\\pande\\Desktop\\Recall Flashcards.url';
const cloudflaredExe = 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe';

function isPortListening(port) {
  try {
    const out = execSync(`netstat -ano | findstr :${port} | findstr LISTENING`, { encoding: 'utf8' });
    return out.trim().length > 0;
  } catch {
    return false;
  }
}

function isCloudflaredRunning() {
  try {
    const out = execSync(`tasklist /fi "imagename eq cloudflared.exe"`, { encoding: 'utf8' });
    return out.includes('cloudflared.exe');
  } catch {
    return false;
  }
}

async function main() {
  // 1. Ensure Vite is running
  if (!isPortListening(5173)) {
    console.log('Starting Vite server in background...');
    const vite = spawn('cmd.exe', ['/c', 'npm.cmd run dev'], {
      cwd: projectDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    vite.unref();

    // wait for port 5173 to listen
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (isPortListening(5173)) break;
    }
  }

  // 2. Ensure cloudflared is running
  if (!isCloudflaredRunning()) {
    console.log('Starting Cloudflare Tunnel in background...');
    if (fs.existsSync(logPath)) {
      try { fs.unlinkSync(logPath); } catch {}
    }

    const cf = spawn(cloudflaredExe, ['tunnel', '--url', 'http://127.0.0.1:5173', '--logfile', logPath], {
      cwd: projectDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    cf.unref();

    // Wait for tunnel URL in log
    let activeUrl = null;
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (fs.existsSync(logPath)) {
        const text = fs.readFileSync(logPath, 'utf8');
        const match = text.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/);
        if (match) {
          activeUrl = match[0];
          break;
        }
      }
    }

    if (activeUrl) {
      fs.writeFileSync(urlPath, activeUrl, 'utf8');
      try {
        fs.writeFileSync(desktopUrlPath, `[InternetShortcut]\nURL=${activeUrl}\n`, 'utf8');
      } catch {}
      console.log('Active Tunnel URL:', activeUrl);
    }
  } else {
    let currentUrl = 'Already running';
    if (fs.existsSync(urlPath)) {
      currentUrl = fs.readFileSync(urlPath, 'utf8').trim();
    }
    console.log('Cloudflare tunnel is already running:', currentUrl);
  }
}

main().catch(console.error);
