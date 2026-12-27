import { checkOrigin } from './web/origin.ts';
import { choosePort, openPorts } from './web/ports.ts';

checkOrigin();
await choosePort();
/** The same image also runs the public demo. Only the address of the demo's own site turns that on. */
const { server } = await import(URL.parse(process.env.ORIGIN ?? '')?.hostname === 'arrhouse.app' ? './demo/front.ts' : './build/index.js');
await openPorts(server);
