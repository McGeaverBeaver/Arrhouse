import { choosePort, openPorts } from './web/ports.ts';

await choosePort();
/** The same image also runs the public demo. Only the address of the demo's own site turns that on. */
const { server } = await import(URL.parse(process.env.ORIGIN ?? '')?.hostname === 'arrhouse.app' ? './demo/front.ts' : './build/index.js');
await openPorts(server);
