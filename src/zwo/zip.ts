import JSZip from 'jszip';
import { buildZwo, safeFileName, type ZwoWorkout } from './builder.js';

export interface PlannedWorkout {
  day: string; // YYYY-MM-DD
  workout: ZwoWorkout;
}

export async function zipPlan(items: PlannedWorkout[], readme: string): Promise<Buffer> {
  const zip = new JSZip();
  const used = new Set<string>();
  for (const it of [...items].sort((a, b) => a.day.localeCompare(b.day))) {
    let file = `${safeFileName(it.workout.name)}.zwo`;
    for (let n = 2; used.has(file); n++) file = `${safeFileName(it.workout.name)}_${n}.zwo`;
    used.add(file);
    zip.file(file, buildZwo(it.workout));
  }
  zip.file('README.txt', readme);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
