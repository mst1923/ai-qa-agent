import {exportCiEvidence} from '../packages/runner/src/evidence.js';

console.log(JSON.stringify(await exportCiEvidence(), null, 2));
