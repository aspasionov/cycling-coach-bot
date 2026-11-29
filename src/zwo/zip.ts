import JSZip from 'jszip';
import { buildZwo, safeFileName, type ZwoWorkout } from './builder.js';

export interface PlannedWorkout {
  day: string; // YYYY-MM-DD
  workout: ZwoWorkout;
}

export async function zipPlan(items: PlannedWorkout[], readme: string): Promise<Buffer> {
  const zip = new JSZip();
  for (const [i, it] of items.entries()) {
    const file = `${String(i + 1).padStart(2, '0')}_${it.day}_${safeFileName(it.workout.name)}.zwo`;
    zip.file(file, buildZwo(it.workout));
  }
  zip.file('README.txt', readme);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
