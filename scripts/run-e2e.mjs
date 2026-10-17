import { spawn, execSync } from 'child_process';
import { testDesktopAndMobileRegression } from '../tests/e2e/desktop-and-mobile-regression.spec.ts';

const PORT = '5188';
process.env.BASE_URL = `http://localhost:${PORT}`;

async function main() {
  console.log(`🚀 Starting Vite Preview Server on port ${PORT}...`);
  const server = spawn('npx', ['vite', 'preview', '--port', PORT, '--strictPort'], {
    shell: true,
    stdio: 'pipe',
  });

  server.stdout.on('data', (d) => process.stdout.write(d.toString()));
  server.stderr.on('data', (d) => process.stderr.write(d.toString()));

  // Wait 2.5 seconds for preview server
  await new Promise((r) => setTimeout(r, 2500));

  try {
    console.log('🧪 Running Dual-Viewport E2E Tests (1440x900 & 390x664)...');
    await testDesktopAndMobileRegression(process.env.BASE_URL);
    console.log('🎉 Dual-Viewport E2E Tests PASSED successfully!');
  } catch (err) {
    console.error('❌ E2E Test Failure:', err);
    process.exitCode = 1;
  } finally {
    console.log('🛑 Shutting down Vite preview server...');
    if (server.pid) {
      try {
        execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' });
      } catch {}
    }
  }
}

main();
