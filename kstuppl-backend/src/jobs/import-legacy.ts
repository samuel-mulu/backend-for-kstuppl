/**
 * Imports students and payments from the previous system. Run it yourself, once the new system is
 * ready. Without --apply it only shows what would happen and changes nothing.
 *
 *   npm run import:legacy -- --file export.json
 *   npm run import:legacy -- --file export.json --apply
 *
 * Options:
 *   --map map.json                  names that changed, see LegacyMap:
 *                                   {"courses":{"Old name":"New name","Not needed":null},"types":{},"methods":{},"branches":{}}
 *   --default-branch SH             branch for old records without one
 *   --create-programs               create missing programs, closed for new students and without a price
 *   --completed-before 2025-06-01   students registered earlier arrive as completed
 *   --report report.txt             where the full list of things to check is written
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { dateSchema } from '../common/dates.js';
import { db } from '../config/db.js';
import { env } from '../config/env.js';
import { applyImport, planImport, type LegacyExport, type LegacyMap } from '../modules/students/legacy-import.js';

const say = (line = '') => void process.stdout.write(`${line}\n`);
const readJson = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as T;

async function main() {
  const { values: o } = parseArgs({
    options: { file: { type: 'string' }, apply: { type: 'boolean' }, map: { type: 'string' }, 'default-branch': { type: 'string' }, 'create-programs': { type: 'boolean' }, 'completed-before': { type: 'string' }, report: { type: 'string' } },
  });
  if (!o.file) throw new Error('Use --file with the JSON export of the old database');
  if (o['completed-before'] && !dateSchema.safeParse(o['completed-before']).success) throw new Error('--completed-before needs a date such as 2025-06-01');
  const data = readJson<LegacyExport>(o.file);
  if (!data.registrations) throw new Error('This file has no "registrations". Export the whole Realtime Database from the Firebase console (⋮, Export JSON).');
  const target = new URL(env.DATABASE_URL);
  say(`Database: ${target.pathname.slice(1)} on ${target.hostname}`);

  const plan = await planImport(data, { map: o.map ? readJson<LegacyMap>(o.map) : undefined, defaultBranch: o['default-branch'], createPrograms: o['create-programs'], completedBefore: o['completed-before'] });
  say(`New students: ${plan.students.length} (${plan.existingStudents} already imported)`);
  say(`New payments: ${plan.payments.length}, ${(plan.totalMinor / 100).toLocaleString('en')} ETB (${plan.existingPayments} already imported)`);
  if (plan.newPrograms.length) say(`Programs to create: ${plan.newPrograms.join(', ')}`);
  const kinds = Object.entries(plan.warnings);
  for (const [kind, lines] of kinds) say(`Check: ${kind}: ${lines.length}`);
  if (kinds.length) {
    const report = o.report ?? `${o.file}.report.txt`;
    writeFileSync(report, kinds.map(([kind, lines]) => `${kind} (${lines.length})\n${lines.map((l) => `  - ${l}\n`).join('')}`).join('\n'), 'utf8');
    say(`The names are in ${report}. It contains personal data: delete it when you are done.`);
  }
  if (plan.blockers.length) {
    say('\nSolve these first: create the entries in Office setup or Programs, or use --map, --default-branch or --create-programs.');
    for (const b of plan.blockers) say(`  - ${b}`);
    process.exitCode = 1;
    return;
  }
  if (!o.apply) return say('\nThis was a preview. Nothing was changed. Add --apply to save.');
  await applyImport(plan, (line) => say(`  ${line}`));
  say('\nImport finished. No SMS was sent. Fees are "not set" until the office enters them.');
}

main()
  .catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
