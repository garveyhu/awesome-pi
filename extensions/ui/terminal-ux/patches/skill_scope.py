"""Inherit resolved skill objects instead of rediscovering an unrelated default catalog."""
from pathlib import Path


def build(packages: Path):
    runner = '@tintinweb/pi-subagents/src/agent-runner.ts'
    return [
        # getSystemPromptOptions exists on command contexts only. Expose just a
        # detached skill snapshot on tool contexts, never the mutable prompt.
        ('@earendil-works/pi-coding-agent/dist/core/extensions/runner.js',
         '            getSystemPrompt: () => {\n                runner.assertActive();',
         '''            [Symbol.for("awesome-pi.parent-skills")]: () => {
                runner.assertActive();
                return (runner.getSystemPromptOptionsFn().skills ?? []).map(s => ({ ...s, sourceInfo: { ...s.sourceInfo } }));
            },
            getSystemPrompt: () => {
                runner.assertActive();'''),
        (runner, 'import { preloadSkills } from "./skill-loader.js";',
         'import { safeReadFile } from "./memory.js";'),
        (runner, '''  // Skill preloading: when skills is string[], preload their content into prompt
  if (Array.isArray(skills)) {
    const loaded = preloadSkills(skills, configCwd);''',
         '''  // Use the parent's effective selection, including an intentionally empty list.
  const readSkills = (ctx as any)[Symbol.for("awesome-pi.parent-skills")] as (() => import("@earendil-works/pi-coding-agent").Skill[]) | undefined;
  const parentSkills = skills === false ? [] : (readSkills?.() ?? []).filter(skill =>
    !skill.disableModelInvocation && (skill.sourceInfo?.scope !== "project" ||
      (ctx.isProjectTrusted() && resolve(ctx.cwd) === resolve(effectiveCwd))));
  if (Array.isArray(skills)) {
    const loaded = [...new Set(skills)].flatMap(name => {
      const selected = parentSkills.find(skill => skill.name === name);
      const content = selected && safeReadFile(selected.filePath)?.trim();
      return content ? [{ name, content }] : [];
    });'''),
        (runner, '  const noSkills = skills === false || Array.isArray(skills);',
         '  const inheritedSkills = skills === true ? parentSkills : [];'),
        (runner, '    noSkills,\n    noPromptTemplates: true,',
         '''    noSkills: true,
    skillsOverride: () => ({ skills: inheritedSkills, diagnostics: [] }),
    noPromptTemplates: true,'''),
    ]
