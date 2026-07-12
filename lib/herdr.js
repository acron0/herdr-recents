import { runCmd } from './exec.js';

export function parseWorkspaceList(stdout) {
  try {
    const d = JSON.parse(stdout);
    const list = d?.result?.workspaces;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function listWorkspaces(exec = runCmd, herdrBin = 'herdr') {
  const res = exec(herdrBin, ['workspace', 'list']);
  if (res.status !== 0) return [];
  return parseWorkspaceList(res.stdout);
}
