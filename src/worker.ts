import { catalogue, shopOf } from './catalogue';
import { simulate } from './simulate';
onmessage = e => simulate(e.data.parts, catalogue.filter(p => p.species === e.data.species && !e.data.skipShops.includes(shopOf(p))), e.data.settings,
  (options, done) => postMessage({ options, done }));
