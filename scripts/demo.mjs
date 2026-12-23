import {startDemo} from './demo-server.mjs';
const demo=await startDemo();
console.log('Synthetic demonstration only. This does not use your normal database.');
console.log('Open '+demo.origin);
console.log('Pairing code for this run: '+demo.key);
console.log('Press Ctrl+C to stop and delete the temporary demonstration data.');
let closing=false;
async function close(){if(closing)return;closing=true;await demo.stop();process.exitCode=0;}
process.on('SIGINT',()=>void close());process.on('SIGTERM',()=>void close());
