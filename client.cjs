// 只启动标准安装位置的客户端。运行中由桌面客户端自己保存订阅和模式。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync, spawn} = require('node:child_process');
const {setTimeout: sleep} = require('node:timers/promises');

function locations(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === 'darwin') return ['/Applications', path.posix.join(home,'Applications')]
    .map(dir => path.posix.join(dir,'Clash Verge.app','Contents','MacOS','clash-verge'));
  if (platform !== 'win32') return [];
  return [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA,
    env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA,'Programs')].filter(Boolean)
    .map(dir => path.win32.join(dir,'Clash Verge','clash-verge.exe'));
}

function running() {
  const options = {encoding:'utf8', windowsHide:true, timeout:5000, stdio:['ignore','pipe','pipe']};
  if (process.platform === 'darwin') {
    try {
      execFileSync('/usr/bin/pgrep',['-x','-u',String(process.getuid()),'clash-verge'],options);
      return true;
    } catch (error) {
      if (error.status === 1 && !error.stderr?.length) return false;
      throw error;
    }
  }
  const tasklist = path.join(process.env.SystemRoot,'System32','tasklist.exe');
  const output = execFileSync(tasklist,['/FI','IMAGENAME eq clash-verge.exe','/FO','CSV','/NH'],options);
  return /^"clash-verge\.exe",/im.test(output);
}

async function launch(executable) {
  if (process.platform === 'darwin') {
    execFileSync('/usr/bin/open',['-g',path.resolve(executable,'../../..')],{stdio:'ignore', timeout:10000});
  } else {
    const child = spawn(executable,[],{detached:true,stdio:'ignore',windowsHide:true,cwd:path.dirname(executable)});
    await new Promise((resolve,reject) => child.once('spawn',resolve).once('error',reject));
    child.unref();
  }
}

async function waitForCore(connect) {
  const until = Date.now() + 30000;
  do {
    try {
      const call = connect();
      const config = await call('/configs');
      if (config.mode?.toLowerCase() === 'rule') return call;
    } catch { /* 客户端启动过程中本地接口尚未就绪。 */ }
    await sleep(500);
  } while (Date.now() < until);
  throw new Error('core unavailable');
}

module.exports = {locations, running, launch, waitForCore};
