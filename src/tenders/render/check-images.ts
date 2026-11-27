// `npm run images:check`: says whether the sector image library is complete (CNT-04).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IMAGE_GROUPS, type ImageGroup, readImageLibrary } from './sector-images.ts';

export const LIBRARY_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../assets/sectors');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { library, problems } = readImageLibrary(LIBRARY_DIR);
  for (const group of Object.keys(IMAGE_GROUPS) as ImageGroup[]) {
    console.log(`${group.padEnd(12)} ${library.get(group)?.length ?? 0} images`);
  }
  if (problems.length === 0) {
    console.log('The library is complete.');
  } else {
    console.log(`\n${problems.length} problems:`);
    for (const problem of problems) console.log(`- ${problem}`);
    process.exitCode = 1;
  }
}
