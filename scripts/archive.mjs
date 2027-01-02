#!/usr/bin/env node
// Archives a change without the OpenSpec CLI: merges its delta specs into
// openspec/specs/, then moves the change folder to the dated archive.
//
//   node scripts/archive.mjs <change-name> [--date YYYY-MM-DD]
//
// The CLI (`openspec archive <change-name>`) is the primary path when it is
// installed. This script is the fallback and follows the same file contract:
// ADDED, MODIFIED, REMOVED, and RENAMED requirements, a new capability only
// from ADDED requirements, and retirement only with retire_capabilities: true.
// Every merge is computed before anything is written or moved, so a blocked
// capability leaves the specs and the change untouched.
//
// Exit status: 0 archived, 1 refused or could not run.

import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function today(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/* ---------- parsing ---------- */

function normalize(text) {
  return text.replace(/\r\n/g, '\n');
}

function isFence(line) {
  return /^```/.test(line);
}

// Splits a Markdown file into h2 sections, ignoring headings inside fences.
function h2Sections(lines) {
  const sections = [];
  let current = { heading: null, lines: [] };
  let fence = false;
  for (const line of lines) {
    if (isFence(line)) fence = !fence;
    if (!fence && /^##\s+/.test(line)) {
      sections.push(current);
      current = { heading: line.replace(/^##\s+/, '').trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);
  return sections;
}

function trimBlankEdges(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === '') start++;
  while (end > start && lines[end - 1].trim() === '') end--;
  return lines.slice(start, end);
}

function parseBlocks(lines) {
  const blocks = [];
  const stray = [];
  let current = null;
  for (const line of lines) {
    const heading = line.match(/^###\s+Requirement:\s*(.+?)\s*$/);
    if (heading) {
      if (current) blocks.push(current);
      current = { name: heading[1].trim(), lines: [line] };
    } else if (current) {
      current.lines.push(line);
    } else if (line.trim() !== '') {
      stray.push(line);
    }
  }
  if (current) blocks.push(current);
  for (const block of blocks) {
    block.lines = trimBlankEdges(block.lines);
  }
  return { blocks, stray };
}

function parseRenames(lines) {
  const renames = [];
  let pending = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('##')) continue;
    const fromMatch = line.match(/^-\s*FROM:\s*(.+)$/i);
    const toMatch = line.match(/^-\s*TO:\s*(.+)$/i);
    const parseName = (value) => {
      let v = value.trim();
      if (v.startsWith('`') && v.endsWith('`')) v = v.slice(1, -1).trim();
      const m = v.match(/^###\s+Requirement:\s*(.+)$/i);
      if (!m) throw new Error(`RENAMED line does not name a requirement: ${line}`);
      return m[1].trim();
    };
    if (fromMatch) {
      if (pending) throw new Error('RENAMED has FROM without a following TO');
      pending = parseName(fromMatch[1]);
    } else if (toMatch) {
      if (!pending) throw new Error('RENAMED has TO without a preceding FROM');
      renames.push({ from: pending, to: parseName(toMatch[1]) });
      pending = null;
    } else {
      throw new Error(`unexpected line in RENAMED Requirements: ${line}`);
    }
  }
  if (pending) throw new Error('RENAMED has FROM without a following TO');
  return renames;
}

export function parseDelta(text) {
  const lines = normalize(text).split('\n');
  const sections = h2Sections(lines);
  const byName = new Map(sections.map((s) => [s.heading, s.lines]));
  const parseOps = (heading) => {
    const body = byName.get(heading) || [];
    const parsed = parseBlocks(body);
    if (parsed.stray.length > 0) {
      throw new Error(`unexpected text under ## ${heading}: ${parsed.stray[0].trim()}`);
    }
    return parsed.blocks;
  };
  return {
    purpose: trimBlankEdges(byName.get('Purpose') || []).join('\n'),
    added: parseOps('ADDED Requirements'),
    modified: parseOps('MODIFIED Requirements'),
    removed: parseOps('REMOVED Requirements'),
    renamed: parseRenames(byName.get('RENAMED Requirements') || []),
  };
}

export function parseMainSpec(text) {
  const lines = normalize(text).split('\n');
  let fence = false;
  let start = -1;
  let end = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isFence(line)) fence = !fence;
    if (fence) continue;
    if (/^##\s+Requirements\s*$/.test(line)) {
      start = i;
      break;
    }
  }
  if (start === -1) throw new Error('main spec has no ## Requirements section');
  fence = false;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (isFence(line)) fence = !fence;
    if (!fence && /^##\s+/.test(line)) {
      end = i;
      break;
    }
  }
  const sectionLines = lines.slice(start + 1, end === -1 ? lines.length : end);
  const { blocks, stray } = parseBlocks(sectionLines);
  if (stray.length > 0) {
    throw new Error(`unexpected text in ## Requirements: ${stray[0].trim()}`);
  }
  return {
    prefix: lines.slice(0, start),
    suffix: end === -1 ? [] : lines.slice(end),
    blocks,
  };
}

