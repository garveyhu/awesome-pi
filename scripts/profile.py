#!/usr/bin/env python3
"""Install the portable, isolated Claude-style Pi profile. Never patch a global Pi."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

REPO = Path(__file__).resolve().parents[1]
PROFILE = REPO / 'profiles/claude'
MODULES = ('ui/terminal-ux', 'context/workspace-context')
PACKAGES = ('@99percentpeople/pi-background-tasks', 'pi-claude-code-ui',
            '@tintinweb/pi-subagents', '@narumitw/pi-goal', '@narumitw/pi-usage',
            'pi-web-access', 'pi-intercom')
MARKER = 'awesome-pi/claude-v1'


def run(*args, cwd=None, env=None):
    subprocess.run(args, cwd=cwd, env=env, check=True)


def launcher():
    return '''#!/bin/sh
set -eu
base=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
export AWESOME_PI_PROFILE=claude
export PI_CODING_AGENT_DIR="$base/agent" PI_AGENT_HOME="$base/agent"
export PI_SUBAGENT_PI_BINARY="$base/bin/pi"
export PATH="$base/bin:$base/current/runtime/node_modules/.bin:$PATH"
unset PI_FOOTER_LABEL PI_TMUX_KIT PI_DESKTOP_BRIDGE
if [ -f "$base/workspace" ]; then
    export AWESOME_PI_WORKSPACE="$(cat "$base/workspace")"
else
    unset AWESOME_PI_WORKSPACE
fi
exec node "$base/current/runtime/node_modules/@earendil-works/pi-coding-agent/dist/cli.js" "$@"
'''


def link(target, path):
    if path.is_symlink() and os.readlink(path) == str(target):
        return
    if path.is_symlink() or path.exists():
        raise SystemExit(f'Refusing to replace {path}')
    path.symlink_to(target)


def seed(agent, current):
    # User settings and keybindings are never overwritten during upgrades.
    agent.mkdir(exist_ok=True)
    (agent / 'themes').mkdir(exist_ok=True)
    for name in ('keybindings.json', 'subagents.json'):
        if not (agent / name).exists():
            shutil.copyfile(PROFILE / name, agent / name)
    link(current / 'runtime', agent / 'npm')
    link(current / 'awesome-pi/profiles/claude/claude-gray.json',agent / 'themes/claude-gray.json')
    settings = agent / 'settings.json'
    if not settings.exists():
        config = json.loads((PROFILE / 'settings.json').read_text())
        config['extensions'] = [str(current / 'awesome-pi/extensions' / m / 'index.ts') for m in MODULES]
        config['extensions'].append(str(current / 'awesome-pi/profiles/claude/paste.ts'))
        config['packages'] = [str(current / 'runtime/node_modules' / name) for name in PACKAGES]
        settings.write_text(json.dumps(config, ensure_ascii=False, indent=2)+'\n')


def verify(version, agent, workspace=None):
    run(sys.executable, '-B', version / 'awesome-pi/extensions/ui/terminal-ux/patch-pi-extensions.py', '--check')
    env = dict(os.environ, PI_CODING_AGENT_DIR=str(agent), PI_AGENT_HOME=str(agent),
               PI_OFFLINE='1', AWESOME_PI_PROFILE='claude')
    env.pop('AWESOME_PI_WORKSPACE',None)
    if workspace:
        env['AWESOME_PI_WORKSPACE'] = str(workspace)
    run('node', version / 'awesome-pi/profiles/claude/verify.mjs', cwd=version, env=env)


def install(prefix, workspace, offline):
    releases = prefix / 'releases'
    releases.mkdir(exist_ok=True)
    version = Path(tempfile.mkdtemp(prefix='build-',dir=releases))
    current = prefix / 'current'
    if current.exists() and not current.is_symlink():
        raise SystemExit('Unexpected current directory; refusing to overwrite')
    try:
        runtime = version / 'runtime'
        runtime.mkdir()
        for name in ('package.json','package-lock.json'):
            shutil.copyfile(PROFILE / name,runtime / name)
        opts = ['--offline'] if offline else []
        run('npm','ci','--legacy-peer-deps','--ignore-scripts','--no-audit','--no-fund',*opts,cwd=runtime)
        run('npm','rebuild','node-pty','--ignore-scripts=false','--no-audit','--no-fund',*opts,cwd=runtime)
        link('runtime/node_modules',version / 'node_modules')
        ignore = shutil.ignore_patterns('__pycache__','*.pyc','config.json','node_modules','.env','tests','*.test.mjs')
        for rel in [*('extensions/'+m for m in MODULES),'profiles/claude']:
            shutil.copytree(REPO / rel,version / 'awesome-pi' / rel,ignore=ignore)
        run(sys.executable,'-B',version / 'awesome-pi/extensions/ui/terminal-ux/patch-pi-extensions.py')
        with tempfile.TemporaryDirectory(dir=version) as trial:
            seed(Path(trial),version)
            verify(version,Path(trial))
        agent = prefix / 'agent'
        seed(agent,current)
        if workspace:
            link(workspace / '.agents/rules',agent / 'rules')
            (prefix / 'workspace').write_text(str(workspace)+'\n')
        (prefix / 'bin').mkdir(exist_ok=True)
        script = prefix / 'bin/pi'
        script.write_text(launcher())
        script.chmod(0o700)
        switch = prefix / ('.next-'+version.name)
        switch.symlink_to(version.relative_to(prefix))
        switch.replace(current)
    except BaseException:
        if current.resolve()!=version:
            shutil.rmtree(version, ignore_errors=True)
        raise
    print(f'Ready: {script}\nUse /login in this profile. Existing Pi installations are untouched.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['install','doctor'])
    parser.add_argument('--prefix',type=Path,default=Path.home()/'.pi/awesome-pi-local')
    parser.add_argument('--workspace',type=Path,help='Opt into local Markdown recall below this trusted directory')
    parser.add_argument('--offline',action='store_true',help='Use the npm cache and local Node headers')
    args=parser.parse_args()
    prefix=args.prefix.expanduser().resolve()
    workspace=args.workspace.expanduser().resolve() if args.workspace else None
    if workspace and (not workspace.is_dir() or workspace in (Path.home(),Path('/')) or '\n' in str(workspace)):
        parser.error('Choose a dedicated existing workspace, not home or /')
    if os.environ.get('AWESOME_PI_INSTALL_ROOT') and not prefix.is_relative_to(Path(os.environ['AWESOME_PI_INSTALL_ROOT']).resolve()):
        parser.error('Set --prefix within AWESOME_PI_INSTALL_ROOT')
    if sys.version_info < (3,10) or os.name!='posix':
        parser.error('Python 3.10+ and a POSIX host are required')
    run('node','-e','const [a,b]=process.versions.node.split(".").map(Number); if(a<22||a===22&&b<19) throw Error("Need Node 22.19+")')
    os.umask(0o077)
    marker=prefix/'.profile-id'
    if prefix.exists() and any(prefix.iterdir()) and (not marker.is_file() or marker.read_text()!=MARKER):
        parser.error('Destination is not an awesome-pi profile; choose an empty --prefix')
    if args.action=='doctor':
        if not (prefix/'current').is_dir():parser.error('Profile not installed')
        saved=prefix/'workspace'
        verify((prefix/'current').resolve(),prefix/'agent',Path(saved.read_text().strip()) if saved.is_file() else None)
        return
    prefix.mkdir(parents=True,exist_ok=True)
    if not marker.exists():marker.write_text(MARKER)
    install(prefix,workspace,args.offline)


if __name__=='__main__':
    main()
