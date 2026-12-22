const { spawn } = require('node:child_process');
const { dirname, resolve } = require('node:path');
const { createInterface } = require('node:readline');
const { setTimeout: wait } = require('node:timers/promises');

const builderPackage = require.resolve('electron-builder/package.json');
const cli = resolve(
  dirname(builderPackage),
  require(builderPackage).bin['electron-builder'],
);
const busyExecutable =
  /EBUSY: resource busy or locked, open '[^\r\n]*[\\/]win-unpacked[\\/][^\\/\r\n]+\.exe'/i;

function runBuilder(args) {
  return new Promise((resolveResult, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      stdio: ['inherit', 'pipe', 'pipe'],
    });
    let busy = false;

    for (const [source, destination] of [
      [child.stdout, process.stdout],
      [child.stderr, process.stderr],
    ]) {
      source.pipe(destination, { end: false });
      createInterface({ input: source }).on('line', (line) => {
        if (busyExecutable.test(line)) {
          busy = true;
        }
      });
    }

    child.once('error', reject);
    child.once('close', (code, signal) =>
      resolveResult({ code, signal, busy }),
    );
  });
}

async function packageWindows(args) {
  // Resource editing can see a temporary Windows sharing lock before any target starts.
  for (const delayMs of [1000, 3000]) {
    const result = await runBuilder(args);
    if (
      process.platform !== 'win32' ||
      result.code === 0 ||
      result.signal ||
      !result.busy
    ) {
      return result.code ?? 1;
    }
    console.warn(`Windows executable is busy. Retrying in ${delayMs} ms.`);
    await wait(delayMs);
  }

  return (await runBuilder(args)).code ?? 1;
}

packageWindows(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