/* ---------- merging ---------- */

function blockText(block) {
  return trimBlankEdges(block.lines).join('\n');
}

function scenarioTitles(block) {
  return block.lines
    .map((line) => line.match(/^####\s+Scenario:\s*(.+?)\s*$/))
    .filter(Boolean)
    .map((m) => m[1].trim());
}

function serializeMain(prefix, blocks, suffix) {
  const pre = trimBlankEdges(prefix).join('\n');
  let out = `${pre}\n\n## Requirements\n\n${blocks.map(blockText).join('\n\n')}\n`;
  const suf = trimBlankEdges(suffix).join('\n');
  if (suf) out += `\n${suf}\n`;
  return out;
}

function newMain(capability, purpose, added) {
  const text = purpose || 'TBD';
  return (
    `# ${capability} Specification\n\n` +
    `## Purpose\n\n${text}\n\n` +
    `## Requirements\n\n${added.map(blockText).join('\n\n')}\n`
  );
}

function canRetire(parsed) {
  if (trimBlankEdges(parsed.suffix).length > 0) return false;
  let fence = false;
  const headings = [];
  const content = [];
  for (const line of parsed.prefix) {
    if (isFence(line)) fence = !fence;
    if (!fence && /^##\s+/.test(line)) headings.push(line.replace(/^##\s+/, '').trim());
    else if (!/^#\s+/.test(line)) content.push(line);
  }
  if (headings.length !== 1 || headings[0] !== 'Purpose') return false;
  return content.join('\n').trim().length > 0 && /^#\s+.+/.test(parsed.prefix.find((l) => /^#\s+/.test(l)) || '');
}

export function mergeDelta(mainText, delta, { capability, retire = false }) {
  const warnings = [];
  if (mainText === null) {
    if (delta.modified.length > 0 || delta.renamed.length > 0) {
      throw new Error(
        `${capability}: main spec does not exist, so only ADDED requirements can create it`,
      );
    }
    if (delta.added.length === 0) {
      throw new Error(`${capability}: no ADDED requirements to create a new main spec`);
    }
    if (delta.removed.length > 0) {
      warnings.push(`${capability}: REMOVED requirements ignored because no main spec exists`);
    }
    return {
      action: 'created',
      text: newMain(capability, delta.purpose, delta.added),
      warnings,
    };
  }

  const parsed = parseMainSpec(mainText);
  const blocks = parsed.blocks.map((b) => ({ name: b.name, lines: [...b.lines] }));
  const indexOf = (name) => blocks.findIndex((b) => b.name === name);
  const counts = { added: 0, modified: 0, removed: 0, renamed: 0 };

  for (const block of delta.added) {
    const i = indexOf(block.name);
    if (i === -1) blocks.push({ name: block.name, lines: [...block.lines] });
    else blocks[i] = { name: block.name, lines: [...block.lines] };
    counts.added++;
  }
  for (const block of delta.modified) {
    const i = indexOf(block.name);
    if (i === -1) throw new Error(`${capability}: MODIFIED requirement not found: ${block.name}`);
    const existing = scenarioTitles(blocks[i]);
    const incoming = new Set(scenarioTitles(block));
    const dropped = existing.filter((title) => !incoming.has(title));
    if (dropped.length > 0) {
      throw new Error(
        `${capability}: MODIFIED requirement "${block.name}" drops scenario(s): ${dropped.join(', ')}`,
      );
    }
    blocks[i] = { name: block.name, lines: [...block.lines] };
    counts.modified++;
  }
  for (const block of delta.removed) {
    const i = indexOf(block.name);
    if (i === -1) throw new Error(`${capability}: REMOVED requirement not found: ${block.name}`);
    blocks.splice(i, 1);
    counts.removed++;
  }
  for (const { from, to } of delta.renamed) {
    const i = indexOf(from);
    if (i === -1) throw new Error(`${capability}: RENAMED requirement not found: ${from}`);
    if (from === to || indexOf(to) !== -1) {
      throw new Error(`${capability}: cannot rename "${from}" to existing requirement "${to}"`);
    }
    blocks[i] = {
      name: to,
      lines: [`### Requirement: ${to}`, ...blocks[i].lines.slice(1)],
    };
    counts.renamed++;
  }

  if (blocks.length === 0) {
    if (!retire) {
      throw new Error(
        `${capability}: removing requirements would leave no requirements; set retire_capabilities: true in .openspec.yaml to retire the capability`,
      );
    }
    if (!canRetire(parsed)) {
      throw new Error(
        `${capability}: cannot retire a spec that has authored sections besides Purpose, or is malformed`,
      );
    }
    return { action: 'deleted', text: null, warnings, counts };
  }

  return {
    action: 'updated',
    text: serializeMain(parsed.prefix, blocks, parsed.suffix),
    warnings,
    counts,
  };
}

/* ---------- archive ---------- */

async function findDeltaSpecs(dir, base = dir) {
  const found = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await findDeltaSpecs(full, base)));
    } else if (entry.isFile() && entry.name === 'spec.md') {
      const capability = path.relative(base, path.dirname(full)).split(path.sep).join('/');
      found.push({ capability, file: full });
    }
  }
  return found.sort((a, b) => a.capability.localeCompare(b.capability));
}

