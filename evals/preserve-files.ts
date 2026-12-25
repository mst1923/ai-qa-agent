import {readFile, rm, writeFile} from 'node:fs/promises';

export async function withPreservedFiles<T>(files: string[], work: () => Promise<T>): Promise<T> {
  const originals = await Promise.all(files.map(async file => {
    try {return await readFile(file);}
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }));
  try {return await work();}
  finally {
    await Promise.all(files.map((file, index) => {
      const original = originals[index];
      return original === null ? rm(file, {force: true}) : writeFile(file, original!);
    }));
  }
}