export async function archiveChange(root, name, options = {}) {
  const changesDir = path.join(root, 'openspec', 'changes');
  const changeDir = path.join(changesDir, name);
  const info = await stat(changeDir).catch(() => null);
  if (!info || !info.isDirectory()) throw new Error(`no active change named ${name}`);

  const meta = await readFile(path.join(changeDir, '.openspec.yaml'), 'utf8').catch(() => '');
  const retire = /^retire_capabilities:\s*true\s*$/m.test(normalize(meta));
  const specsDir = path.join(root, 'openspec', 'specs');

  const deltas = await findDeltaSpecs(path.join(changeDir, 'specs'));
  const planned = [];
  const warnings = [];
  for (const { capability, file } of deltas) {
    const delta = parseDelta(await readFile(file, 'utf8'));
    const mainFile = path.join(specsDir, capability, 'spec.md');
    const mainText = existsSync(mainFile) ? await readFile(mainFile, 'utf8') : null;
    const merged = mergeDelta(mainText, delta, { capability, retire });
    warnings.push(...merged.warnings);
    planned.push({ capability, mainFile, ...merged });
  }

  const date = options.date || today();
  const archivedAs = /^\d{4}-\d{2}-\d{2}-/.test(name) ? name : `${date}-${name}`;
  const archiveDir = path.join(changesDir, 'archive');
  const target = path.join(archiveDir, archivedAs);
  if (existsSync(target)) {
    throw new Error(`archive target already exists: openspec/changes/archive/${archivedAs}`);
  }

  for (const item of planned) {
    if (item.action === 'deleted') {
      await rm(item.mainFile);
      let dir = path.dirname(item.mainFile);
      while (dir.startsWith(specsDir + path.sep) && dir !== specsDir) {
        const left = await readdir(dir);
        if (left.length > 0) break;
        await rm(dir, { recursive: true });
        dir = path.dirname(dir);
      }
    } else {
      await mkdir(path.dirname(item.mainFile), { recursive: true });
      await writeFile(item.mainFile, item.text);
    }
  }

  await mkdir(archiveDir, { recursive: true });
  await rename(changeDir, target);

  return {
    name,
    archivedAs,
    path: target,
    specs: planned.map(({ capability, action, counts }) => ({ capability, action, counts })),
    warnings,
  };
}

/* ---------- command line ---------- */

function usage() {
  console.log(`Archive an OpenSpec change without the CLI.

  node scripts/archive.mjs <change-name> [--date YYYY-MM-DD]

Merges openspec/changes/<name>/specs/**/spec.md into openspec/specs/, then
moves the change to openspec/changes/archive/<date>-<name>. --date fixes the
prefix for tests or a backdated archive.`);
}

function parseArgs(argv) {
  const options = { name: null, date: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') options.help = true;
    else if (arg === '--date') {
      options.date = argv[++i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(options.date || '')) {
        throw new Error('--date needs YYYY-MM-DD');
      }
    } else if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`);
    else if (!options.name) options.name = arg;
    else throw new Error(`unexpected argument: ${arg}`);
  }
  return options;
}

export async function main(argv) {
  const options = parseArgs(argv);
  if (options.help || !options.name) {
    usage();
    return options.help ? 0 : 1;
  }
  const result = await archiveChange(ROOT, options.name, { date: options.date || undefined });
  console.log(`Archived ${result.name} as ${result.archivedAs}`);
  if (result.specs.length === 0) {
    console.log('  specs: none');
  } else {
    for (const spec of result.specs) {
      const detail =
        spec.action === 'updated' && spec.counts
          ? ` (${spec.counts.added} added, ${spec.counts.modified} modified, ${spec.counts.removed} removed, ${spec.counts.renamed} renamed)`
          : '';
      console.log(`  ${spec.capability}: ${spec.action}${detail}`);
    }
  }
  for (const warning of result.warnings) console.log(`  warning: ${warning}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`archive: ${error.message}`);
      process.exit(1);
    });
}
